import { EventEmitter } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { WebSocket } from 'ws';
import { expect, test, vi } from 'vitest';
import { Rooms } from '../src/server/rooms.js';
import { FileStore } from '../src/server/store.js';
import type { RoomView } from '../src/shared/model.js';

class TestSocket extends EventEmitter {
  readyState = 1;
  bufferedAmount = 0;
  view?: RoomView;
  acks: string[] = [];

  send(text: string) {
    const message = JSON.parse(text);
    if (message.type === 'snapshot') this.view = message.view;
    if (message.type === 'ack') this.acks.push(message.requestId);
  }
  ping() {}
  close() { this.readyState = 3; this.emit('close'); }
  terminate() { this.close(); }
  command(value: object) { this.emit('message', Buffer.from(JSON.stringify(value))); }
}

test('does not admit a spectator when its join request triggers the winning grace expiry', async () => {
  const path = await mkdtemp(join(tmpdir(), 'capital-chronicle-room-'));
  const store = new FileStore(join(path, 'rooms.json'));
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
  const rooms = new Rooms(store, { accepting: () => true, maxRooms: 1, graceMs: 5000, leaseMs: 30000, minSeason: 90, maxSeason: 90 });
  const first = new TestSocket(), second = new TestSocket();
  try {
    const host = await rooms.create('Host');
    const partner = await rooms.join(host.id, 'Partner', '');
    await rooms.attach(host.id, host.token, first as unknown as WebSocket);
    await rooms.attach(host.id, partner.token, second as unknown as WebSocket);
    first.command({ type: 'spectators', allowed: true });
    first.command({ type: 'ready', ready: true });
    second.command({ type: 'ready', ready: true });
    first.command({ type: 'start' });
    await expect.poll(async () => (await store.room(host.id))?.phase).toBe('countdown');

    vi.setSystemTime(Date.now() + 3100);
    await vi.advanceTimersByTimeAsync(100);
    await expect.poll(() => first.view?.phase).toBe('in_match');
    const match = first.view!.match!;
    second.close();
    await expect.poll(async () => (await store.room(host.id))?.seats[1].connection).toBe('grace');
    first.command({ type: 'command', matchId: match.id, epoch: match.epoch, requestId: 'vote', order: { kind: 'surrender', desired: true } });
    await vi.advanceTimersByTimeAsync(100);
    await expect.poll(() => first.acks).toContain('vote');
    expect((await store.room(host.id))?.phase).toBe('in_match');

    vi.setSystemTime(Date.now() + 5000);
    await expect(rooms.join(host.id, 'Late spectator', '')).rejects.toMatchObject({ status: 409 });
    await vi.advanceTimersByTimeAsync(100);
    await expect.poll(async () => (await store.room(host.id))?.phase).toBe('results');
    expect((await store.archive(host.id, match.id))?.readers).toEqual([first.view!.self]);
  } finally {
    first.removeAllListeners('close');
    second.removeAllListeners('close');
    rooms.close();
    vi.useRealTimers();
    await rm(path, { recursive: true, force: true, maxRetries: 5 });
  }
});
