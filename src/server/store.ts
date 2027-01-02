import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import type { GameEvent, GameResult, RoomPhase, Seat, Settings } from '../shared/model.js';

export interface RoomSeat extends Seat {
  digest?: string; generation: number; automatic?: boolean; transfer?: { digest: string; expiresAt: number };
}
export interface Spectator { id: string; digest: string; allowed: boolean }
export interface RoomRecord {
  id: string; revision: number; phase: RoomPhase; host: string | null; settings: Settings;
  seats: RoomSeat[]; spectators: Spectator[];
  owner: string; epoch: number; leaseUntil: number;
  activeMatch?: string; startAt?: number; hostMissingSince?: number; closedReason?: string;
  lastResult?: { id: string; result: GameResult; expiresAt?: number };
  notice?: { id: string; text: string; reason: 'server_restart'; endedAt: number };
  abortedMatches?: Record<string, { epoch: number; reason: 'server_restart' | 'all_seats_left'; endedAt: number }>;
  history?: { id: string; result: GameResult; readers: string[]; expiresAt: number }[];
}
export interface Archive {
  id: string; roomId: string; readers: string[]; expiresAt: number; result: GameResult; events: GameEvent[];
}

export interface Store {
  room(id: string): Promise<RoomRecord | undefined>;
  openRooms(): Promise<RoomRecord[]>;
  mutate<T>(id: string, fn: (room: RoomRecord | undefined, now: number) => [RoomRecord | undefined, T], createMax?: number): Promise<T>;
  save(archive: Archive, owner: string, epoch: number, keepOwner: () => Promise<void>): Promise<void>;
  archive(roomId: string, id: string): Promise<Archive | undefined>;
}

export class RoomLimit extends Error {}

function complete(room: RoomRecord, archive: Archive) {
  const entry = { id: archive.id, result: archive.result, expiresAt: archive.expiresAt };
  room.lastResult = entry;
  room.history = [...(room.history ?? []).filter(record => record.expiresAt > Date.now()), { ...entry, readers: archive.readers }];
  room.phase = 'results';
  delete room.activeMatch;
  room.revision++;
}

export function owns(room: RoomRecord | undefined, id: string, epoch: number, now: number): room is RoomRecord {
  return !!room && room.owner === id && room.epoch === epoch && room.leaseUntil > now;
}

export class FileStore implements Store {
  private queue: Promise<unknown> = Promise.resolve();
  constructor(private readonly filename: string) {}

  private async read(): Promise<{ rooms: Record<string, RoomRecord>; archives: Record<string, Archive> }> {
    try { return JSON.parse(await readFile(this.filename, 'utf8')); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { rooms: {}, archives: {} };
      throw error;
    }
  }

  private update<T>(fn: (data: Awaited<ReturnType<FileStore['read']>>) => T) {
    const result = this.queue.then(async () => {
      const data = await this.read();
      const value = fn(data);
      await mkdir(dirname(this.filename), { recursive: true });
      const temporary = `${this.filename}.tmp`;
      await writeFile(temporary, JSON.stringify(data), { mode: 0o600 });
      await rename(temporary, this.filename);
      return value;
    });
    this.queue = result.catch(() => undefined);
    return result;
  }

  async room(id: string) { await this.queue; return (await this.read()).rooms[id]; }
  async openRooms() { await this.queue; return Object.values((await this.read()).rooms).filter(room => room.phase !== 'closed'); }
  mutate<T>(id: string, fn: (room: RoomRecord | undefined, now: number) => [RoomRecord | undefined, T], createMax?: number) {
    return this.update(data => {
      if (createMax !== undefined && Object.values(data.rooms).filter(room => room.phase !== 'closed').length >= createMax) throw new RoomLimit();
      const [room, value] = fn(data.rooms[id], Date.now());
      if (room) data.rooms[id] = room;
      return value;
    });
  }
  async save(archive: Archive, owner: string, epoch: number, keepOwner: () => Promise<void>) {
    await keepOwner();
    await this.update(data => {
      const room = data.rooms[archive.roomId];
      if (!owns(room, owner, epoch, Date.now()) || room.activeMatch !== archive.id) throw new Error('Lease ownership expired');
      data.archives[`${archive.roomId}/${archive.id}`] = archive;
      complete(room, archive);
    });
  }
  async archive(roomId: string, id: string) { await this.queue; return (await this.read()).archives[`${roomId}/${id}`]; }
}

