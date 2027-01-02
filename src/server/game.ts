import { randomInt } from 'node:crypto';
import {
  FACILITIES, UNITS, other, type Cell, type City, type Facility, type FacilityKind,
  type GameEvent, type GameResult, type GameView, type Seat, type Team, type TeamId, type Terrain, type Unit, type UnitKind,
} from '../shared/model.js';
import { TECHNOLOGIES, TECHNOLOGY } from '../shared/technology.js';

export const TICK_MS = 100;
export const WIDTH = 19;
export const HEIGHT = 15;
const SEASONS = [4, 6, 12, 0];
const HOME_ROWS = [6, 9, 3, 12, 0, 14];

const units: Record<UnitKind, { hp: number; range: number; damage: number; delay: number; cost: number; needs?: string }> = {
  infantry: { hp: 16, range: 1, damage: 3, delay: 7, cost: 4 },
  archer: { hp: 10, range: 2, damage: 2, delay: 8, cost: 5 },
  cavalry: { hp: 15, range: 1, damage: 5, delay: 5, cost: 7 },
  engineer: { hp: 11, range: 1, damage: 1, delay: 8, cost: 6 },
  pike: { hp: 16, range: 1, damage: 4, delay: 8, cost: 6, needs: 'パイク兵' },
  gunner: { hp: 12, range: 2, damage: 5, delay: 8, cost: 7, needs: '火縄銃' },
  dragoon: { hp: 15, range: 1, damage: 4, delay: 5, cost: 7, needs: '竜騎兵' },
  mountedGun: { hp: 15, range: 2, damage: 4, delay: 5, cost: 8, needs: '銃騎兵' },
  scout: { hp: 10, range: 0, damage: 0, delay: 3, cost: 5, needs: '高機動偵察' },
  machine: { hp: 20, range: 1, damage: 6, delay: 5, cost: 9, needs: '機械化騎兵' },
  tank: { hp: 24, range: 2, damage: 7, delay: 8, cost: 12, needs: '戦車 I' },
  gatling: { hp: 12, range: 3, damage: 3, delay: 9, cost: 9, needs: 'ガトリング機構' },
};

const works: Record<FacilityKind, { cost: number; hp: number; needs?: string; terrain?: Terrain[] }> = {
  farm: { cost: 4, hp: 8 }, lab: { cost: 7, hp: 9 }, barracks: { cost: 8, hp: 12, needs: '兵舎' },
  bridge: { cost: 4, hp: 16, terrain: ['shallow', 'deep'] },
  pontoon: { cost: 5, hp: 9, needs: '浮体橋梁', terrain: ['shallow', 'deep'] },
  boat: { cost: 6, hp: 10, needs: '船', terrain: ['shallow', 'deep'] },
  fort: { cost: 6, hp: 16, needs: '砦', terrain: ['plain'] },
  barrier: { cost: 4, hp: 12, needs: '防衛設備', terrain: ['plain'] },
  trench: { cost: 4, hp: 8, needs: '塹壕', terrain: ['plain'] },
  siege: { cost: 6, hp: 10, needs: '攻城兵器', terrain: ['plain'] },
  cannon: { cost: 8, hp: 12, needs: '大砲', terrain: ['plain'] },
  tunnel: { cost: 6, hp: 8, needs: '短距離トンネル', terrain: ['mountain'] },
  antiTank: { cost: 5, hp: 15, needs: '対戦車防衛設備', terrain: ['plain'] },
};

export interface Order { kind: string; cell?: number; unit?: number; facility?: number; name?: string; desired?: boolean }
interface Job { facility: number; team: TeamId; name: string; until: number }
interface Enlistment { barracks: number; owner: string; kind: UnitKind; at: number }

function newTeam(funds: number): Team {
  return { funds, debtUsed: false, rescueUsed: false, age: 0, research: [], income: 0, upkeep: 0 };
}

export class Match {
  readonly cells: Cell[];
  readonly cities: City[] = [];
  readonly facilities: Facility[] = [];
  readonly units: Unit[] = [];
  readonly events: GameEvent[] = [];
  readonly jobs: Job[] = [];
  readonly votes = new Set<string>();
  readonly teams: [Team, Team];
  readonly seasonTicks: number;
  private readonly startingSizes: [number, number];
  private readonly enlistments: Enlistment[] = [];
  private readonly blockedAt = new Map<Unit, number>();
  private readonly failedGoal = new Map<Unit, number>();
  private readonly lastSeen: [Map<number, number>, Map<number, number>] = [new Map(), new Map()];
  private readonly entityIds = new Set<number>();
  private randomState: number;
  tick = 0;
  paused = false;
  result?: GameResult;

