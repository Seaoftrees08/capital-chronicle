import React, { useEffect, useId, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { FACILITIES, UNITS, type GameEvent, type GameView, type RoomView, type TeamId } from '../shared/model.js';
import { TECHNOLOGIES } from '../shared/technology.js';
import { applyRoomDelta } from '../shared/sync.js';
import { drawBoard } from './draw-board.js';
import './style.css';

const sides = ['青軍', '朱軍'];
const eras = ['中世', '近世', '近代'];
const seasons = ['春', '夏', '秋', '冬'];
const terrainLabels = { plain: '平地', mountain: '山地', shallow: '浅瀬', deep: '川' };
const startingRoom = location.pathname.match(/^\/(?:room|join)\/([A-Z0-9]{12})$/i)?.[1].toUpperCase() ?? '';

function randomRequestId() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('');
}

async function api(path: string, payload?: object) {
  const response = await fetch(path, payload ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) } : undefined);
  const data = await response.json();
  if (!response.ok) throw new Error(data.message);
  return data;
}

function resultText(result: RoomView['lastResult']) {
  if (!result) return '';
  return result.result.winner === null ? '引き分け' : `${sides[result.result.winner]}の勝利`;
}

function formatCell(id: number, width: number) {
  return `${id % width + 1}列 ${Math.floor(id / width) + 1}行（セル ${id}）`;
}

function LobbyHeading({ room }: { room: string }) {
  const [info, setInfo] = useState('');

  async function copyInvite() {
    const url = `${location.origin}/join/${room}`;
    try { await navigator.clipboard.writeText(url); setInfo('招待URLをコピーしました'); }
    catch { setInfo(url); }
  }

  return <>
    <div className="heading"><h1>ロビー</h1><button className="outline" onClick={() => void copyInvite()}>招待URLをコピー</button></div>
    <p className={info ? 'notice' : undefined} role="status">{info}</p>
  </>;
}

