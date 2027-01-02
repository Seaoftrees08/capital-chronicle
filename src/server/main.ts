import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { WebSocketServer } from 'ws';
import { FileStore, FirestoreStore } from './store.js';
import { RoomError, Rooms, sameSecret } from './rooms.js';

const publicMode = process.env.CC_PUBLIC === 'true';
const testMode = !publicMode && process.env.CC_TEST === '1';
const isDev = process.argv.includes('--dev');
const hostCode = process.env.CC_HOST_CODE;
const project = process.env.GOOGLE_CLOUD_PROJECT;
const port = Number(process.env.PORT ?? 8080);
if (publicMode && (!hostCode || hostCode.length < 16 || process.env.CC_STORE !== 'firestore'
    || process.env.FIRESTORE_EMULATOR_HOST || !project || isDev)) {
  throw new Error('Production requires Firestore, GOOGLE_CLOUD_PROJECT, and a CC_HOST_CODE of at least 16 characters.');
}
if (process.env.CC_STORE === 'firestore' && !project) throw new Error('Set GOOGLE_CLOUD_PROJECT for Firestore');
const store = process.env.CC_STORE === 'firestore' ? new FirestoreStore(project!) : new FileStore(process.env.CC_DATA_PATH ?? 'var/rooms.json');
const rooms = new Rooms(store, {
  accepting: () => process.env.CC_ACCEPT_MATCHES !== 'false'
    && (!publicMode || Number.isFinite(Date.parse(process.env.CC_OPEN_UNTIL ?? '')) && Date.parse(process.env.CC_OPEN_UNTIL!) > Date.now()),
  maxRooms: publicMode ? 1 : testMode ? Number(process.env.CC_TEST_MAX_ROOMS ?? 20) : 20,
  graceMs: testMode ? Number(process.env.CC_TEST_GRACE_MS ?? 7000) : 300_000,
  leaseMs: testMode ? Number(process.env.CC_TEST_LEASE_MS ?? 3500) : 30_000,
  minSeason: testMode ? 1 : 60, maxSeason: 120,
});
const vite = isDev ? await import('vite').then(v => v.createServer({ server: { middlewareMode: true } })) : undefined;
const staticRoot = resolve('dist');
const wsServer = new WebSocketServer({ noServer: true, maxPayload: 4096 });

function json(res: ServerResponse, status: number, data: object) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(data));
}

function token(req: IncomingMessage, room: string) {
  if (!/^[A-Z0-9]{12}$/.test(room)) return '';
  return (req.headers.cookie ?? '').split(';').map(x => x.trim()).find(x => x.startsWith(`cc_${room}=`))?.split('=')[1] ?? '';
}

function setCookie(res: ServerResponse, room: string, value: string) {
  res.setHeader('Set-Cookie', `cc_${room}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=172800${publicMode ? '; Secure' : ''}`);
}

function validOrigin(req: IncomingMessage) {
  if (!req.headers.origin) return !publicMode;
  try {
    const origin = new URL(req.headers.origin);
    return origin.host === req.headers.host && (publicMode ? origin.protocol === 'https:' : ['https:', 'http:'].includes(origin.protocol));
  } catch { return false; }
}

async function payload(req: IncomingMessage) {
  if (!req.headers['content-type']?.startsWith('application/json')) throw new RoomError('JSONで送信してください', 415);
  const buffers = [];
  let size = 0;
  for await (const part of req) {
    size += part.length;
    if (size > 4096) throw new RoomError('リクエストが大きすぎます', 413);
    buffers.push(part);
  }
  try {
    const data: unknown = JSON.parse(Buffer.concat(buffers).toString());
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('invalid');
    return data as Record<string, unknown>;
  } catch { throw new RoomError('JSONの形式を確認してください'); }
}

const recent = new Map<string, { count: number; until: number }>();
function limit(req: IncomingMessage) {
  const now = Date.now();
  for (const [id, entry] of recent) if (entry.until <= now) recent.delete(id);
  const key = req.headers['x-forwarded-for']?.toString().split(',').at(-1)?.trim() ?? req.socket.remoteAddress ?? '';
  const entry = recent.get(key) ?? { count: 0, until: now + 60_000 };
  if (++entry.count > 90 || recent.size > 2000) throw new RoomError('少し待ってから再試行してください', 429);
  recent.set(key, entry);
}