  constructor(readonly id: string, readonly epoch: number, seats: Seat[], seasonSeconds: number, seed: number) {
    this.seasonTicks = Math.round(seasonSeconds * 1000 / TICK_MS);
    this.randomState = seed || 1;
    this.startingSizes = [seats.filter(s => s.team === 0).length, seats.filter(s => s.team === 1).length];
    this.teams = [newTeam(this.startingSizes[0] * 24), newTeam(this.startingSizes[1] * 24)];
    this.cells = Array.from({ length: WIDTH * HEIGHT }, (_, id) => {
      const x = id % WIDTH, y = Math.floor(id / WIDTH);
      const terrain: Cell['terrain'] = x === 9 ? ([2, 7, 12].includes(y) ? 'shallow' : 'deep')
        : (x === 7 || x === 11) && y % 5 === 0 ? 'mountain' : 'plain';
      return { id, terrain, team: null, home: null, front: x >= 5 && x <= 13 };
    });
    for (const team of [0, 1] as const) {
      seats.filter(s => s.team === team).forEach((seat, index) => {
        const x = team === 0 ? 2 : 16, y = HOME_ROWS[index], direction = team === 0 ? 1 : -1;
        const cell = y * WIDTH + x;
        const alternateRow = y === HEIGHT - 1 ? y - 3 : y + 1;
        const plots = [cell - direction, cell + direction, cell + 2 * direction,
          alternateRow * WIDTH + x - direction, alternateRow * WIDTH + x];
        for (const plot of [...plots, cell]) {
          this.cells[plot].home = team;
          this.cells[plot].team = team;
        }
        for (const plot of plots) this.cells[plot].plotFor = seat.id;
        this.cities.push({ seat: seat.id, team, cell, hp: 25 });
        this.createFacility('farm', seat, plots[0], 0);
        this.createFacility('lab', seat, plots[1], 0);
        this.createUnit('infantry', seat, cell, undefined);
      });
    }
  }

  get season() { return Math.floor(this.tick / this.seasonTicks); }

  private random() {
    this.randomState = (Math.imul(this.randomState, 1664525) + 1013904223) >>> 0;
    return this.randomState / 4294967296;
  }

  private log(kind: string, label: string, seat?: string, team?: TeamId, amount?: number, cell?: number) {
    this.events.push({ index: this.events.length, tick: this.tick, season: this.season, kind, label, seat, team, amount, cell });
  }

  private nextEntityId() {
    let id = randomInt(1, 0x100000000);
    while (this.entityIds.has(id)) id = randomInt(1, 0x100000000);
    this.entityIds.add(id);
    return id;
  }

  private createFacility(kind: FacilityKind, seat: Seat, cell: number, readyAt: number, worker?: Unit) {
    const f: Facility = { id: this.nextEntityId(), kind, owner: seat.id, team: seat.team, cell, hp: works[kind].hp, readyAt };
    if (worker) { f.worker = worker.id; worker.work = f.id; }
    this.facilities.push(f);
    return f;
  }

  private createUnit(kind: UnitKind, seat: Seat, cell: number, barracks: number | undefined) {
    const unit: Unit = { id: this.nextEntityId(), kind, owner: seat.id, team: seat.team, cell,
      hp: units[kind].hp, next: this.tick, fireAt: this.tick, barracks };
    if (!barracks) unit.expiresAt = this.tick + this.seasonTicks * 4;
    this.units.push(unit);
    return unit;
  }

  private detach(unit: Unit) {
    delete unit.barracks;
    unit.expiresAt ??= this.tick + this.seasonTicks * 4;
  }

  private finishWork(unit: Unit) {
    const project = this.facilities.find(f => f.id === unit.work && f.readyAt > this.tick);
    if (project) {
      project.remaining = project.readyAt - this.tick;
      delete project.worker;
    }
    delete unit.work;
  }

  private removeUnit(unit: Unit) {
    this.blockedAt.delete(unit);
    this.failedGoal.delete(unit);
    this.finishWork(unit);
    const transport = this.facilities.find(f => f.boatUnit === unit.id);
    if (transport) delete transport.boatUnit;
    this.units.splice(this.units.indexOf(unit), 1);
  }

  private removeFacility(f: Facility) {
    for (const u of this.units) {
      if (u.barracks === f.id) this.detach(u);
      if (u.work === f.id) delete u.work;
    }
    const passenger = this.units.find(u => u.onboard === f.id);
    if (passenger) this.removeUnit(passenger);
    const index = this.jobs.findIndex(job => job.facility === f.id);
    if (index >= 0) this.jobs.splice(index, 1);
    const queued = this.enlistments.findIndex(job => job.barracks === f.id);
    if (queued >= 0) this.enlistments.splice(queued, 1);
    this.facilities.splice(this.facilities.indexOf(f), 1);
  }

  private claim(cell: Cell, team: TeamId, reward: boolean) {
    const paid = reward && cell.team !== null && cell.team !== team && (cell.ruinedUntil ?? 0) <= this.tick;
    cell.team = team;
    cell.ruinedUntil = this.tick + 4 * this.seasonTicks;
    delete cell.claim;
    for (const f of this.facilities.filter(f => f.cell === cell.id && f.team !== team)) this.removeFacility(f);
    if (paid) this.teams[team].funds += 2;
    this.log('occupation', `セル ${cell.id} を占領`, undefined, team, paid ? 2 : 0, cell.id);
  }

  private fall(city: City, attacker?: TeamId) {
    const already = this.events.some(e => e.kind === 'capital' && e.seat === city.seat);
    if (already) return;
    city.hp = 0;
    for (const f of this.facilities.filter(f => f.owner === city.seat)) this.removeFacility(f);
    this.log('capital', '都が陥落', city.seat, city.team, undefined, city.cell);
    if (attacker !== undefined) this.claim(this.cells[city.cell], attacker, true);
  }