function App() {
  const [room, setRoom] = useState(startingRoom);
  const [joined, setJoined] = useState(() => !!startingRoom && localStorage.getItem(`cc.join.${startingRoom}`) === '1');
  const [view, setView] = useState<RoomView>();
  const [name, setName] = useState('');
  const [hostCode, setHostCode] = useState('');
  const [incoming, setIncoming] = useState('');
  const [notice, setNotice] = useState('');
  const [connection, setConnection] = useState('');
  const [transfer, setTransfer] = useState('');
  const [history, setHistory] = useState<GameEvent[]>();
  const [pastMatches, setPastMatches] = useState<NonNullable<RoomView['lastResult']>[]>();
  const [working, setWorking] = useState(false);
  const socket = useRef<WebSocket | null>(null);
  const pending = useRef(new Map<string, string>());

  useEffect(() => {
    if (!room || !joined) return;
    let stopped = false, retry: ReturnType<typeof setTimeout>, attempt = 0;
    const connect = () => {
      if (stopped) return;
      setConnection('接続中…');
      const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss:' : 'ws:'}//${location.host}/ws/${room}`);
      socket.current = ws;
      let latest: RoomView | undefined;
      let version = 0;
      ws.onmessage = event => {
        const data = JSON.parse(event.data);
        if (data.type === 'delta') {
          if (!latest || data.from !== version) { ws.send(JSON.stringify({ type: 'sync' })); return; }
          latest = applyRoomDelta(latest, data.delta);
          version = data.version;
          setView(latest);
          if (latest.phase !== 'in_match') pending.current.clear();
          return;
        }
        if (data.type === 'snapshot') {
          latest = data.view;
          version = data.version;
          attempt = 0;
          setConnection('');
          setView(data.view);
          if (data.view.phase !== 'in_match') pending.current.clear();
          else if (ws.readyState === WebSocket.OPEN) {
            for (const [id, packet] of pending.current) {
              const saved = JSON.parse(packet);
              if (saved.matchId !== data.view.match?.id || saved.epoch !== data.view.match?.epoch) pending.current.delete(id);
              else if (ws !== lastSent.current) ws.send(packet);
            }
          }
          lastSent.current = ws;
        } else if (data.type === 'ack') {
          pending.current.delete(data.requestId);
          setNotice(data.error ?? '');
        } else if (data.type === 'error') setNotice(data.message);
        else if (data.type === 'transfer') setTransfer(data.code);
      };
      let requestedClose = false;
      ws.onclose = event => {
        if (stopped || requestedClose) return;
        if ([4001, 4003].includes(event.code)) {
          setConnection(event.code === 4001 ? 'この端末の操作権が移りました' : 'ルームへのアクセスが終了しました');
          localStorage.removeItem(`cc.join.${room}`);
          setJoined(false);
        } else {
          setConnection('通信が切れました。再接続します…');
          retry = setTimeout(connect, Math.min(5000, 450 * (2 ** attempt++)));
        }
      };
      return () => { requestedClose = true; ws.close(); };
    };
    const closeFirst = connect();
    return () => { stopped = true; clearTimeout(retry); closeFirst?.(); socket.current?.close(); };
  }, [room, joined]);
  const lastSent = useRef<WebSocket | null>(null);

  function send(data: object) {
    if (socket.current?.readyState !== WebSocket.OPEN) { setNotice('再接続を待ってください'); return false; }
    socket.current.send(JSON.stringify(data));
    return true;
  }

  function order(data: object) {
    if (!view?.match) return;
    const id = randomRequestId();
    const message = { type: 'command', requestId: id, matchId: view.match.id, epoch: view.match.epoch, order: data };
    if (send(message)) pending.current.set(id, JSON.stringify(message));
  }

  function enter(id: string) {
    setRoom(id); setJoined(true); setView(undefined); setNotice(''); setHistory(undefined); setPastMatches(undefined);
    localStorage.setItem(`cc.join.${id}`, '1');
    location.hash = '';
    window.history.replaceState(null, '', `/room/${id}`);
  }

  async function join(create: boolean) {
    setWorking(true); setNotice('');
    try {
      const data = await api(create ? '/api/rooms' : `/api/rooms/${(room || incoming.trim()).toUpperCase()}/join`, { name, hostCode });
      enter(data.roomId);
    } catch (error) { setNotice((error as Error).message); }
    finally { setWorking(false); }
  }

  async function useTransfer() {
    setWorking(true);
    const id = (room || incoming.trim()).toUpperCase();
    const key = `cc.transfer.${id}`;
    try {
      let credential = sessionStorage.getItem(key);
      if (!credential) {
        const bytes = crypto.getRandomValues(new Uint8Array(32));
        credential = btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
        sessionStorage.setItem(key, credential);
      }
      const result = await api(`/api/rooms/${id}/transfer`, { code: transfer.trim(), credential });
      sessionStorage.removeItem(key); enter(result.roomId); setTransfer('');
    } catch (error) { setNotice((error as Error).message); }
    finally { setWorking(false); }
  }

  async function readHistory(id: string) {
    try { setHistory((await api(`/api/rooms/${room}/history/${id}`)).events); }
    catch (error) { setNotice((error as Error).message); }
  }

  async function listHistories() {
    try { setPastMatches((await api(`/api/rooms/${room}/history`)).entries); }
    catch (error) { setNotice((error as Error).message); }
  }

  const player = view?.seats.find(s => s.id === view.self);
  const host = view?.self && view.self === view.host;
  function home() { setRoom(''); setJoined(false); setView(undefined); setHistory(undefined); setPastMatches(undefined); setNotice(''); setConnection(''); window.history.replaceState(null, '', '/'); }

  return <>
    <header className="top">
      <button className="wordmark" onClick={home}><span className="mark" aria-hidden="true" />Capital Chronicle</button>
      {room && <span className="room-tag">ルーム {room}</span>}
    </header>
    <main>
      {notice && <p className="notice" role="alert">{notice}</p>}
      {view?.notice && <p className="notice" role="status">{view.notice.text}</p>}
      {connection && <p className="notice" role="status">{connection}</p>}
      {!joined && <section className="opening">
        <div><h1>{room ? '招待ルームに参加' : 'Capital Chronicle'}</h1>
          {!room && <p>都を築き、共有財源で味方と戦うブラウザチーム戦。</p>}
        </div>
        <form onSubmit={e => { e.preventDefault(); void join(false); }}>
          {!room && <label className="outlined-field"><span>ゲーム</span><select><option>Capital Chronicle</option></select></label>}
          <label className="outlined-field"><span>表示名</span><input value={name} onChange={e => setName(e.target.value)} maxLength={20} autoComplete="nickname" required /></label>
          {!room && <label className="outlined-field"><span>ルーム ID</span><input value={incoming} onChange={e => setIncoming(e.target.value)} maxLength={12} autoCapitalize="characters" /></label>}
          <button className="primary" disabled={working || !name.trim() || !(room || incoming)}>参加する</button>
        </form>
        {!room && <><label className="outlined-field"><span>招待者コード（公開環境でのルーム作成用）</span><input type="password" value={hostCode} onChange={e => setHostCode(e.target.value)} /></label><button className="outline" disabled={working || !name.trim()} onClick={() => void join(true)}>ルームを作成</button></>}
        <details><summary>別端末から移行</summary><label className="outlined-field"><span>移行コード</span><input value={transfer} onChange={e => setTransfer(e.target.value)} /></label><button disabled={working || !(room || incoming) || !transfer} onClick={() => void useTransfer()}>この端末に移行</button></details>
      </section>}
      {view && joined && (view.phase === 'lobby' || view.phase === 'countdown') && <section className="lobby">
        <LobbyHeading key={room} room={room} />
        {view.phase === 'countdown' && <p className="notice" role="status">開始まで {Math.ceil(view.countDownMs / 1000)} 秒</p>}
        {host && <div className="settings">
          <label className="outlined-field"><span>対戦形式</span><select value={view.settings.cooperative === false ? 'manual' : 'cooperative'} onChange={e => send({ type: 'format', cooperative: e.target.value === 'cooperative' })}><option value="cooperative">対AI協力</option><option value="manual">手動編成</option></select></label>
          <label className="outlined-field"><span>シーズン秒数</span><input key={view.settings.seasonSeconds} type="number" min="1" max="120" defaultValue={view.settings.seasonSeconds} onBlur={e => send({ type: 'season', seconds: Number(e.target.value) })} /></label>
          <label className="check"><input type="checkbox" checked={view.settings.spectators} onChange={e => send({ type: 'spectators', allowed: e.target.checked })} />観戦を許可</label>
        </div>}
        <div className="columns">{sides.map((label, team) => <section className="panel" key={label}><h2 className="team-heading"><span className={`team-shape${team === 1 ? ' red' : ''}`} aria-hidden="true" />{label}</h2>
          <ul>{view.seats.filter(s => s.team === team && s.connection !== 'left').map(s => <li key={s.id}><div>{s.name}{s.id === view.host && ' · ホスト'}{s.ready && ' · 準備完了'}</div>
            {host && <div className="actions"><button className="text-button" onClick={() => send({ type: 'team', seat: s.id, team: 1 - team })}>チーム変更</button>{s.id !== view.host && <><button className="text-button" onClick={() => send({ type: 'removeSeat', seat: s.id })}>退出</button>{!s.ai && <button className="text-button" onClick={() => send({ type: 'host', seat: s.id })}>ホスト移譲</button>}</>}</div>}</li>)}</ul>
          {host && <button className="outline" onClick={() => send({ type: 'addAi', team })}>AIを追加</button>}
        </section>)}</div>
        <div className="actions">{player && <button className={host ? 'outline' : 'primary'} onClick={() => send({ type: 'ready', ready: !player.ready })}>{player.ready ? '準備を取り消す' : '準備完了'}</button>}{host && <button className="primary" onClick={() => send({ type: 'start' })}>試合開始</button>}</div>
      </section>}
      {view && joined && view.phase === 'in_match' && view.match && <Board key={view.match.id} game={view.match} seat={player?.id} team={player?.team} order={order} />}
      {view && joined && host && view.phase === 'in_match' && <label className="check"><input type="checkbox" checked={view.settings.spectators} onChange={e => send({ type: 'spectators', allowed: e.target.checked })} />観戦を許可</label>}
      {view?.lastResult && ['lobby', 'results', 'closed'].includes(view.phase) && <section className="panel result"><h2>{resultText(view.lastResult)}</h2><div className="actions"><button onClick={() => void readHistory(view.lastResult!.id)}>年表を表示</button>{joined && host && view.phase === 'results' && <button className="primary" onClick={() => { setHistory(undefined); send({ type: 'rematch' }); }}>同じルームで再戦</button>}</div></section>}
      {room && (!view || view.phase !== 'in_match') && <section className="panel result">
        <div className="actions">
          <button onClick={() => void listHistories()}>過去の試合を表示</button>
          {pastMatches?.map(entry => <button key={entry.id} onClick={() => void readHistory(entry.id)}>{new Date((entry.expiresAt ?? 0) - 86_400_000).toLocaleString()} · {resultText(entry)}</button>)}
        </div>
        {pastMatches?.length === 0 && <p>閲覧可能な年表はありません</p>}
        {history && <EventList events={history} />}
      </section>}
      {joined && player && <details className="room-tools"><summary>別端末へ移行</summary><button className="outline" onClick={() => send({ type: 'transfer' })}>移行コードを発行</button>{transfer && <p className="break">{transfer}</p>}</details>}
    </main>
  </>;
}

