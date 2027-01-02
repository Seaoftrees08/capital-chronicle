import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import type { WebSocket } from 'ws';
import type { RoomView, Seat, TeamId } from '../shared/model.js';
import { roomDelta } from '../shared/sync.js';
import { Match, TICK_MS, type Order } from './game.js';
import { owns, RoomLimit, type Archive, type RoomRecord, type RoomSeat, type Store } from './store.js';

export const digest = (text: string) => createHash('sha256').update(text).digest('hex');
export const secret = () => randomBytes(32).toString('base64url');
export const sameSecret = (a: string, b: string) => timingSafeEqual(Buffer.from(digest(a)), Buffer.from(digest(b)));
const CHOOSE_SEAT = /^[A-Z0-9]{12}$/;
const HISTORY_MS = 24 * 60 * 60 * 1000;

export class RoomError extends Error {
  constructor(message: string, readonly status = 400) { super(message); }
}

interface Member { id: string; spectator: boolean }
interface Link extends Member { ws: WebSocket; generation: number; lastPong: number; version: number; view?: RoomView }
interface Pending { link: Link; matchId: string; epoch: number; id: string; order: Order }
interface Runtime {
  room: RoomRecord; stopAt: number; renewAt: number; links: Map<string, Link>;
  game?: Match; pending: Pending[]; results: Map<string, { order: string; error?: string }>; ticking?: boolean;
}
type JSONData = Record<string, unknown>;

function string(x: unknown) { return typeof x === 'string' ? x : ''; }
function number(x: unknown) { return typeof x === 'number' && Number.isInteger(x) ? x : undefined; }
function isObject(x: unknown): x is JSONData { return !!x && typeof x === 'object' && !Array.isArray(x); }

export class Rooms {
  private readonly instance = randomUUID();
  private readonly running = new Map<string, Runtime>();
  private readonly loading = new Map<string, Promise<Runtime>>();
  private readonly changes = new Map<string, Promise<unknown>>();
  private readonly timer: NodeJS.Timeout;

  constructor(private readonly store: Store, private readonly config: {
    accepting: () => boolean; maxRooms: number; graceMs: number; leaseMs: number; minSeason: number; maxSeason: number;
  }) {
    this.timer = setInterval(() => void this.step(), TICK_MS);
    this.timer.unref();
  }

  close() {
    clearInterval(this.timer);
    for (const runtime of this.running.values()) for (const link of runtime.links.values()) link.ws.terminate();
  }

  async releaseReady() {
    if (this.config.accepting()) return false;
    const open = await this.store.openRooms();
    await this.recoverIdle(open);
    return (await this.store.openRooms()).every(room => !['countdown', 'in_match'].includes(room.phase)
      && !room.seats.some(seat => !seat.ai && seat.connection !== 'left'));
  }

  private async recoverIdle(open: RoomRecord[]) {
    for (const room of open) {
      if (room.leaseUntil > Date.now() || this.running.has(room.id)) continue;
      try { await this.obtain(room.id); }
      catch (error) { if (!(error instanceof RoomError) || ![410, 503].includes(error.status)) throw error; }
    }
  }

  private sequential<T>(id: string, run: () => Promise<T>): Promise<T> {
    const prior = this.changes.get(id) ?? Promise.resolve();
    const result = prior.then(run);
    const pending = result.catch(() => undefined);
    this.changes.set(id, pending);
    void pending.then(() => { if (this.changes.get(id) === pending) this.changes.delete(id); });
    return result;
  }

  private member(room: RoomRecord, token: string, forHistory = false): Member {
    if (!token) throw new RoomError('ルームに参加してください', 401);
    const hash = digest(token);
    const seat = room.seats.find(s => s.digest === hash && (forHistory || s.connection !== 'left'));
    if (seat) return { id: seat.id, spectator: false };
    const observer = room.spectators.find(s => s.digest === hash && (forHistory || s.allowed));
    if (observer) return { id: observer.id, spectator: true };
    throw new RoomError('参加資格が期限切れです', 403);
  }