  removeSeats(leaving: Seat[], remaining: Seat[]) {
    for (const seat of [...leaving].sort((a, b) => a.id.localeCompare(b.id))) {
      const city = this.cities.find(c => c.seat === seat.id);
      if (city) this.fall(city);
      this.votes.delete(seat.id);
      for (const unit of this.units.filter(u => u.owner === seat.id).sort((a, b) => a.id - b.id)) {
        const candidates = remaining.filter(r => r.team === seat.team && r.connection === 'connected'
          && this.cities.some(c => c.seat === r.id && c.hp > 0) && this.unitCount(r.id) < 5);
        if (!candidates.length) { this.removeUnit(unit); continue; }
        const receiver = candidates[Math.floor(this.random() * candidates.length)];
        unit.owner = receiver.id;
        const barracks = this.facilities.find(f => f.kind === 'barracks' && f.owner === receiver.id
          && this.ready(f) && !this.barracksInUse(f.id));
        if (barracks) { unit.barracks = barracks.id; delete unit.expiresAt; }
        else this.detach(unit);
      }
      this.log('exit', `${seat.name} が退出`, seat.id, seat.team);
    }
  }

  private ready(f: Facility) { return f.readyAt <= this.tick && f.remaining === undefined; }
  private unitCount(owner: string) {
    return this.units.filter(u => u.owner === owner).length + this.enlistments.filter(e => e.owner === owner).length;
  }
  private barracksInUse(id: number) {
    return this.units.some(u => u.barracks === id) || this.enlistments.some(e => e.barracks === id);
  }
  private has(team: TeamId, name: string) { return this.teams[team].research.includes(name); }

  private researchCost(team: TeamId, advance: boolean) {
    return Math.ceil((advance ? 8 : 4) * this.startingSizes[team] / 3);
  }
  private pay(seat: Seat, cost: number, label: string, farm = false) {
    const team = this.teams[seat.team];
    if (team.funds < cost) {
      if (!farm) return false;
      if (!team.debtUsed) team.debtUsed = true;
      else if (!team.rescueUsed && !this.facilities.some(f => f.team === seat.team && f.kind === 'farm')) {
        cost = 0;
        team.rescueUsed = true;
      } else return false;
    }
    team.funds -= cost;
    this.log('spend', `${seat.name} · ${label}`, seat.id, seat.team, -cost);
    return true;
  }

  neighbors(id: number) {
    const x = id % WIDTH;
    return [x > 0 ? id - 1 : -1, x + 1 < WIDTH ? id + 1 : -1, id - WIDTH, id + WIDTH]
      .filter(candidate => candidate >= 0 && candidate < this.cells.length);
  }

  distance(a: number, b: number) {
    return Math.abs(a % WIDTH - b % WIDTH) + Math.abs(Math.floor(a / WIDTH) - Math.floor(b / WIDTH));
  }

  private water(id: number) { return ['shallow', 'deep'].includes(this.cells[id].terrain); }
  private heavy(unit: Unit) { return unit.kind === 'machine' || unit.kind === 'tank'; }
  private mounted(unit: Unit) {
    return ['cavalry', 'mountedGun', 'scout'].includes(unit.kind) || (unit.kind === 'dragoon' && !unit.dismounted);
  }
  private canEnter(unit: Unit, cell: number) {
    const f = this.facilities.find(f => f.cell === cell && this.ready(f));
    if (f && ['fort', 'barrier', 'antiTank'].includes(f.kind) && f.team !== unit.team) return false;
    if (f && ['bridge', 'pontoon'].includes(f.kind)) return true;
    if (f?.kind === 'tunnel' && f.team === unit.team && !this.heavy(unit)) {
      return this.neighbors(cell).filter(id => this.cells[id].team === unit.team).length >= 2;
    }
    const terrain = this.cells[cell].terrain;
    return terrain === 'plain' || (terrain !== 'deep' && !this.mounted(unit) && !this.heavy(unit));
  }

