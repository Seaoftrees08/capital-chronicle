import type { GameView, RoomView } from './model.js';

const indexes = ['cells', 'cities', 'facilities', 'units'] as const;
type Index = (typeof indexes)[number];
type Keyed = GameView[Index][number];
type Changes = { put: Keyed[]; remove: (number | string)[] };
export interface RoomDelta {
  room: Partial<Omit<RoomView, 'match'>>;
  removedRoom: (keyof Omit<RoomView, 'match'>)[];
  game?: Partial<Omit<GameView, Index>>;
  removedGame?: (keyof Omit<GameView, Index>)[];
  indexes?: Partial<Record<Index, Changes>>;
}

function equal(a: unknown, b: unknown) { return JSON.stringify(a) === JSON.stringify(b); }
function key(value: Keyed) { return 'seat' in value ? value.seat : value.id; }
function changed<T extends object>(before: T, after: T) {
  const puts: Partial<T> = {};
  const removed: (keyof T)[] = [];
  for (const id of new Set([...Object.keys(before), ...Object.keys(after)]) as Set<keyof T>) {
    if (equal(before[id], after[id])) continue;
    if (after[id] === undefined) removed.push(id);
    else puts[id] = after[id];
  }
  return [puts, removed] as const;
}

export function roomDelta(before: RoomView, after: RoomView): RoomDelta | undefined {
  if (before.match?.id !== after.match?.id || before.match?.epoch !== after.match?.epoch) return;
  const { match: old, ...oldRoom } = before;
  const { match: next, ...newRoom } = after;
  const [room, removedRoom] = changed(oldRoom, newRoom);
  if (!old || !next) return { room, removedRoom };
  const { cells: oc, cities: ot, facilities: of, units: ou, ...oldGame } = old;
  const { cells: nc, cities: nt, facilities: nf, units: nu, ...newGame } = next;
  const [game, removedGame] = changed(oldGame, newGame);
  const changes: RoomDelta['indexes'] = {};
  const oldLists = [oc, ot, of, ou], newLists = [nc, nt, nf, nu];
  indexes.forEach((index, i) => {
    const previous = new Map(oldLists[i].map(item => [key(item), item]));
    const current = new Map(newLists[i].map(item => [key(item), item]));
    const put = [...current].filter(([id, item]) => !equal(previous.get(id), item)).map(([, item]) => item);
    const remove = [...previous.keys()].filter(id => !current.has(id));
    if (put.length || remove.length) changes[index] = { put, remove };
  });
  return { room, removedRoom, game, removedGame, indexes: changes };
}

export function applyRoomDelta(previous: RoomView, delta: RoomDelta): RoomView {
  const room: RoomView = { ...previous, ...delta.room };
  for (const key of delta.removedRoom) Reflect.deleteProperty(room, key);
  if (previous.match && delta.game) {
    const match = { ...previous.match, ...delta.game };
    for (const key of delta.removedGame ?? []) Reflect.deleteProperty(match, key);
    for (const index of indexes) {
      const updates = delta.indexes?.[index];
      if (!updates) continue;
      const items = new Map(match[index].map(item => [key(item), item]));
      updates.remove.forEach(id => items.delete(id));
      updates.put.forEach(item => items.set(key(item), item));
      const list = [...items.values()];
      if (index === 'cells') list.sort((a, b) => Number(key(a)) - Number(key(b)));
      Reflect.set(match, index, list);
    }
    room.match = match;
  }
  return room;
}
