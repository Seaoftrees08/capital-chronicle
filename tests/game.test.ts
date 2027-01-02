import { describe, expect, it } from 'vitest';
import type { Seat } from '../src/shared/model.js';
import { Match, WIDTH } from '../src/server/game.js';
import { TECHNOLOGIES } from '../src/shared/technology.js';
import { applyRoomDelta, roomDelta } from '../src/shared/sync.js';

function players(left = 1, right = 1): Seat[] {
  return [...Array.from({ length: left }, (_, i) => ({ id: `l${i}`, name: `Sea ${i}`, team: 0 as const, ai: false, ready: true, connection: 'connected' as const })),
    ...Array.from({ length: right }, (_, i) => ({ id: `r${i}`, name: `Red ${i}`, team: 1 as const, ai: false, ready: true, connection: 'connected' as const }))];
}
function advance(game: Match, seats: Seat[], ticks: number) {
  for (let tick = 0; tick < ticks; tick++) game.step(seats);
}

describe('M1 match', () => {
  it.each([[3, 3], [6, 6], [2, 1]])('assigns cities and five exclusive home slots in %d vs %d', (left, right) => {
    const seats = players(left, right);
    const game = new Match('game', 1, seats, 60, 11);
    expect(game.cities).toHaveLength(left + right);
    expect(game.teams.map(team => team.funds)).toEqual([24 * left, 24 * right]);
    for (const seat of seats) expect(game.cells.filter(cell => cell.plotFor === seat.id)).toHaveLength(5);
  });

  it('researches barracks, builds without engineers, enlists, and denies demolition while assigned', () => {
    const seats = players(); const pilot = seats[0];
    const game = new Match('game', 1, seats, 8, 44);
    const lab = game.facilities.find(f => f.kind === 'lab' && f.owner === pilot.id)!;
    const tile = game.cells.find(cell => cell.plotFor === pilot.id && !game.facilities.some(f => f.cell === cell.id))!;
    expect(game.order(pilot, { kind: 'build', name: 'barracks', cell: tile.id })).toBe('研究が必要です');
    expect(game.order(pilot, { kind: 'research', name: '兵舎', facility: lab.id })).toBeUndefined();
    advance(game, seats, 20);
    expect(game.order(pilot, { kind: 'build', name: 'barracks', cell: tile.id })).toBeUndefined();
    advance(game, seats, 81);
    const barracks = game.facilities.find(f => f.kind === 'barracks')!;
    expect(game.order(pilot, { kind: 'enlist', name: 'engineer', facility: barracks.id })).toBeUndefined();
    advance(game, seats, 21);
    expect(game.units.some(unit => unit.barracks === barracks.id && unit.kind === 'engineer')).toBe(true);
    expect(game.order(pilot, { kind: 'remove', facility: barracks.id })).toBe('撤去できません');
  });

  it('uses a shared debt slot and resets it only after the seasonal close', () => {
    const seats = players(2); const game = new Match('game', 1, seats, 2, 2);
    game.teams[0].funds = 0;
    for (const [index, seat] of seats.slice(0, 2).entries()) {
      const tile = game.cells.find(c => c.plotFor === seat.id && !game.facilities.some(f => f.cell === c.id))!;
      const response = game.order(seat, { kind: 'build', name: 'farm', cell: tile.id });
      expect(response).toBe(index ? '残高不足' : undefined);
    }
    expect(game.teams[0].debtUsed).toBe(true);
    game.teams[0].funds = 20;
    advance(game, seats, 20);
    expect(game.teams[0].debtUsed).toBe(false);
  });

  it('distinguishes free recovery from borrowing and withholds hostile financial data', () => {
    const seats = players(); const game = new Match('game', 1, seats, 2, 3);
    const field = game.facilities.find(f => f.kind === 'farm' && f.team === 0)!;
    const location = field.cell;
    game.order(seats[0], { kind: 'remove', facility: field.id });
    game.teams[0].funds = -3;
    game.teams[0].debtUsed = true;
    expect(game.order(seats[0], { kind: 'build', name: 'farm', cell: location })).toBeUndefined();
    expect(game.teams[0].funds).toBe(-3);
    expect(game.teams[0].rescueUsed).toBe(true);
    expect(game.view(1).teams[0]).toBeNull();
    expect(game.view(1).events.some(e => e.team === 0)).toBe(false);
  });

  it('captures a vacated tile after one season and keeps reward spent during ruin', () => {
    const seats = players(); const game = new Match('game', 1, seats, 4, 7);
    const target = 6 * WIDTH + 14;
    game.cells[target].team = 1; game.cells[target].home = 1;
    game.units[0].cell = target;
    advance(game, seats, 40);
    expect(game.cells[target].team).toBe(1);
    advance(game, seats, 1);
    expect(game.cells[target].team).toBe(0);
    expect(game.events.find(e => e.kind === 'occupation')?.amount).toBe(2);
    game.units[0].cell--;
    game.units[1].cell = target;
    advance(game, seats, 21);
    expect(game.cells[target].team).toBe(1);
    expect(game.events.filter(e => e.kind === 'occupation').at(-1)?.amount).toBe(0);
  });

  it('recalculates the original surrender votes once a seat actually leaves', () => {
    const seats = players(4, 2); const game = new Match('game', 1, seats, 2, 9);
    game.order(seats[0], { kind: 'surrender', desired: true });
    game.order(seats[1], { kind: 'surrender', desired: true });
    game.judge(seats); expect(game.result).toBeUndefined();
    seats[2].connection = 'grace';
    game.judge(seats); expect(game.result).toBeUndefined();
    seats[2].connection = 'left'; game.removeSeats([seats[2]], seats); game.judge(seats);
    expect(game.result?.winner).toBe(1);
  });

  it('takes a capital through ordinary attack orders', () => {
    const seats = players(); const game = new Match('game', 1, seats, 60, 3);
    game.units[0].cell = game.cities[1].cell - 2;
    game.units[1].kind = 'archer'; game.units[1].hp = 10;
    expect(game.order(seats[0], { kind: 'attack', unit: game.units[0].id, cell: game.cities[1].cell })).toBeUndefined();
    advance(game, seats, 240);
    expect(game.result?.winner).toBe(0);
    expect(game.events.some(e => e.kind === 'capital' && e.team === 1)).toBe(true);
  });

  it('discovers a moving boat only from the shore and waits for an occupied landing cell', () => {
    const seats = players();
    const game = new Match('boat', 1, seats, 10, 7);
    const water = 7 * WIDTH + 9;
    const shore = water - 1;
    const passenger = game.units[0];
    passenger.kind = 'engineer';
    passenger.cell = shore;
    game.cells[shore].team = 0;
    game.teams[0].research.push('船');
    expect(game.order(seats[0], { kind: 'build', name: 'boat', unit: passenger.id, cell: water })).toBeUndefined();
    advance(game, seats, 65);
    const boat = game.facilities.find(facility => facility.kind === 'boat')!;
    const scout = game.units[1];
    expect(game.view(1).facilities.some(facility => facility.id === boat.id)).toBe(false);
    scout.cell = water + 1;
    expect(game.view(1).facilities.some(facility => facility.id === boat.id)).toBe(true);
    expect(game.order(seats[0], { kind: 'board', unit: passenger.id, facility: boat.id })).toBeUndefined();
    expect(game.order(seats[0], { kind: 'land', unit: passenger.id, cell: scout.cell })).toBeUndefined();
    advance(game, seats, 1);
    expect(passenger.onboard).toBe(boat.id);
    const destination = water + 2 * WIDTH;
    expect(game.order(seats[0], { kind: 'move', unit: passenger.id, cell: destination })).toBeUndefined();
    advance(game, seats, 1);
    expect(boat.cell).toBe(water + WIDTH);
    scout.cell = destination + 1;
    advance(game, seats, 30);
    expect(boat.cell).toBe(destination);
    expect(game.order(seats[0], { kind: 'land', unit: passenger.id, cell: scout.cell })).toBeUndefined();
    advance(game, seats, 8);
    expect(passenger.onboard).toBe(boat.id);
    scout.cell += 1;
    advance(game, seats, 1);
    expect(passenger.cell).toBe(destination + 1);
    expect(passenger.onboard).toBeUndefined();
  });

  it('uses the ordinary rules to research, enlist, and advance a rule-based opponent', () => {
    const seats = players();
    const cpu = seats[1];
    cpu.ai = true;
    const game = new Match('cpu', 1, seats, 25, 4);
    for (let tick = 0; tick < 1800 && !game.result; tick++) {
      if (tick % 20 === 0) {
        const order = game.ai(cpu);
        if (order) game.order(cpu, order);
      }
      game.step(seats);
    }
    expect(game.teams[1].research).toContain('兵舎');
    expect(game.events.some(event => event.team === 1 && event.kind === 'enlist')).toBe(true);
    expect(game.units.some(unit => unit.team === 1 && unit.cell % WIDTH < 9) || game.result?.winner === 1).toBe(true);
  });

  it('replans a large AI team’s first research when its treasury is below the actual cost', () => {
    const seats = players(1, 6);
    const cpu = seats[1];
    cpu.ai = true;
    const game = new Match('cpu-cost', 1, seats, 60, 5);
    game.teams[1].funds = 7;
    expect(game.ai(cpu)?.kind).toBe('move');
    game.teams[1].funds = 8;
    expect(game.ai(cpu)).toMatchObject({ kind: 'research', name: '兵舎' });
  });

  it('keeps researched branches and visible snapshot changes deterministic', () => {
    const seats = players(); const game = new Match('game', 1, seats, 60, 3);
    expect(TECHNOLOGIES).toHaveLength(52);
    expect(new Set(TECHNOLOGIES.map(t => t.name)).size).toBe(TECHNOLOGIES.length);
    const before = { id: 'r', phase: 'in_match' as const, countDownMs: 0, host: seats[0].id, spectators: false,
      settings: { spectators: false, seasonSeconds: 60 }, self: seats[0].id, spectator: false, seats, match: structuredClone(game.view(0)) };
    game.units[0].cell++;
    advance(game, seats, 1);
    const after = { ...before, match: game.view(0) };
    expect(applyRoomDelta(before, roomDelta(before, after)!)).toEqual(after);
  });
});