  order(seat: Seat, command: Order) {
    if (seat.connection !== 'connected' || this.paused || this.result) return '現在は命令できません';
    const city = this.cities.find(c => c.seat === seat.id && c.hp > 0);
    const f = this.facilities.find(f => f.id === command.facility);
    const u = this.units.find(u => u.id === command.unit && u.owner === seat.id);
    const cell = Number.isInteger(command.cell) ? this.cells[command.cell!] : undefined;
    const team = this.teams[seat.team];
    switch (command.kind) {
      case 'surrender':
        if (seat.ai) return 'AIは投票できません';
        if (command.desired) this.votes.add(seat.id); else this.votes.delete(seat.id);
        this.log('vote', command.desired ? '降参に賛成' : '賛成を撤回', seat.id, seat.team);
        return;
      case 'build': {
        const kind = command.name as FacilityKind;
        if (!city || !cell || !Object.hasOwn(works, kind) || this.facilities.some(f => f.cell === cell.id)) return '建設できません';
        const rule = works[kind];
        if (rule.needs && !this.has(seat.team, rule.needs)) return '研究が必要です';
        if (rule.terrain) {
          if (u?.kind !== 'engineer' || u.onboard || this.distance(u.cell, cell.id) > 1 || !cell.front
              || !rule.terrain.includes(cell.terrain) || (cell.team !== seat.team && !(this.water(cell.id) && this.cells[u.cell].team === seat.team))) return '工兵と施工地点を確認してください';
        } else if (cell.plotFor !== seat.id || cell.team !== seat.team) return '自分の都の建設枠を選んでください';
        if (!this.pay(seat, rule.cost, FACILITIES[kind], kind === 'farm')) return '残高不足';
        const levels = ['I', 'II', 'III'].filter(n => this.has(seat.team, `工業 ${n}`)).length;
        const speed = rule.terrain ? (kind === 'pontoon' ? 0.4 : 0.6) * (1 - levels * 0.12)
          : this.has(seat.team, '簡易機械') ? 0.7 : 1;
        if (rule.terrain && u) { this.finishWork(u); delete u.destination; delete u.attack; }
        this.createFacility(kind, seat, cell.id, this.tick + Math.ceil(this.seasonTicks * speed), rule.terrain ? u : undefined);
        this.log('build', `建設 · ${FACILITIES[kind]}`, seat.id, seat.team, undefined, cell.id);
        return;
      }
      case 'work':
        if (!city || !u || u.kind !== 'engineer' || !f || f.team !== seat.team || this.distance(u.cell, f.cell) > 1) return '工兵を施設の近くへ移動してください';
        if (f.remaining !== undefined) {
          this.finishWork(u); delete u.destination; delete u.attack;
          f.readyAt = this.tick + f.remaining; delete f.remaining; f.worker = u.id; u.work = f.id;
        } else if (this.ready(f) && f.hp < works[f.kind].hp) {
          if (!this.pay(seat, 2, '設備修理')) return '残高不足';
          f.hp = works[f.kind].hp;
        } else return '再開・修理する施設を選んでください';
        return;
      case 'remove':
        if (!city || !f || f.owner !== seat.id || f.kind === 'barracks' && this.barracksInUse(f.id)) return '撤去できません';
        this.removeFacility(f); return;
      case 'research': {
        const tech = TECHNOLOGY.get(command.name ?? '');
        if (!f || f.team !== seat.team || f.kind !== 'lab' || !this.ready(f) || !tech || tech.age > team.age
            || tech.requires.some(r => !team.research.includes(r)) || team.research.includes(tech.name)
            || this.jobs.some(j => j.team === seat.team && j.name === tech.name || j.facility === f.id)
            || this.jobs.filter(j => j.team === seat.team).length >= 2) return '研究条件または研究施設を確認してください';
        const cost = this.researchCost(seat.team, !!tech.advance);
        if (!this.pay(seat, cost, tech.name)) return '残高不足';
        this.jobs.push({ facility: f.id, team: seat.team, name: tech.name, until: this.tick + Math.ceil(this.seasonTicks * (tech.advance ? 0.5 : 0.25)) });
        return;
      }
      case 'cancelResearch': {
        const index = this.jobs.findIndex(j => j.facility === f?.id && f.owner === seat.id);
        if (index < 0) return '中止できる研究はありません';
        this.jobs.splice(index, 1); return;
      }
      case 'enlist': {
        const kind = command.name as UnitKind;
        if (!city || !Object.hasOwn(units, kind) || !f || f.owner !== seat.id || f.kind !== 'barracks'
            || !this.ready(f) || this.barracksInUse(f.id) || this.unitCount(seat.id) >= 5) return '空き兵舎または部隊上限を確認してください';
        const rule = units[kind];
        if (rule.needs && !this.has(seat.team, rule.needs)) return '研究が必要です';
        if (!this.pay(seat, rule.cost, UNITS[kind])) return '残高不足';
        this.enlistments.push({ barracks: f.id, owner: seat.id, kind, at: this.tick + Math.ceil(this.seasonTicks / 4) });
        return;
      }
      case 'attach':
        if (!city || !u || !f || f.owner !== seat.id || f.kind !== 'barracks' || !this.ready(f)
            || this.barracksInUse(f.id) || u.cell !== f.cell || u.destination !== undefined) return '部隊を自分の空き兵舎へ移動して停止してください';
        u.barracks = f.id; delete u.expiresAt; return;
      case 'switch': {
        if (!city || !u || !f || u.barracks !== f.id || f.owner !== seat.id || !this.ready(f)
            || u.cell !== f.cell || u.destination !== undefined) return '自分の兵舎で停止してください';
        const next = command.name;
        if ((next === 'archer' || next === 'gunner') && ['archer', 'gunner'].includes(u.kind) && this.has(seat.team, '火縄銃')) {
          u.kind = next; u.hp = Math.min(u.hp, units[next].hp); delete u.gear; return;
        }
        if (next === 'spear' && u.kind === 'infantry' && this.has(seat.team, '槍の研究')
            || next === 'crossbow' && u.kind === 'archer' && this.has(seat.team, '弩の研究')) { u.gear = next; return; }
        return '変更できない組み合わせです';
      }
      case 'move': case 'attack': case 'retreat':
        if (!u || !cell || (u.onboard && command.kind !== 'move')) return '部隊と目的地を選択してください';
        if (u.onboard) {
          const boat = this.facilities.find(f => f.id === u.onboard);
          if (!boat || !this.water(cell.id)) return '船はつながった川セルに移動できます';
          delete u.landing;
          u.destination = cell.id;
          return;
        }
        if (command.kind !== 'attack' && !this.canEnter(u, cell.id)) return 'この部隊は目的地に入れません';
        this.finishWork(u);
        u.destination = cell.id; u.retreat = command.kind === 'retreat';
        if (command.kind === 'attack') u.attack = cell.id; else delete u.attack;
        return;
      case 'stop':
        if (!u) return '自分の部隊を選んでください';
        this.finishWork(u); delete u.destination; delete u.attack; delete u.landing; u.retreat = false; return;
      case 'disband':
        if (!u) return '自分の部隊を選んでください';
        this.removeUnit(u); return;
      case 'formation':
        if (!u || !this.has(seat.team, u.kind === 'archer' ? '弓兵の陣形' : '歩兵の陣形') || !['infantry', 'pike', 'archer'].includes(u.kind)) return '陣形の研究が必要です';
        u.formation = !u.formation; return;
      case 'dismount':
        if (u?.kind !== 'dragoon' || this.water(u.cell)) return '陸上の竜騎兵を選んでください';
        u.dismounted = !u.dismounted; return;
      case 'board':
        if (!u || u.onboard || !f || f.kind !== 'boat' || f.team !== seat.team || f.boatUnit
            || !this.ready(f) || this.distance(u.cell, f.cell) !== 1 || this.heavy(u)) return '岸の部隊と空いている船を選んでください';
        this.finishWork(u); u.onboard = f.id; f.boatUnit = u.id; u.cell = f.cell;
        delete u.destination; delete u.attack; return;
      case 'land':
        if (!u?.onboard || !cell || this.water(cell.id) || this.distance(u.cell, cell.id) !== 1) return '隣接する岸を選んでください';
        delete u.destination;
        u.landing = cell.id;
        return;
      case 'recon':
        if (!city || !cell || !this.has(seat.team, '航空偵察') || (team.recon?.until ?? 0) > this.tick) return '航空偵察はまだ使えません';
        team.recon = { cell: cell.id, until: this.tick + this.seasonTicks / 4 }; return;
      default: return '未対応の命令';
    }
  }