const mime: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml' };
const server = createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  if (!isDev) res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'");
  try {
    const url = new URL(req.url ?? '/', 'http://localhost');
    if (req.method === 'GET' && url.pathname === '/api/health') return json(res, 200, { status: 'ok' });
    if (req.method === 'GET' && url.pathname === '/api/release-status') {
      const ready = await rooms.releaseReady();
      return json(res, ready ? 200 : 409, { ready });
    }
    const histories = url.pathname.match(/^\/api\/rooms\/([A-Z0-9]{12})\/history$/);
    if (req.method === 'GET' && histories) {
      return json(res, 200, { entries: await rooms.histories(histories[1], token(req, histories[1])) });
    }
    const history = url.pathname.match(/^\/api\/rooms\/([A-Z0-9]{12})\/history\/([a-f0-9-]+)$/);
    if (req.method === 'GET' && history) {
      const data = await rooms.history(history[1], history[2], token(req, history[1]));
      return json(res, 200, { id: data.id, result: data.result, events: data.events });
    }
    if (req.method === 'POST' && url.pathname.startsWith('/api/rooms')) {
      if (!validOrigin(req)) throw new RoomError('別のサイトからは操作できません', 403);
      limit(req);
      const data = await payload(req);
      let access;
      if (url.pathname === '/api/rooms') {
        if (publicMode && (typeof data.hostCode !== 'string' || !sameSecret(data.hostCode, hostCode!))) throw new RoomError('ルームを作るには招待者コードが必要です', 403);
        access = await rooms.create(data.name);
      } else {
        const path = url.pathname.match(/^\/api\/rooms\/([A-Z0-9]{12})\/(join|transfer)$/);
        if (!path) throw new RoomError('操作が見つかりません', 404);
        access = path[2] === 'join' ? await rooms.join(path[1], data.name, token(req, path[1]))
          : await rooms.transfer(path[1], String(data.code ?? ''), String(data.credential ?? ''));
      }
      setCookie(res, access.id, access.token);
      return json(res, 200, { roomId: access.id });
    }
    if (url.pathname.startsWith('/api/')) return json(res, 404, { message: '操作が見つかりません' });
    if (vite) { vite.middlewares(req, res); return; }
    if (req.method !== 'GET' && req.method !== 'HEAD') return json(res, 405, { message: 'Method not allowed' });
    const path = url.pathname.startsWith('/assets/') ? resolve(staticRoot, `.${decodeURIComponent(url.pathname)}`) : resolve(staticRoot, 'index.html');
    if (!path.startsWith(staticRoot + sep)) return json(res, 404, { message: 'Not found' });
    let contents: Buffer;
    try { contents = await readFile(path); } catch { return json(res, 404, { message: 'Not found' }); }
    res.writeHead(200, { 'Content-Type': mime[extname(path)] ?? 'application/octet-stream',
      'Cache-Control': path.includes(`${sep}assets${sep}`) ? 'public, max-age=31536000, immutable' : 'no-cache' });
    res.end(req.method === 'HEAD' ? undefined : contents);
  } catch (error) {
    const status = error instanceof RoomError ? error.status : 500;
    if (status === 500) console.error('Request failed', error instanceof Error ? error.name : 'UnknownError');
    json(res, status, { message: error instanceof RoomError ? error.message : '試合サーバーでエラーが発生しました' });
  }
});

server.on('upgrade', (req, socket, head) => {
  const match = (req.url ?? '').match(/^\/ws\/([A-Z0-9]{12})$/);
  if (!match || !validOrigin(req)) { socket.end('HTTP/1.1 403 Forbidden\r\n\r\n'); return; }
  try { limit(req); } catch { socket.end('HTTP/1.1 429 Too Many Requests\r\n\r\n'); return; }
  wsServer.handleUpgrade(req, socket, head, ws => {
    ws.on('error', () => ws.terminate());
    void rooms.attach(match[1], token(req, match[1]), ws).catch(error => {
      if (ws.readyState !== 1) return;
      ws.send(JSON.stringify({ type: 'error', message: error instanceof RoomError ? error.message : '試合サーバーへの接続に失敗しました' }));
      ws.close(error instanceof RoomError && error.status < 500 ? 4003 : 1013, 'retry or join');
    });
  });
});

server.listen(port, process.env.BIND_HOST ?? '0.0.0.0', () => {
  const address = server.address();
  if (address && typeof address === 'object') console.log(`Capital Chronicle http://localhost:${address.port}`);
});
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => { rooms.close(); wsServer.close(); server.close(() => process.exit(0)); });
}