  private validateRoom(id: string) {
    if (!CHOOSE_SEAT.test(id)) throw new RoomError('ルーム ID を確認してください', 404);
  }

  private name(value: unknown) {
    const name = string(value).normalize('NFKC').trim();
    if (!name || Array.from(name).length > 20 || /[\p{Cc}\p{Cf}]/u.test(name)) throw new RoomError('表示名は1〜20文字で入力してください');
    return name;
  }

  private makeSeat(name: string, team: TeamId, token?: string): RoomSeat {
    return { id: randomUUID(), name, team, ai: !token, ready: !token, connection: 'connected',
      generation: 0, digest: token ? digest(token) : undefined,
      deadline: token ? Date.now() + this.config.graceMs : undefined };
  }

  async create(value: unknown) {
    if (!this.config.accepting() || this.running.size >= this.config.maxRooms) throw new RoomError('新規ルームの受付を停止しています', 503);
    const name = this.name(value);
    const token = secret(), id = randomBytes(6).toString('hex').toUpperCase();
    const host = this.makeSeat(name, 0, token);
    const started = performance.now();
    const room = await this.store.mutate(id, (old, now) => {
      if (!this.config.accepting()) throw new RoomError('新規ルームの受付を停止しています', 503);
      if (old) throw new RoomError('もう一度ルームを作ってください', 409);
      const record: RoomRecord = { id, phase: 'lobby', host: host.id, revision: 1,
        settings: { seasonSeconds: Math.max(this.config.minSeason, Math.min(90, this.config.maxSeason)), spectators: false, cooperative: true },
        seats: [host], spectators: [], owner: this.instance, epoch: 1, leaseUntil: now + this.config.leaseMs };
      return [record, record] as const;
    }, this.config.maxRooms).catch(async error => {
      if (!(error instanceof RoomLimit)) throw error;
      await this.recoverIdle(await this.store.openRooms());
      throw new RoomError('新規ルームの受付を停止しています', 503);
    });
    this.running.set(id, this.runtime(room, started));
    return { id, token };
  }

  async join(id: string, value: unknown, oldToken: string) {
    const name = this.name(value);
    const runtime = await this.obtain(id);
    return this.sequential(id, async () => {
      await this.expire(runtime, Date.now());
      if (oldToken) {
        try { this.member(runtime.room, oldToken); return { id, token: oldToken }; }
        catch (error) { if (!(error instanceof RoomError)) throw error; }
        const hash = digest(oldToken);
        if (runtime.room.seats.some(s => s.digest === hash && s.connection === 'left') && runtime.room.phase !== 'lobby') {
          throw new RoomError('退出済みの試合に観戦で入り直すことはできません', 403);
        }
      }
      if (runtime.game?.result) throw new RoomError('試合は終了しました', 409);
      const retained = oldToken ? runtime.room.seats.find(seat => seat.digest === digest(oldToken))
        ?? runtime.room.spectators.find(watcher => watcher.digest === digest(oldToken)) : undefined;
      const token = retained ? oldToken : secret();
      await this.update(runtime, room => {
        if (room.phase === 'closed') throw new RoomError('このルームは閉鎖されました', 410);
        if (!this.config.accepting()) throw new RoomError('現在は新規参加の受付を停止しています', 503);
        if (room.phase === 'in_match') {
          if (!room.settings.spectators || room.spectators.filter(s => s.allowed).length >= 8) throw new RoomError('現在は観戦できません', 403);
          const former = room.spectators.find(watcher => watcher.id === retained?.id);
          if (former) former.allowed = true;
          else room.spectators.push({ id: randomUUID(), digest: digest(token), allowed: true });
        } else {
          if (room.phase !== 'lobby' || room.seats.filter(s => !s.ai && s.connection !== 'left').length >= 6
              || room.seats.filter(s => s.connection !== 'left').length >= 12) throw new RoomError('ルームは満席か開始準備中です', 409);
          if (room.seats.some(s => s.connection !== 'left' && s.name.toLowerCase() === name.toLowerCase())) throw new RoomError('その表示名は使われています', 409);
          const human0 = room.seats.filter(s => s.team === 0 && s.connection !== 'left').length;
          const seat = this.makeSeat(name, human0 < 6 ? 0 : 1, token);
          if (retained) { seat.id = retained.id; seat.generation = 'generation' in retained ? retained.generation + 1 : 0; }
          room.spectators = room.spectators.filter(s => s.id !== seat.id);
          room.seats = room.seats.filter(s => s.id !== seat.id && (!s.ai || s.connection !== 'left'));
          room.seats.push(seat);
        }
      });
      return { id, token };
    });
  }