function EventList({ events }: { events: GameEvent[] }) {
  return <ol className="events">{events.map(e => <li key={e.index}><span className="event-time">{Math.floor(e.season / 4) + 1}年目 {seasons[e.season % 4]}</span> {e.label}{e.amount === undefined ? '' : ` (${e.amount > 0 ? '+' : ''}${e.amount})`}</li>)}</ol>;
}

function Board({ game, seat, team, order }: { game: GameView; seat?: string; team?: TeamId; order: (data: object) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const map = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: number; x: number; y: number; moved: boolean } | null>(null);
  const instructionsId = useId();
  const [selected, setSelected] = useState<number>();
  const [unitId, setUnit] = useState<number>();
  const [mode, setMode] = useState('');
  const [cursor, setCursor] = useState<number>();
  const [keyboardActive, setKeyboardActive] = useState(false);
  const [dark, setDark] = useState(() => matchMedia('(prefers-color-scheme: dark)').matches);
  const unit = game.units.find(u => u.id === unitId && u.owner === seat);
  const cell = selected === undefined ? undefined : game.cells[selected];
  const building = game.facilities.find(f => f.cell === selected);
  const picked = game.units.find(u => u.cell === selected && !u.onboard);
  const treasury = team === undefined ? null : game.teams[team];
  const size = 35;
  useEffect(() => {
    const scheme = matchMedia('(prefers-color-scheme: dark)');
    const change = (event: MediaQueryListEvent) => setDark(event.matches);
    scheme.addEventListener('change', change);
    return () => scheme.removeEventListener('change', change);
  }, []);
  useEffect(() => {
    if (canvas.current) drawBoard(canvas.current, game, size, selected, unitId, keyboardActive ? cursor : undefined);
  }, [game, selected, unitId, cursor, keyboardActive, dark]);

  function focusCell(id: number) {
    setCursor(id);
    const viewport = map.current;
    const surface = canvas.current;
    if (!viewport || !surface) return;
    const width = surface.clientWidth / game.width;
    const height = surface.clientHeight / game.height;
    const x = id % game.width * width;
    const y = Math.floor(id / game.width) * height;
    viewport.scrollLeft = Math.max(x + width - viewport.clientWidth, Math.min(x, viewport.scrollLeft));
    viewport.scrollTop = Math.max(y + height - viewport.clientHeight, Math.min(y, viewport.scrollTop));
  }

  function keyOnBoard(event: React.KeyboardEvent<HTMLDivElement>) {
    const position = cursor ?? selected ?? game.cities.find(city => city.seat === seat && city.hp > 0)?.cell ?? 0;
    const x = position % game.width, y = Math.floor(position / game.width);
    switch (event.key) {
      case 'ArrowUp': focusCell(Math.max(0, y - 1) * game.width + x); break;
      case 'ArrowDown': focusCell(Math.min(game.height - 1, y + 1) * game.width + x); break;
      case 'ArrowLeft': focusCell(y * game.width + Math.max(0, x - 1)); break;
      case 'ArrowRight': focusCell(y * game.width + Math.min(game.width - 1, x + 1)); break;
      case 'Enter': case ' ': if (!event.repeat) choose(position); break;
      case 'Escape': setMode(''); setUnit(undefined); break;
      default: return;
    }
    setKeyboardActive(true);
    event.preventDefault();
  }

  function trackDrag(event: React.PointerEvent<HTMLCanvasElement>) {
    const gesture = drag.current;
    if (gesture?.id === event.pointerId && Math.hypot(event.clientX - gesture.x, event.clientY - gesture.y) > 8) {
      gesture.moved = true;
    }
  }

  function tapBoard(event: React.PointerEvent<HTMLCanvasElement>) {
    const gesture = drag.current;
    if (gesture?.id !== event.pointerId) return;
    trackDrag(event);
    drag.current = null;
    if (gesture.moved) return;
    // Pointer capture can target the canvas after the touch leaves its visible clip.
    if (document.elementFromPoint(event.clientX, event.clientY) !== event.currentTarget) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const x = Math.floor((event.clientX - rect.left) / rect.width * game.width);
    const y = Math.floor((event.clientY - rect.top) / rect.height * game.height);
    if (x < 0 || x >= game.width || y < 0 || y >= game.height) return;
    const id = y * game.width + x;
    setCursor(id);
    setKeyboardActive(false);
    choose(id);
  }

  function choose(id: number) {
    if (!game.cells[id]) return;
    setSelected(id);
    const targetUnit = game.units.find(u => u.cell === id && u.owner === seat);
    const targetBuilding = game.facilities.find(f => f.cell === id);
    if (unit && mode) {
      const data = { cell: id, unit: unit.id, facility: targetBuilding?.id };
      if (mode.startsWith('build:')) order({ ...data, kind: 'build', name: mode.slice(6) });
      else order({ ...data, kind: mode });
      setMode(''); return;
    }
    if (targetUnit) { setUnit(targetUnit.id); return; }
    if (unit && seat && unit.cell !== id) {
      const enemy = game.cities.some(c => c.cell === id && c.team !== team && c.hp > 0) || game.units.some(u => u.cell === id && u.team !== team) || targetBuilding?.team !== undefined && targetBuilding.team !== team;
      order({ kind: enemy ? 'attack' : 'move', unit: unit.id, cell: id });
    }
  }

  const canManage = !!seat && !!game.cities.find(c => c.seat === seat && c.hp > 0);
  const unlocked = (name: string) => treasury?.research.includes(name);
  const available = TECHNOLOGIES.filter(t => treasury && t.age <= treasury.age && !treasury.research.includes(t.name) && t.requires.every(n => treasury.research.includes(n)));
  const recruit: (keyof typeof UNITS)[] = ['infantry', 'archer', 'cavalry', 'engineer'];
  const unlocks = { pike: 'パイク兵', gunner: '火縄銃', dragoon: '竜騎兵', mountedGun: '銃騎兵', scout: '高機動偵察', machine: '機械化騎兵', tank: '戦車 I', gatling: 'ガトリング機構' } as const;
  for (const [kind, need] of Object.entries(unlocks)) if (unlocked(need)) recruit.push(kind as keyof typeof UNITS);

  const cursorCell = cursor === undefined ? undefined : game.cells[cursor];
  const cursorTeam = cursorCell?.team;
  const cursorFacility = game.facilities.find(facility => facility.cell === cursor);
  const cursorUnit = game.units.find(unit => unit.cell === cursor && !unit.onboard);
  const cursorCity = game.cities.find(city => city.cell === cursor && city.hp > 0);
  const cursorLabel = cursorCell ? [
    formatCell(cursorCell.id, game.width), terrainLabels[cursorCell.terrain], cursorTeam == null ? '中立・未確認' : sides[cursorTeam],
    cursorCity && `${sides[cursorCity.team]}の都`, cursorFacility && FACILITIES[cursorFacility.kind],
    cursorUnit && `${sides[cursorUnit.team]}の${UNITS[cursorUnit.kind]}`,
  ].filter(Boolean).join('、') : '';

  function chooseCoordinates(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const column = Number(fields.get('column'));
    const row = Number(fields.get('row'));
    if (!Number.isInteger(column) || !Number.isInteger(row) || column < 1 || column > game.width || row < 1 || row > game.height) return;
    const id = (row - 1) * game.width + column - 1;
    focusCell(id);
    choose(id);
  }

  return <section className="battlefield">
    <div className="battle-head"><h1 className="sr-only">戦場</h1><strong>{Math.floor(game.season / 4) + 1}年目 {seasons[game.season % 4]}</strong><span>残り {Math.ceil((game.seasonTicks - game.tick % game.seasonTicks) / 10)}秒</span>{treasury && <strong>{eras[treasury.age]} · 財源 {treasury.funds}</strong>}{game.paused && <span role="status">一時停止中</span>}</div>
    <div className="battle-layout">
      <div>
        <div ref={map} className="map-scroll" role="group" aria-label="盤面操作" aria-describedby={instructionsId}
          onScroll={() => { if (drag.current) drag.current.moved = true; }}
          tabIndex={0} onKeyDown={keyOnBoard} onBlur={() => setKeyboardActive(false)} onFocus={event => {
            if (!event.currentTarget.matches(':focus-visible')) return;
            setKeyboardActive(true);
            focusCell(cursor ?? selected ?? game.cities.find(city => city.seat === seat && city.hp > 0)?.cell ?? 0);
          }}>
          <canvas ref={canvas} role="img" aria-label="戦場の盤面" width={game.width * size} height={game.height * size}
            onPointerDown={event => {
              if (event.isPrimary && event.button === 0) drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY, moved: false };
            }} onPointerMove={trackDrag} onPointerUp={tapBoard}
            onPointerLeave={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }} />
        </div>
        <p id={instructionsId} className="hint">{mode ? '対象セルをタップするか、矢印と Enter で選択します。' : seat ? '部隊と目的地を選ぶと移動します。タップ、または矢印と Enter を使えます。' : '観戦中'}</p>
        <p className="sr-only" role="status">{keyboardActive ? cursorLabel : ''}</p>
        <div className="map-legend"><span><i className="team-shape" aria-hidden="true" />青軍</span><span><i className="team-shape red" aria-hidden="true" />朱軍</span></div>
        <details><summary>座標でセルを選ぶ</summary>
          <p className="hint">左上は1列 1行。盤面は{game.width}列 × {game.height}行です。</p>
          <form className="settings coordinate-form" onSubmit={chooseCoordinates}>
            <label className="outlined-field"><span>列</span><input name="column" type="number" min="1" max={game.width} required /></label>
            <label className="outlined-field"><span>行</span><input name="row" type="number" min="1" max={game.height} required /></label>
            <button className="outline">セルを選択</button>
          </form>
        </details>
      </div>
      <aside className="panel control"><h2>{cell ? `${formatCell(cell.id, game.width)} · ${terrainLabels[cell.terrain]}` : '命令'}</h2>
        <p role="status" className={cell ? undefined : 'sr-only'}>{cell && <>
          <span className="sr-only">{formatCell(cell.id, game.width)}、{terrainLabels[cell.terrain]}、</span>
          {cell.team === null ? '中立・未確認' : sides[cell.team]}
          {building && ` · ${FACILITIES[building.kind]}${building.readyAt > game.tick || building.remaining !== undefined ? '（建設中）' : ''}`}
          {picked && ` · ${UNITS[picked.kind]}`}
        </>}</p>
        {unit && <><h3>{UNITS[unit.kind]} · 耐久 {unit.hp}</h3><p>部隊の現在地：{formatCell(unit.cell, game.width)}</p><div className="actions">
          <button onClick={() => { setUnit(undefined); setMode(''); }}>選択取消</button>
          <button onClick={() => { setMode(''); order({ kind: 'stop', unit: unit.id }); }}>停止</button>
          <button onClick={() => setMode('retreat')}>撤退</button><button onClick={() => order({ kind: 'disband', unit: unit.id })}>解体</button>
          {unlocked('歩兵の陣形') || unlocked('弓兵の陣形') ? <button onClick={() => order({ kind: 'formation', unit: unit.id })}>陣形</button> : null}
          {unit.kind === 'dragoon' && <button onClick={() => order({ kind: 'dismount', unit: unit.id })}>乗降</button>}
          {unlocked('船') && <button onClick={() => setMode(unit.onboard ? 'land' : 'board')}>{unit.onboard ? '上陸' : '乗船'}</button>}
          {building?.kind === 'barracks' && building.owner === seat && <><button onClick={() => order({ kind: 'attach', unit: unit.id, facility: building.id })}>再所属</button>{[['槍装備','spear','槍の研究'],['弩装備','crossbow','弩の研究'],['銃兵に変更','gunner','火縄銃'],['弓兵に変更','archer','火縄銃']].filter(x => unlocked(x[2])).map(([label, kind]) => <button key={kind} onClick={() => order({ kind: 'switch', name: kind, unit: unit.id, facility: building.id })}>{label}</button>)}</>}
        </div></>}
        {canManage && cell && cell.plotFor === seat && !building && <div className="actions">{(['farm', 'lab', 'barracks'] as const).filter(k => k !== 'barracks' || unlocked('兵舎')).map(k => <button key={k} onClick={() => order({ kind: 'build', name: k, cell: cell.id })}>{FACILITIES[k]}を建設</button>)}</div>}
        {canManage && unit?.kind === 'engineer' && <div className="actions">{([['bridge',''],['boat','船'],['pontoon','浮体橋梁'],['fort','砦'],['barrier','防衛設備'],['siege','攻城兵器'],['cannon','大砲'],['trench','塹壕'],['tunnel','短距離トンネル'],['antiTank','対戦車防衛設備']] as const).filter(([, need]) => !need || unlocked(need)).map(([kind]) => <button key={kind} onClick={() => setMode(`build:${kind}`)}>{FACILITIES[kind]}を施工</button>)}<button onClick={() => setMode('work')}>施工再開・修理</button></div>}
        {canManage && building?.owner === seat && <button onClick={() => order({ kind: 'remove', facility: building.id })}>施設を撤去</button>}
        {canManage && building?.kind === 'barracks' && building.owner === seat && building.readyAt <= game.tick && <div className="actions">{recruit.map(k => <button key={k} onClick={() => order({ kind: 'enlist', facility: building.id, name: k })}>{UNITS[k]}を編成</button>)}</div>}
        {seat && building?.kind === 'lab' && building.team === team && building.readyAt <= game.tick && <div className="actions">{available.map(t => <button title={t.effect} key={t.name} onClick={() => order({ kind: 'research', facility: building.id, name: t.name })}>{t.name}を研究</button>)}{game.jobs.filter(j => j.facility === building.id).map(j => <p key={j.name}>{j.name} · 研究中 {building.owner === seat && <button onClick={() => order({ kind: 'cancelResearch', facility: building.id })}>中止</button>}</p>)}</div>}
        {canManage && cell && unlocked('航空偵察') && <button onClick={() => order({ kind: 'recon', cell: cell.id })}>この範囲を航空偵察</button>}
        {seat && <button onClick={() => order({ kind: 'surrender', desired: !game.votes.includes(seat) })}>{game.votes.includes(seat) ? '降参票を撤回' : '降参に賛成'}</button>}
      </aside>
    </div>
    <details><summary>味方の支出・試合履歴</summary><EventList events={game.events} /></details>
  </section>;
}

createRoot(document.getElementById('root')!).render(<App />);
