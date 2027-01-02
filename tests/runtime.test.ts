import { spawn, type ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout } from 'node:timers/promises';
import { afterEach, expect, test } from 'vitest';
import WebSocket from 'ws';
import type { RoomView } from '../src/shared/model.js';

const children = new Set<ChildProcess>();
const sockets = new Set<WebSocket>();
let directory: string;

async function stop(child: ChildProcess) {
  if (child.exitCode === null && child.signalCode === null) {
    const exit = once(child, 'exit');
    child.kill('SIGKILL');
    await exit;
  }
  children.delete(child);
}

afterEach(async () => {
  for (const socket of sockets) socket.terminate();
  sockets.clear();
  await Promise.all([...children].map(stop));
  if (directory) await rm(directory, { recursive: true, force: true });
});

async function server(config: NodeJS.ProcessEnv = {}) {
  const child = spawn(process.execPath, ['--import', 'tsx', 'src/server/main.ts'], { env: {
    ...process.env, PORT: '0', BIND_HOST: '127.0.0.1', CC_PUBLIC: 'false', CC_ACCEPT_MATCHES: 'true',
    CC_TEST: '1', CC_TEST_GRACE_MS: '18000', CC_TEST_LEASE_MS: '2600', CC_DATA_PATH: join(directory, 'rooms.json'),
    CC_STORE: process.env.CC_RUNTIME_FIRESTORE === '1' ? 'firestore' : 'file', GOOGLE_CLOUD_PROJECT: `demo-cc-${randomBytes(4).toString('hex')}`,
    ...config,
  }, stdio: ['ignore', 'pipe', 'pipe'] });
  children.add(child);
  let logs = '';
  child.stderr.on('data', chunk => { logs += chunk.toString(); });
  const port = await new Promise<string>((resolve, reject) => {
    child.stdout.on('data', chunk => {
      const match = chunk.toString().match(/localhost:(\d+)/);
      if (match) resolve(match[1]);
    });
    child.once('error', reject);
    child.once('exit', () => reject(new Error(`Server exited: ${logs}`)));
  });
  return { child, url: `http://127.0.0.1:${port}` };
}

async function post(url: string, body: object) {
  return fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
}

function connect(base: string, id: string, cookie: string) {
  const socket = new WebSocket(`${base.replace('http:', 'ws:')}/ws/${id}`, { headers: { Cookie: cookie } });
  sockets.add(socket);
  const messages: Record<string, unknown>[] = [];
  socket.on('message', bytes => messages.push(JSON.parse(bytes.toString())));
  socket.on('error', () => {});
  return {
    send(data: object) { socket.send(JSON.stringify(data)); },
    async find(predicate: (message: Record<string, unknown>) => boolean) {
      for (let attempt = 0; attempt < 125; attempt++) {
        const index = messages.findIndex(predicate);
        if (index >= 0) return messages.splice(index, 1)[0];
        await setTimeout(40);
      }
      throw new Error(`Expected message not received (${messages.map(message => message.type).join(', ')}).`);
    },
  };
}

const viewOf = (message: Record<string, unknown>) => message.type === 'snapshot' ? message.view as RoomView : undefined;

test.each([3, 6])('starts a %i-human cooperative room against the same number of AI seats', async humanCount => {
  directory = await mkdtemp(join(tmpdir(), 'capital-chronicle-'));
  const host = await server();
  const created = await post(`${host.url}/api/rooms`, { name: 'Host' });
  const { roomId } = await created.json();
  const cookieOf = (response: Response) => response.headers.get('set-cookie')!.split(';')[0];
  const links = [connect(host.url, roomId, cookieOf(created))];
  const joinUrl = `${host.url}/api/rooms/${roomId}/join`;
  for (let index = 1; index < humanCount; index++) {
    const joined = await post(joinUrl, { name: `Player ${index}` });
    expect(joined.status).toBe(200);
    links.push(connect(host.url, roomId, cookieOf(joined)));
  }
  if (humanCount === 6) expect((await post(joinUrl, { name: 'Excess player' })).status).toBe(409);
  await Promise.all(links.map(async player => {
    await player.find(message => viewOf(message)?.phase === 'lobby');
    player.send({ type: 'ready', ready: true });
  }));
  await expect.poll(async () => {
    links[0].send({ type: 'sync' });
    const lobby = viewOf(await links[0].find(message => viewOf(message)?.seats.length === humanCount));
    return lobby?.seats.every(seat => seat.ready);
  }).toBe(true);
  links[0].send({ type: 'start' });
  await expect.poll(async () => {
    links[0].send({ type: 'sync' });
    const view = viewOf(await links[0].find(message => !!viewOf(message)));
    return view?.phase === 'in_match' ? view.seats.filter(seat => seat.ai && seat.team === 1).length : 0;
  }, { timeout: 6500 }).toBe(humanCount);
}, 24_000);