  async transfer(id: string, code: string, newToken: string) {
    if (!/^[A-Za-z0-9_-]{43}$/.test(newToken)) throw new RoomError('新端末の資格が無効です');
    const runtime = await this.obtain(id);
    return this.sequential(id, async () => {
      await this.expire(runtime, Date.now());
      let identity: string | undefined;
      await this.update(runtime, room => {
        if (room.phase === 'closed') throw new RoomError('ルームは閉鎖されました', 410);
        const newDigest = digest(newToken);
        const same = room.seats.find(s => s.connection !== 'left' && s.digest === newDigest);
        if (same) { identity = same.id; return; }
        const seat = room.seats.find(s => s.connection !== 'left' && s.transfer?.digest === digest(code)
          && s.transfer.expiresAt > Date.now());
        if (!seat) throw new RoomError('移行コードが無効か、使用済みです', 409);
        identity = seat.id;
        seat.digest = newDigest;
        delete seat.transfer;
        seat.generation++;
        seat.connection = 'grace';
        seat.deadline = Date.now() + this.config.graceMs;
        if (seat.id === room.host) room.hostMissingSince = Date.now();
        if (room.phase === 'countdown') this.backToLobby(room);
      });
      const old = runtime.links.get(identity!);
      if (old && runtime.room.seats.find(s => s.id === identity)?.generation !== old.generation) old.ws.close(4001, 'session replaced');
      this.pause(runtime);
      this.broadcast(runtime);
      return { id, token: newToken };
    });
  }

  async histories(roomId: string, token: string) {
    this.validateRoom(roomId);
    const room = await this.store.room(roomId);
    if (!room) throw new RoomError('ルームが見つかりません', 404);
    const member = this.member(room, token, true);
    return (room.history ?? []).filter(entry => entry.expiresAt > Date.now() && entry.readers.includes(member.id))
      .map(({ id, result, expiresAt }) => ({ id, result, expiresAt })).reverse();
  }

  async history(roomId: string, matchId: string, token: string): Promise<Archive> {
    this.validateRoom(roomId);
    if (!/^[a-f0-9-]{36}$/.test(matchId)) throw new RoomError('年表が見つかりません', 404);
    const room = await this.store.room(roomId);
    if (!room) throw new RoomError('ルームが見つかりません', 404);
    const member = this.member(room, token, true);
    const archive = await this.store.archive(roomId, matchId);
    if (!archive || archive.expiresAt <= Date.now() || !archive.readers.includes(member.id)) throw new RoomError('この年表は閲覧できません', 404);
    return archive;
  }

  private runtime(room: RoomRecord, started: number): Runtime {
    const margin = Math.min(2000, this.config.leaseMs / 5);
    return { room, stopAt: started + this.config.leaseMs - margin, renewAt: started + this.config.leaseMs / 3,
      links: new Map(), pending: [], results: new Map() };
  }