export class FirestoreStore implements Store {
  private readonly db;
  constructor(projectId: string) {
    const app = initializeApp({ projectId });
    this.db = getFirestore(app);
    this.db.settings({ ignoreUndefinedProperties: true });
  }

  private get game() { return this.db.collection('games').doc('capital-chronicle'); }
  private get open() { return this.game.collection('rooms').where('phase', '!=', 'closed'); }
  private ref(id: string) { return this.game.collection('rooms').doc(id); }
  async room(id: string) { return (await this.ref(id).get()).data() as RoomRecord | undefined; }
  async openRooms() { return (await this.open.get()).docs.map(doc => doc.data() as RoomRecord); }

  async mutate<T>(id: string, fn: (room: RoomRecord | undefined, now: number) => [RoomRecord | undefined, T], createMax?: number) {
    const ref = this.ref(id);
    return this.db.runTransaction(async tx => {
      const snapshot = await tx.get(ref);
      if (createMax !== undefined) {
        const gate = await tx.get(this.game);
        const open = await tx.get(this.open.limit(createMax));
        if (open.size >= createMax) throw new RoomLimit();
        tx.set(this.game, { roomAllocation: Number(gate.get('roomAllocation') ?? 0) + 1 }, { merge: true });
      }
      const [room, value] = fn(snapshot.data() as RoomRecord | undefined, snapshot.readTime.toMillis());
      if (room) tx.set(ref, room);
      return value;
    });
  }

  async save(archive: Archive, owner: string, epoch: number, keepOwner: () => Promise<void>) {
    const ref = this.ref(archive.roomId);
    const resultRef = ref.collection('matches').doc(archive.id);
    const { events, ...metadata } = archive;
    const chunks = Array.from({ length: Math.ceil(events.length / 100) }, (_, index) => events.slice(index * 100, (index + 1) * 100));
    // The result document is the completion marker. Partial chunks are not readable through the API.
    for (const [index, chunk] of chunks.entries()) {
      await keepOwner();
      await this.db.runTransaction(async tx => {
        const snapshot = await tx.get(ref);
        const room = snapshot.data() as RoomRecord | undefined;
        if (!owns(room, owner, epoch, snapshot.readTime.toMillis()) || room.activeMatch !== archive.id) throw new Error('Lease ownership expired');
        tx.set(resultRef.collection('timeline').doc(String(index)), { index, events: chunk, deleteAt: new Date(archive.expiresAt) });
      });
    }
    await keepOwner();
    await this.db.runTransaction(async tx => {
      const snapshot = await tx.get(ref);
      const room = snapshot.data() as RoomRecord | undefined;
      if (!owns(room, owner, epoch, snapshot.readTime.toMillis()) || room.activeMatch !== archive.id) throw new Error('Lease ownership expired');
      tx.set(resultRef, { ...metadata, deleteAt: new Date(archive.expiresAt), chunkCount: chunks.length });
      complete(room, archive);
      tx.set(ref, room);
    });
  }

  async archive(roomId: string, id: string) {
    const ref = this.ref(roomId).collection('matches').doc(id);
    const data = (await ref.get()).data() as (Omit<Archive, 'events'> & { chunkCount: number }) | undefined;
    if (!data || data.expiresAt <= Date.now()) return;
    const timeline = await ref.collection('timeline').orderBy('index').get();
    if (timeline.size !== data.chunkCount) return;
    return { ...data, events: timeline.docs.flatMap(s => s.get('events') as GameEvent[]) };
  }
}