  private path(from: number, goal: (cell: number) => boolean, enter: (cell: number) => boolean): number | undefined {
    const first = new Map<number, number>([[from, from]]);
    const queue = [from];
    for (let cursor = 0; cursor < queue.length; cursor++) {
      const current = queue[cursor];
      if (goal(current)) return first.get(current);
      for (const next of this.neighbors(current)) {
        if (first.has(next) || !enter(next)) continue;
        first.set(next, current === from ? next : first.get(current)!);
        queue.push(next);
      }
    }
  }

  private range(unit: Unit) {
    const team = unit.team;
    return units[unit.kind].range + Number(unit.kind === 'archer' && this.has(team, '射程の強化'))
      + Number(unit.gear === 'crossbow' && this.has(team, '狙撃技術の研究'))
      + Number(unit.kind === 'gunner' && this.has(team, 'スコープ'));
  }

  private delay(unit: Unit) {
    const terrain = this.cells[unit.cell].terrain;
    const bonus = (this.mounted(unit) && this.has(unit.team, '馬の研究') ? 1 : 0)
      + (this.mounted(unit) && this.has(unit.team, '鎧の軽量化') ? 1 : 0)
      + (this.heavy(unit) && this.has(unit.team, '内燃機関') ? 1 : 0);
    return Math.max(2, units[unit.kind].delay - bonus) * (terrain === 'plain' ? 1 : 2);
  }

  private moveUnits() {
    const occupied = new Map(this.units.filter(u => !u.onboard).map(u => [u.cell, u]));
    const intents = new Map<Unit, number>();
    for (const unit of this.units) {
      if (unit.destination === undefined || unit.next > this.tick || unit.onboard || unit.work) continue;
      const target = unit.destination;
      if (unit.cell === target || (unit.attack !== undefined && this.distance(unit.cell, target) <= this.range(unit))) {
        delete unit.destination;
        unit.retreat = false;
        continue;
      }
      const canEnter = (id: number) => this.canEnter(unit, id)
        && !this.cities.some(c => c.hp > 0 && c.team !== unit.team && c.cell === id)
        && (occupied.get(id)?.team ?? unit.team) === unit.team;
      const next = this.path(unit.cell,
        id => unit.attack === undefined ? id === target : this.distance(id, target) <= this.range(unit), canEnter);
      if (next !== undefined && next !== unit.cell) intents.set(unit, next);
    }
    const moved = new Set<Unit>();
    const wants = new Map<number, number>();
    for (const next of intents.values()) wants.set(next, (wants.get(next) ?? 0) + 1);
    const move = (unit: Unit, next: number) => {
      unit.cell = next; unit.next = this.tick + this.delay(unit); unit.staggered = false;
      this.blockedAt.delete(unit); moved.add(unit);
    };
    for (const [unit, next] of intents) {
      if (moved.has(unit)) continue;
      const other = occupied.get(next);
      if (!other) { occupied.delete(unit.cell); move(unit, next); occupied.set(next, unit); }
      else if (other.team === unit.team && !moved.has(other) && intents.get(other) === unit.cell
               && wants.get(next) === 1 && wants.get(unit.cell) === 1) {
        const old = unit.cell;
        move(unit, next); move(other, old); occupied.set(next, unit); occupied.set(old, other);
      }
    }
    for (const unit of this.units) {
      if (!unit.onboard || unit.next > this.tick) continue;
      const boat = this.facilities.find(f => f.id === unit.onboard);
      if (!boat) continue;
      const shore = unit.landing;
      if (shore !== undefined && !occupied.has(shore) && this.canEnter(unit, shore)
          && !this.cities.some(city => city.cell === shore && city.team !== unit.team && city.hp > 0)) {
        delete boat.boatUnit; delete unit.onboard; delete unit.landing;
        move(unit, shore); occupied.set(shore, unit);
      } else if (unit.destination !== undefined) {
        const next = this.path(unit.cell, cell => cell === unit.destination,
          cell => this.water(cell) && !occupied.has(cell) && !this.facilities.some(f => f.cell === cell));
        if (next === unit.cell) delete unit.destination;
        else if (next !== undefined) { boat.cell = next; move(unit, next); }
      }
    }
    for (const unit of this.units) {
      if (unit.onboard || unit.destination === undefined || moved.has(unit) || unit.next > this.tick) continue;
      const blocked = this.blockedAt.get(unit) ?? this.tick;
      this.blockedAt.set(unit, blocked);
      if (this.tick - blocked >= 30) {
        this.failedGoal.set(unit, unit.destination);
        delete unit.destination; delete unit.attack;
        unit.retreat = false;
        this.blockedAt.delete(unit);
      }
    }
    return moved;
  }