  private async obtain(id: string) {
    this.validateRoom(id);
    const found = this.running.get(id);
    if (found && performance.now() < found.stopAt) return found;
    if (found) this.stop(found);
    const loading = this.loading.get(id);
    if (loading) return loading;
    const taking = this.take(id);
    this.loading.set(id, taking);
    try { return await taking; }
    finally { this.loading.delete(id); }
  }

  private async take(id: string) {
    const started = performance.now();
    const result = await this.store.mutate(id, (room, now) => {
      if (!room) throw new RoomError('ルームが見つかりません', 404);
      if (room.phase === 'closed') throw new RoomError('ルームは閉鎖されました', 410);
      if (room.leaseUntil > now) throw new RoomError('試合サーバーへの再接続を待っています', 503);
      const playing = room.phase === 'countdown' || room.phase === 'in_match';
      for (const seat of room.seats.filter(s => !s.ai && s.connection !== 'left')) {
        if ((seat.deadline ?? Infinity) <= now) seat.connection = 'left';
        else { seat.connection = 'grace'; seat.deadline ??= now + this.config.graceMs; }
      }
      if (playing) {
        room.notice = { id: room.activeMatch ?? randomUUID(), reason: 'server_restart', endedAt: now,
          text: 'サーバーの再起動により試合を中断しました。同じルームから再戦できます。' };
        this.recordAbort(room, 'server_restart', now);
        this.backToLobby(room);
      }
      if (room.seats.some(seat => seat.id === room.host && seat.connection === 'left')) {
        room.host = null;
        delete room.hostMissingSince;
      } else if (room.host && room.seats.some(seat => seat.id === room.host && seat.connection === 'grace')) {
        room.hostMissingSince ??= now;
      }
      if (!room.seats.some(s => !s.ai && s.connection !== 'left')) {
        room.phase = 'closed'; room.closedReason = '復帰猶予が終了しました';
      }
      room.owner = this.instance;
      room.epoch++;
      room.leaseUntil = now + this.config.leaseMs;
      room.revision++;
      return [room, room];
    });
    if (result.phase === 'closed') throw new RoomError('ルームは閉鎖されました', 410);
    const runtime = this.runtime(result, started);
    this.running.set(id, runtime);
    return runtime;
  }

  private async update(runtime: Runtime, operation: (room: RoomRecord, now: number) => void, renew = false) {
    if (performance.now() >= runtime.stopAt) { this.stop(runtime); throw new RoomError('試合サーバーに再接続してください', 503); }
    const started = performance.now();
    const updated = await this.store.mutate(runtime.room.id, (room, now) => {
      if (!owns(room, this.instance, runtime.room.epoch, now)) throw new RoomError('試合サーバーに再接続してください', 503);
      operation(room, now);
      if (renew) room.leaseUntil = now + this.config.leaseMs;
      else room.revision++;
      return [room, room];
    });
    if (performance.now() >= runtime.stopAt || this.running.get(runtime.room.id) !== runtime) {
      this.stop(runtime);
      throw new RoomError('試合サーバーに再接続してください', 503);
    }
    runtime.room = updated;
    if (renew) {
      runtime.stopAt = started + this.config.leaseMs - Math.min(2000, this.config.leaseMs / 5);
      runtime.renewAt = started + this.config.leaseMs / 3;
    }
  }