test('rotates a seat credential, aborts only the live match after a process kill, and preserves the prior yearbook', async () => {
  directory = await mkdtemp(join(tmpdir(), 'capital-chronicle-'));
  const config = { GOOGLE_CLOUD_PROJECT: `demo-cc-${randomBytes(4).toString('hex')}` };
  let host = await server(config);
  const created = await post(`${host.url}/api/rooms`, { name: 'Host' });
  expect(created.status).toBe(200);
  const { roomId } = await created.json();
  const originalCookie = created.headers.get('set-cookie')!.split(';')[0];
  let link = connect(host.url, roomId, originalCookie);
  const lobby = viewOf(await link.find(message => viewOf(message)?.phase === 'lobby'))!;
  link.send({ type: 'transfer' });
  const { code } = await link.find(message => message.type === 'transfer');
  const transferUrl = `${host.url}/api/rooms/${roomId}/transfer`;
  const credential = randomBytes(32).toString('base64url');
  const moved = await post(transferUrl, { code, credential });
  expect(moved.status).toBe(200);
  expect((await post(transferUrl, { code, credential })).status).toBe(200);
  expect((await post(transferUrl, { code, credential: randomBytes(32).toString('base64url') })).status).toBe(409);
  const old = connect(host.url, roomId, originalCookie);
  await old.find(message => message.type === 'error');
  const cookie = moved.headers.get('set-cookie')!.split(';')[0];
  link = connect(host.url, roomId, cookie);
  expect(viewOf(await link.find(message => !!viewOf(message)))?.self).toBe(lobby.self);

  async function phase(target: RoomView['phase']) {
    for (let i = 0; i < 20; i++) {
      link.send({ type: 'sync' });
      const snapshot = viewOf(await link.find(message => !!viewOf(message)))!;
      if (snapshot.phase === target) return snapshot;
      await setTimeout(220);
    }
    throw new Error(`Room did not reach ${target}`);
  }

  link.send({ type: 'format', cooperative: false });
  link.send({ type: 'ready', ready: true });
  link.send({ type: 'start' });
  await link.find(message => message.type === 'error' && String(message.message).includes('両陣営'));
  link.send({ type: 'format', cooperative: true });
  link.send({ type: 'spectators', allowed: true });
  link.send({ type: 'ready', ready: true });
  link.send({ type: 'start' });
  const first = (await phase('in_match')).match!;
  const spectatorJoin = await post(`${host.url}/api/rooms/${roomId}/join`, { name: 'Watcher' });
  expect(spectatorJoin.status).toBe(200);
  const spectatorCookie = spectatorJoin.headers.get('set-cookie')!.split(';')[0];
  const spectator = connect(host.url, roomId, spectatorCookie);
  expect(viewOf(await spectator.find(message => !!viewOf(message)))?.spectator).toBe(true);
  link.send({ type: 'command', matchId: first.id, epoch: first.epoch, requestId: 'surrender', order: { kind: 'surrender', desired: true } });
  expect((await phase('results')).match).toBeUndefined();
  spectator.send({ type: 'sync' });
  expect(viewOf(await spectator.find(message => viewOf(message)?.phase === 'results'))?.match).toBeUndefined();
  expect((await post(`${host.url}/api/rooms/${roomId}/join`, { name: 'Late spectator' })).status).toBe(409);
  link.send({ type: 'rematch' });
  await phase('lobby');
  link.send({ type: 'ready', ready: true });
  link.send({ type: 'start' });
  const interrupted = (await phase('in_match')).match!;
  const other = await server({ ...config, CC_ACCEPT_MATCHES: 'false' });
  expect((await fetch(`${other.url}/api/release-status`)).status).toBe(409);
  const duplicateOwner = connect(other.url, roomId, cookie);
  await duplicateOwner.find(message => message.type === 'error' && String(message.message).includes('再接続'));
  await stop(other.child);
  await stop(host.child);
  host = await server(config);
  await setTimeout(2900);
  link = connect(host.url, roomId, cookie);
  const recovered = viewOf(await link.find(message => viewOf(message)?.phase === 'lobby'))!;
  expect(recovered.notice?.id).toBe(interrupted.id);
  expect(recovered.notice?.text).toContain('再起動');
  expect(recovered.self).toBe(lobby.self);
  link.send({ type: 'command', matchId: interrupted.id, epoch: interrupted.epoch, requestId: 'stale', order: { kind: 'surrender', desired: true } });
  await link.find(message => message.type === 'error' && String(message.message).includes('古い試合'));
  const historyUrl = `${host.url}/api/rooms/${roomId}/history/${first.id}`;
  const history = await fetch(historyUrl, { headers: { Cookie: cookie } });
  expect(history.status).toBe(200);
  expect((await history.json()).result.winner).toBe(1);
  expect((await fetch(historyUrl)).status).toBe(401);
  expect((await fetch(historyUrl, { headers: { Cookie: spectatorCookie } })).status).toBe(200);
  const listed = await fetch(`${host.url}/api/rooms/${roomId}/history`, { headers: { Cookie: cookie } });
  expect((await listed.json()).entries.map((entry: { id: string }) => entry.id)).toEqual([first.id]);
}, 30_000);

test('creates only one room under concurrent requests and drains an unconnected seat before release', async () => {
  directory = await mkdtemp(join(tmpdir(), 'capital-chronicle-'));
  const config = { CC_TEST_MAX_ROOMS: '1', CC_TEST_GRACE_MS: '8000', CC_TEST_LEASE_MS: '16000',
    GOOGLE_CLOUD_PROJECT: `demo-cc-${randomBytes(4).toString('hex')}` };
  const a = await server(config);
  const b = await server({ ...config, CC_ACCEPT_MATCHES: 'false' });
  const responses = await Promise.all(['A', 'B'].map(name => post(`${a.url}/api/rooms`, { name })));
  expect(responses.map(response => response.status).sort()).toEqual([200, 503]);
  expect((await fetch(`${b.url}/api/release-status`)).status).toBe(409);
  await expect.poll(async () => (await fetch(`${b.url}/api/release-status`)).status, { timeout: 14_000 }).toBe(200);
}, 25_000);