  private battle(moved: Set<Unit>) {
    const damage = new Map<Unit | Facility | City, { amount: number; attacker: TeamId }>();
    const hit = (target: Unit | Facility | City, amount: number, attacker: TeamId) =>
      damage.set(target, { amount: amount + (damage.get(target)?.amount ?? 0), attacker });
    const targetFor = (origin: number, team: TeamId, range: number, preferred?: number) => {
      const within = (id: number) => this.distance(id, origin) <= range;
      const sight = this.visible(team);
      const enemies = this.units.filter(e => e.team !== team && !e.onboard && sight.has(e.cell) && within(e.cell));
      const city = this.cities.find(c => c.team !== team && c.hp > 0 && sight.has(c.cell) && within(c.cell)
        && (!preferred || preferred === c.cell));
      if (enemies.length) return enemies.find(e => e.cell === preferred) ?? enemies[0];
      if (city && !this.units.some(u => u.team === city.team && !u.onboard && this.distance(u.cell, city.cell) <= 1)) return city;
      return this.facilities.find(f => f.team !== team && sight.has(f.cell) && within(f.cell)
        && (f.kind !== 'boat' || this.boatVisible(team, f))
        && (preferred === undefined || f.cell === preferred));
    };
    for (const unit of this.units) {
      if (moved.has(unit) || unit.destination !== undefined || unit.retreat || unit.onboard || unit.work || unit.fireAt > this.tick || !this.range(unit)) continue;
      const target = targetFor(unit.cell, unit.team, this.range(unit), unit.attack);
      if (!target) {
        if (unit.attack !== undefined && this.distance(unit.cell, unit.attack) > this.range(unit)) unit.destination = unit.attack;
        continue;
      }
      const opposing = 'kind' in target && 'next' in target ? target : undefined;
      const cover = opposing?.formation || this.facilities.some(f => f.team === target.team && f.kind === 'trench' && f.cell === target.cell && this.ready(f));
      const techBonus = (unit.kind === 'gunner' ? Number(this.has(unit.team, '銃剣')) + Number(this.has(unit.team, 'マスケット銃')) + Number(this.has(unit.team, 'ガス圧動作方式')) : 0)
        + (unit.kind === 'infantry' || unit.kind === 'pike' ? Number(this.has(unit.team, '歩兵装備 I')) : 0)
        + (['infantry', 'pike', 'gunner'].includes(unit.kind) ? Number(this.has(unit.team, '歩兵装備 II')) : 0)
        + (unit.kind === 'tank' ? Number(this.has(unit.team, '戦車 II')) * 2 : 0)
        + (this.mounted(unit) && this.has(unit.team, '戦術の研究') ? 1 : 0);
      const counter = opposing && this.mounted(opposing) && (unit.kind === 'pike' || unit.gear === 'spear') ? 3 : 0;
      const armor = opposing && this.mounted(opposing) && this.has(opposing.team, '馬鎧の強化') ? 1 : 0;
      hit(target, Math.max(1, units[unit.kind].damage + techBonus + counter + Number(unit.gear === 'crossbow') - Number(!!cover) - armor), unit.team);
      unit.fireAt = this.tick + (unit.gear === 'crossbow' ? 18 : unit.kind === 'gunner' && this.has(unit.team, 'ブローバック方式') ? 8 : 12);
    }
    if (this.tick % 20 === 0) {
      for (const f of this.facilities.filter(f => this.ready(f) && ['siege', 'cannon'].includes(f.kind))) {
        const target = targetFor(f.cell, f.team, f.kind === 'cannon' ? 4 : 3);
        if (target) hit(target, 'next' in target ? 2 : 7, f.team);
      }
    }
    for (const [target, outcome] of damage) target.hp -= outcome.amount;
    for (const [target, outcome] of damage) {
      if ('next' in target && this.units.includes(target)) {
        if (target.hp <= 0) this.removeUnit(target);
        else {
          this.finishWork(target);
          if (target.destination !== undefined && !target.staggered) {
            target.staggered = true;
            target.next = Math.max(target.next, this.tick) + 3;
          }
        }
      } else if ('seat' in target && target.hp <= 0) this.fall(target, outcome.attacker);
      else if ('readyAt' in target && target.hp <= 0 && this.facilities.includes(target)) this.removeFacility(target);
    }
  }

  private occupation() {
    const occupants = new Map(this.units.filter(u => !u.onboard && !this.water(u.cell)).map(u => [u.cell, u.team]));
    for (const cell of this.cells) {
      const team = occupants.get(cell.id);
      if (team === undefined || team === cell.team || this.cities.some(c => c.cell === cell.id && c.hp > 0)) {
        delete cell.claim; continue;
      }
      const ruined = (cell.ruinedUntil ?? 0) > this.tick;
      if (cell.claim?.team !== team) cell.claim = { team, since: this.tick,
        ticks: ruined && cell.home === team ? Math.ceil(this.seasonTicks / 2) : this.seasonTicks,
        pay: !ruined && cell.team !== null };
      if (this.tick - cell.claim.since >= cell.claim.ticks) this.claim(cell, team, cell.claim.pay);
    }
  }