  async attach(id: string, token: string, ws: WebSocket) {
    const runtime = await this.obtain(id);
    return this.sequential(id, async () => {
      await this.expire(runtime, Date.now());
      if (ws.readyState !== 1) return;
      if (runtime.room.phase === 'closed') throw new RoomError('ルームは閉鎖されました', 410);
      const member = this.member(runtime.room, token);
      let generation = 0;
      if (!member.spectator) {
        await this.update(runtime, room => {
          const seat = room.seats.find(s => s.id === member.id)!;
          generation = ++seat.generation;
          seat.connection = 'connected';
          delete seat.deadline;
          if (room.host === null) room.host = seat.id;
          if (room.host === seat.id) delete room.hostMissingSince;
        });
      }
      const old = runtime.links.get(member.id);
      const link: Link = { ...member, ws, generation, lastPong: Date.now(), version: 0 };
      runtime.links.set(member.id, link);
      if (old) old.ws.close(4001, 'session replaced');
      ws.on('pong', () => { link.lastPong = Date.now(); });
      ws.on('message', bytes => {
        void this.sequential(id, async () => {
          try {
            if (runtime.links.get(link.id) !== link || performance.now() >= runtime.stopAt) throw new RoomError('接続が置き換わりました', 409);
            const data: unknown = JSON.parse(bytes.toString());
            if (!isObject(data)) throw new RoomError('命令の形式が無効です');
            if (data.type === 'sync') { link.view = undefined; this.broadcast(runtime); return; }
            await this.receive(runtime, link, data);
          } catch (error) {
            this.send(link, { type: 'error', message: error instanceof RoomError ? error.message : '命令を処理できませんでした' });
          }
        });
      });
      ws.on('close', () => { void this.sequential(id, () => this.disconnect(runtime, link)).catch(() => this.stop(runtime)); });
      if (ws.readyState !== 1) { await this.disconnect(runtime, link); return; }
      this.broadcast(runtime);
    });
  }

  private send(link: Link, data: object) {
    if (link.ws.readyState === 1 && link.ws.bufferedAmount < 512_000) link.ws.send(JSON.stringify(data));
  }

  private broadcast(runtime: Runtime) {
    if (performance.now() >= runtime.stopAt) { this.stop(runtime); return; }
    const room = runtime.room;
    if (room.phase === 'in_match' && runtime.game?.result) return;
    const views = new Map<string, NonNullable<RoomView['match']>>();
    for (const link of runtime.links.values()) {
      const seat = room.seats.find(s => s.id === link.id && s.generation === link.generation && s.connection === 'connected');
      if (link.spectator && !room.spectators.some(s => s.id === link.id && s.allowed) || !link.spectator && !seat) {
        link.ws.close(4003, 'access revoked'); continue;
      }
      const key = link.spectator ? 'watch' : String(seat!.team);
      if (room.phase === 'in_match' && runtime.game && !views.has(key)) views.set(key, runtime.game.view(seat?.team ?? null, link.spectator));
      const view: RoomView = { id: room.id, phase: room.phase, settings: room.settings, host: room.host,
        countDownMs: Math.max(0, (room.startAt ?? Date.now()) - Date.now()), self: seat?.id ?? null,
        spectator: link.spectator, seats: room.seats.map(({ id, name, team, ai, ready, connection }) => ({ id, name, team, ai, ready, connection })),
        match: views.get(key), lastResult: room.lastResult, notice: room.notice, closedReason: room.closedReason };
      if (link.ws.readyState === 1 && link.ws.bufferedAmount < 512_000) {
        // The simulator mutates its records in place; keep a detached last-sent projection.
        const detached = structuredClone(view);
        const delta = link.view ? roomDelta(link.view, detached) : undefined;
        const prior = link.version++;
        this.send(link, delta ? { type: 'delta', from: prior, version: link.version, delta }
          : { type: 'snapshot', version: link.version, view: detached });
        link.view = detached;
      }
      if (room.phase === 'closed') link.ws.close(4003, 'room closed');
    }
  }

  private stop(runtime: Runtime) {
    if (this.running.get(runtime.room.id) === runtime) this.running.delete(runtime.room.id);
    for (const link of runtime.links.values()) link.ws.close(1012, 'runtime unavailable');
    runtime.links.clear();
  }

  private async disconnect(runtime: Runtime, link: Link) {
    if (runtime.links.get(link.id) !== link) return;
    runtime.links.delete(link.id);
    if (link.spectator || this.running.get(runtime.room.id) !== runtime) return;
    await this.update(runtime, (room, now) => {
      const seat = room.seats.find(s => s.id === link.id && s.generation === link.generation && s.connection === 'connected');
      if (!seat) return;
      seat.connection = 'grace'; seat.deadline = now + this.config.graceMs;
      if (seat.id === room.host) room.hostMissingSince = now;
      if (room.phase === 'countdown') this.backToLobby(room);
    });
    this.pause(runtime);
    this.broadcast(runtime);
  }