  private affordableRecovery(team: TeamId) {
    if (this.facilities.some(f => f.team === team && f.kind === 'farm')
        || this.units.some(u => u.team === team) || this.enlistments.some(e => this.facilities.find(f => f.id === e.barracks)?.team === team)) return true;
    const t = this.teams[team];
    return this.cells.some(cell => cell.team === team && this.cities.some(c => c.seat === cell.plotFor && c.team === team && c.hp > 0))
      && (t.funds >= works.farm.cost || !t.debtUsed || !t.rescueUsed);
  }

  judge(seats: Seat[], settled = false) {
    if (this.result || this.paused) return;
    const defeated = ([0, 1] as const).filter(team => {
      const humans = seats.filter(s => !s.ai && s.team === team && s.connection !== 'left');
      return !this.cities.some(c => c.team === team && c.hp > 0)
        || (humans.length > 0 && humans.filter(s => this.votes.has(s.id)).length > humans.length / 2);
    });
    if (defeated.length === 2) this.result = { winner: null, reason: 'simultaneous' };
    else if (defeated.length === 1) this.result = { winner: other(defeated[0]), reason: 'defeat' };
    else if (settled && !this.affordableRecovery(0) && !this.affordableRecovery(1)) this.result = { winner: null, reason: 'stalemate' };
    if (this.result) this.log('result', '試合終了', undefined, this.result.winner ?? undefined);
  }

  readonly step = (seats: Seat[]) => {
    if (this.paused || this.result) return;
    const season = this.season;
    this.tick++;
    for (const job of this.jobs.filter(job => job.until <= this.tick)) {
      const tech = TECHNOLOGY.get(job.name)!;
      this.teams[job.team].research.push(job.name);
      if (tech.advance) this.teams[job.team].age = tech.advance;
      this.jobs.splice(this.jobs.indexOf(job), 1);
      this.log(tech.advance ? 'age' : 'research', `研究完了 · ${job.name}`, undefined, job.team);
    }
    for (const facility of this.facilities) {
      if (facility.readyAt !== this.tick || facility.remaining !== undefined) continue;
      const worker = this.units.find(u => u.id === facility.worker);
      if (worker) delete worker.work;
      this.log('built', `完成 · ${FACILITIES[facility.kind]}`, facility.owner, facility.team, undefined, facility.cell);
    }
    for (const order of this.enlistments.filter(o => o.at <= this.tick)) {
      const barracks = this.facilities.find(f => f.id === order.barracks);
      const seat = seats.find(s => s.id === order.owner);
      if (!barracks || !seat || this.units.some(u => u.cell === barracks.cell && !u.onboard)) continue;
      this.createUnit(order.kind, seat, barracks.cell, barracks.id);
      this.enlistments.splice(this.enlistments.indexOf(order), 1);
      this.log('enlist', `編成 · ${UNITS[order.kind]}`, seat.id, seat.team, undefined, barracks.cell);
    }
    for (const u of this.units.filter(u => (u.expiresAt ?? Infinity) <= this.tick)) this.removeUnit(u);
    this.battle(this.moveUnits());
    this.occupation();
    for (const team of [0, 1] as const) {
      const t = this.teams[team];
      const farms = this.facilities.filter(f => f.team === team && f.kind === 'farm' && this.ready(f)).length;
      const coeff = SEASONS[season % 4];
      const levels = ['I', 'II', 'III'].filter(n => this.has(team, `農業生産 ${n}`)).length;
      const economy = ['I', 'II', 'III'].filter(n => this.has(team, `経済 ${n}`)).length;
      t.income += farms * (coeff ? coeff + levels : 0);
      t.upkeep += this.units.filter(u => u.team === team).reduce((total, u) => total + (this.mounted(u) || this.heavy(u) ? 2 : 1), 0)
        + this.facilities.filter(f => f.team === team && ['cannon', 'siege'].includes(f.kind) && this.ready(f)).length;
      if (this.season !== season) {
        const income = Math.floor(t.income / this.seasonTicks);
        const upkeep = Math.ceil(t.upkeep * Math.max(0.25, 1 - economy * 0.2) / this.seasonTicks);
        t.funds += income - upkeep;
        if (t.funds >= 0) t.debtUsed = false;
        this.log('settle', `季節精算 · 収入 ${income} / 維持費 ${upkeep}`, undefined, team, income - upkeep);
        t.income = t.upkeep = 0;
      }
    }
    this.judge(seats, this.season !== season);
    if (this.season !== season) this.votes.clear();
  };

  private visible(team: TeamId) {
    const visible = new Set(this.cells.filter(c => c.team === team).map(c => c.id));
    const eyes = this.units.filter(u => u.team === team && !u.onboard);
    for (const cell of this.cells) {
      if (eyes.some(u => this.distance(u.cell, cell.id) <= (u.kind === 'scout' ? 5 : 3))) visible.add(cell.id);
      const recon = this.teams[team].recon;
      if (recon && recon.until > this.tick && this.distance(recon.cell, cell.id) <= 4) visible.add(cell.id);
    }
    return visible;
  }

  private boatVisible(team: TeamId, boat: Facility) {
    return this.units.some(u => u.team === team && !u.onboard && !this.water(u.cell) && this.distance(u.cell, boat.cell) === 1);
  }