  private backToLobby(room: RoomRecord) {
    room.phase = 'lobby';
    delete room.startAt; delete room.activeMatch;
    room.seats = room.seats.filter(seat => !seat.automatic);
    for (const s of room.seats) s.ready = s.ai;
    for (const observer of room.spectators) observer.allowed = false;
  }

  private recordAbort(room: RoomRecord, reason: 'server_restart' | 'all_seats_left', endedAt: number) {
    if (!room.activeMatch) return;
    room.abortedMatches ??= {};
    room.abortedMatches[room.activeMatch] = { epoch: room.epoch, reason, endedAt };
  }

  private pause(runtime: Runtime) {
    if (!runtime.game) return;
    const paused = !runtime.room.seats.some(s => !s.ai && s.connection === 'connected');
    const resuming = runtime.game.paused && !paused;
    runtime.game.paused = paused;
    if (resuming) runtime.game.judge(runtime.room.seats);
  }

  private async expire(runtime: Runtime, now: number) {
    const room = runtime.room;
    if (room.phase === 'closed') return;
    const deadlineReached = room.seats.some(s => !s.ai && s.connection !== 'left' && (s.deadline ?? Infinity) <= now);
    const shiftHost = room.phase === 'lobby' && (room.hostMissingSince ?? Infinity) + 30_000 <= now
      && room.seats.some(s => s.id !== room.host && !s.ai && s.connection === 'connected');
    if (!deadlineReached && !shiftHost) return;
    let left: RoomSeat[] = [];
    await this.update(runtime, (record, at) => {
      left = record.seats.filter(s => !s.ai && s.connection !== 'left' && (s.deadline ?? Infinity) <= at);
      for (const seat of left) { seat.connection = 'left'; seat.ready = false; delete seat.transfer; }
      if (left.some(s => s.id === record.host) || shiftHost) {
        record.host = record.seats.find(s => !s.ai && s.connection === 'connected')?.id ?? null;
        delete record.hostMissingSince;
      }
      if (!record.seats.some(s => !s.ai && s.connection !== 'left')) {
        this.recordAbort(record, 'all_seats_left', at);
        record.phase = 'closed'; record.closedReason = '復帰猶予が終了しました';
        delete record.activeMatch;
      }
    });
    if (runtime.game && left.length) {
      runtime.game.removeSeats(left, runtime.room.seats.filter(s => s.connection !== 'left'));
      this.pause(runtime);
      if (!runtime.game.paused) runtime.game.judge(runtime.room.seats);
    }
    this.broadcast(runtime);
    if (runtime.room.phase === 'closed') this.stop(runtime);
  }

  private async receive(runtime: Runtime, link: Link, data: JSONData) {
    if (link.spectator) throw new RoomError('観戦者は操作できません', 403);
    const seat = runtime.room.seats.find(s => s.id === link.id && s.generation === link.generation && s.connection === 'connected');
    if (!seat) throw new RoomError('接続が切り替わりました', 409);
    if (data.type === 'command') {
      const game = runtime.game;
      if (runtime.room.phase !== 'in_match' || !game || data.matchId !== game.id || data.epoch !== game.epoch) throw new RoomError('古い試合への命令です', 409);
      const id = string(data.requestId);
      if (!/^[A-Za-z0-9_-]{1,80}$/.test(id) || !isObject(data.order) || runtime.pending.length >= 150) throw new RoomError('命令が受け付けられません');
      const order = { kind: string(data.order.kind), cell: number(data.order.cell), unit: number(data.order.unit),
        facility: number(data.order.facility), name: string(data.order.name).slice(0, 80), desired: data.order.desired === true };
      runtime.pending.push({ link, matchId: game.id, epoch: game.epoch, id, order });
      return;
    }
    if (data.type === 'transfer') {
      const code = secret();
      await this.update(runtime, (room, now) => {
        room.seats.find(s => s.id === seat.id)!.transfer = { digest: digest(code), expiresAt: now + 60_000 };
      });
      this.send(link, { type: 'transfer', code });
      return;
    }
    await this.update(runtime, room => {
      const host = room.host === seat.id;
      const active = room.seats.filter(s => s.connection !== 'left');
      if (data.type === 'ready' && room.phase === 'lobby') {
        room.seats.find(s => s.id === seat.id)!.ready = data.ready === true;
      } else if (data.type === 'spectators' && host) {
        room.settings.spectators = data.allowed === true;
        if (!room.settings.spectators) for (const watcher of room.spectators) watcher.allowed = false;
      } else if (data.type === 'host' && host) {
        const target = active.find(s => s.id === data.seat && !s.ai && s.connection === 'connected');
        if (!target) throw new RoomError('接続中の人間を選んでください');
        room.host = target.id;
      } else if (data.type === 'rematch' && host && room.phase === 'results') {
        this.backToLobby(room);
      } else {
        if (!host || room.phase !== 'lobby') throw new RoomError('ホストがロビーで操作してください', 403);
        const team: TeamId = data.team === 1 ? 1 : 0;
        if (data.type === 'format') {
          const cooperative = data.cooperative === true;
          room.settings.cooperative = cooperative;
          if (cooperative) {
            room.seats = room.seats.filter(s => !s.ai);
            for (const s of room.seats) if (s.connection !== 'left') s.team = 0;
          }
        } else if (data.type === 'season') {
          const length = number(data.seconds);
          if (length === undefined || length < this.config.minSeason || length > this.config.maxSeason) throw new RoomError('シーズン長が範囲外です');
          room.settings.seasonSeconds = length;
        } else if (data.type === 'team') {
          const target = active.find(s => s.id === data.seat);
          if (!target || target.team !== team && active.filter(s => s.team === team).length >= 6) throw new RoomError('陣営は最大6席です');
          target.team = team;
          room.settings.cooperative = false;
        } else if (data.type === 'addAi') {
          if (active.length >= 12 || active.filter(s => s.team === team).length >= 6) throw new RoomError('これ以上追加できません');
          let index = 1;
          while (active.some(s => s.name === `AI ${index}`)) index++;
          room.seats.push(this.makeSeat(`AI ${index}`, team));
          room.settings.cooperative = false;
        } else if (data.type === 'removeSeat') {
          const target = active.find(s => s.id === data.seat && s.id !== room.host);
          if (!target) throw new RoomError('退出させる席を選んでください');
          target.connection = 'left';
        } else if (data.type === 'start') {
          if (!this.config.accepting()) throw new RoomError('現在は試合の受付を停止しています', 503);
          const humans = active.filter(s => !s.ai);
          if (!humans.length || humans.some(s => !s.ready || s.connection !== 'connected')) throw new RoomError('全員の準備完了を待ってください');
          if (room.settings.cooperative !== false && !active.some(s => s.ai) && humans.every(s => s.team === 0)) {
            humans.forEach((_, index) => room.seats.push({ ...this.makeSeat(`対戦 AI ${index + 1}`, 1), automatic: true }));
          } else if (![0, 1].every(team => active.some(s => s.team === team))) throw new RoomError('両陣営に席を割り当ててください');
          room.phase = 'countdown'; room.startAt = Date.now() + 3000; room.activeMatch = randomUUID();
          return;
        } else throw new RoomError('操作を確認してください');
        for (const s of room.seats) s.ready = s.ai;
      }
    });
    if (runtime.room.phase === 'lobby') { runtime.game = undefined; runtime.results.clear(); runtime.pending = []; }
    this.broadcast(runtime);
  }