  view(team: TeamId | null, spectator = false): GameView {
    const sight = team === null ? new Set<number>() : this.visible(team);
    const cells = this.cells.map(c => (spectator || sight.has(c.id) ? c : { id: c.id, terrain: c.terrain, team: null, home: null, front: c.front }));
    const facilities = this.facilities.filter(f => spectator || f.team === team || (sight.has(f.cell)
      && (f.kind !== 'boat' || team !== null && this.boatVisible(team, f))));
    const visibleUnits = this.units.filter(u => spectator || u.team === team || !u.onboard && sight.has(u.cell));
    if (team !== null) {
      for (const u of visibleUnits) if (u.team !== team) this.lastSeen[team].set(u.cell, this.season + 1);
    }
    const events = this.events.filter(e => this.result || e.team === team);
    return { id: this.id, epoch: this.epoch, tick: this.tick, season: this.season, seasonTicks: this.seasonTicks,
      paused: this.paused, width: WIDTH, height: HEIGHT, cells,
      cities: this.cities.filter(c => spectator || c.team === team || sight.has(c.cell)),
      facilities: facilities.map(f => f.team === team ? f : { id: f.id, owner: f.owner, team: f.team, kind: f.kind,
        cell: f.cell, hp: f.hp, readyAt: this.ready(f) ? 0 : Number.MAX_SAFE_INTEGER }),
      units: visibleUnits.map(u => u.team === team ? u : { id: u.id, owner: u.owner, team: u.team, kind: u.kind,
        cell: u.cell, hp: u.hp, next: 0, fireAt: 0 }),
      teams: this.teams.map((t, index) => index === team ? t : null),
      jobs: this.jobs.filter(j => j.team === team),
      votes: this.cities.filter(city => city.team === team && this.votes.has(city.seat)).map(city => city.seat), result: this.result,
      seen: team === null ? [] : [...this.lastSeen[team]].filter(([cell, expiry]) => expiry > this.season && !sight.has(cell)).map(([cell]) => cell),
      events: events.slice(-35).map((event, index) => ({ ...event, index: Math.max(0, events.length - 35) + index })) };
  }

  rejectedSpending(seat: Seat, order: Order, error: string) {
    if (!['build', 'enlist', 'research', 'switch', 'work'].includes(order.kind)) return;
    const name = order.name ?? '';
    const label = Object.hasOwn(works, name) ? FACILITIES[name as FacilityKind]
      : Object.hasOwn(UNITS, name) ? UNITS[name as UnitKind] : TECHNOLOGIES.some(tech => tech.name === name) ? name : '発注';
    this.log('rejected', `${seat.name} · ${order.kind === 'work' ? '施工・修理' : label} · ${error}`, seat.id, seat.team);
  }

  ai(seat: Seat): Order | undefined {
    const view = this.view(seat.team);
    const city = view.cities.find(c => c.seat === seat.id && c.hp > 0);
    const own = view.units.filter(u => u.owner === seat.id);
    const enemy = view.units.find(u => u.team !== seat.team && city && this.distance(u.cell, city.cell) < 5);
    const idle = own.find(u => u.destination === undefined && !u.work && !u.onboard);
    if (enemy && idle) return { kind: 'attack', unit: idle.id, cell: enemy.cell };
    if (city) {
      const field = view.cells.find(c => c.plotFor === seat.id && c.team === seat.team && !view.facilities.some(f => f.cell === c.id));
      const lab = view.facilities.find(f => f.kind === 'lab' && f.team === seat.team && this.ready(f) && !this.jobs.some(j => j.facility === f.id));
      const barracks = view.facilities.find(f => f.kind === 'barracks' && f.owner === seat.id);
      if (field && !view.facilities.some(f => f.owner === seat.id && f.kind === 'farm')) return { kind: 'build', cell: field.id, name: 'farm' };
      if (lab && !this.has(seat.team, '兵舎') && !this.jobs.some(j => j.team === seat.team && j.name === '兵舎')
          && this.teams[seat.team].funds >= this.researchCost(seat.team, false)) return { kind: 'research', name: '兵舎', facility: lab.id };
      if (!barracks && field && this.has(seat.team, '兵舎') && this.teams[seat.team].funds >= 8) return { kind: 'build', name: 'barracks', cell: field.id };
      if (barracks && this.ready(barracks) && !this.barracksInUse(barracks.id) && this.teams[seat.team].funds >= 4) return { kind: 'enlist', name: 'infantry', facility: barracks.id };
      if (lab && this.teams[seat.team].funds >= 12) {
        const tech = TECHNOLOGIES.find(t => t.age <= this.teams[seat.team].age && !this.has(seat.team, t.name)
          && t.requires.every(n => this.has(seat.team, n)) && !this.jobs.some(j => j.team === seat.team && j.name === t.name)
          && this.teams[seat.team].funds >= this.researchCost(seat.team, !!t.advance));
        if (tech) return { kind: 'research', name: tech.name, facility: lab.id };
      }
    }
    if (!idle) return;
    const target = view.cities.find(c => c.team !== seat.team && c.hp > 0);
    const lastFailed = this.failedGoal.get(idle);
    if (target && target.cell !== lastFailed) return { kind: 'attack', unit: idle.id, cell: target.cell };
    const homeSide = seat.team === 0 ? 1 : -1;
    const x = 9 + 4 * homeSide;
    const currentX = idle.cell % WIDTH;
    const targetX = homeSide * (currentX - 9) >= 4 ? 9 + 7 * homeSide : x;
    const goals = [2, 7, 12].sort((a, b) => Math.abs(a - Math.floor(idle.cell / WIDTH)) - Math.abs(b - Math.floor(idle.cell / WIDTH)))
      .map(row => row * WIDTH + targetX);
    const goal = goals.find(cell => cell !== lastFailed && cell !== idle.cell) ?? goals[0];
    if (idle.cell !== goal) return { kind: 'move', unit: idle.id, cell: goal };
  }
}