  private flushOrders(runtime: Runtime, game: Match) {
    for (const item of runtime.pending.splice(0)) {
      if (runtime.links.get(item.link.id) !== item.link || item.matchId !== game.id || item.epoch !== game.epoch) continue;
      const seat = runtime.room.seats.find(s => s.id === item.link.id && s.generation === item.link.generation);
      if (!seat) continue;
      const key = `${seat.id}/${item.id}`;
      const fingerprint = JSON.stringify(item.order);
      const prior = runtime.results.get(key);
      const full = runtime.results.size >= 120_000;
      const error = prior ? prior.order === fingerprint ? prior.error : '同一の要求IDに異なる命令が指定されました'
        : full ? '試合の入力上限に達しました' : game.order(seat, item.order);
      if (!prior && !full) {
        runtime.results.set(key, { order: fingerprint, error });
        if (error) game.rejectedSpending(seat, item.order, error);
      }
      this.send(item.link, { type: 'ack', requestId: item.id, error });
    }
  }

  private async keepOwner(runtime: Runtime) {
    if (performance.now() >= runtime.stopAt) throw new RoomError('試合サーバーに再接続してください', 503);
    if (performance.now() >= runtime.renewAt) await this.update(runtime, () => undefined, true);
  }

  private async run(runtime: Runtime) {
    const now = Date.now();
    await this.keepOwner(runtime);
    for (const link of runtime.links.values()) {
      if (now - link.lastPong > 45_000) link.ws.terminate();
      else if (now % 10_000 < TICK_MS * 2 && link.ws.readyState === 1) link.ws.ping();
    }
    await this.expire(runtime, now);
    if (runtime.room.phase === 'closed') return;
    const room = runtime.room;
    if (room.phase === 'countdown' && (room.startAt ?? Infinity) <= now) {
      await this.update(runtime, record => {
        if (!this.config.accepting() || record.seats.some(seat => !seat.ai && seat.connection !== 'left' && (!seat.ready || seat.connection !== 'connected'))) this.backToLobby(record);
        else { record.phase = 'in_match'; delete record.startAt; delete record.notice; }
      });
      if (runtime.room.phase !== 'in_match') { this.broadcast(runtime); return; }
      runtime.game = new Match(room.activeMatch!, room.epoch, room.seats.filter(s => s.connection !== 'left'), room.settings.seasonSeconds, randomBytes(4).readUInt32LE());
    }
    const game = runtime.game;
    if (runtime.room.phase === 'in_match' && game) {
      this.pause(runtime);
      this.flushOrders(runtime, game);
      if (!game.paused && game.tick % 20 === 0 && !game.result) {
        for (const ai of room.seats.filter(s => s.ai && s.connection === 'connected')) {
          const choice = game.ai(ai);
          if (choice) {
            const error = game.order(ai, choice);
            if (error) game.rejectedSpending(ai, choice, error);
          }
        }
      }
      game.step(room.seats);
      if (game.result && performance.now() < runtime.stopAt) {
        await this.store.save({ id: game.id, roomId: room.id, result: game.result, expiresAt: now + HISTORY_MS, events: game.events,
          readers: [...room.seats.filter(s => !s.ai && s.connection !== 'left').map(s => s.id), ...room.spectators.filter(s => s.allowed).map(s => s.id)] },
        this.instance, room.epoch, () => this.keepOwner(runtime));
        const finished = await this.store.room(room.id);
        if (finished) { runtime.room = finished; runtime.game = undefined; }
      }
    }
    this.broadcast(runtime);
  }

  private step() {
    for (const runtime of this.running.values()) {
      if (runtime.ticking) continue;
      runtime.ticking = true;
      void this.sequential(runtime.room.id, async () => {
        try { await this.run(runtime); }
        catch { this.stop(runtime); }
        finally { runtime.ticking = false; }
      });
    }
  }
}
