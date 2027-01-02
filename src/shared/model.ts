export type TeamId = 0 | 1;
export type Terrain = 'plain' | 'mountain' | 'shallow' | 'deep';
export type Connection = 'connected' | 'grace' | 'left';
export type RoomPhase = 'lobby' | 'countdown' | 'in_match' | 'results' | 'closed';

export interface Settings { seasonSeconds: number; spectators: boolean; cooperative?: boolean }
export interface Seat {
  id: string; name: string; team: TeamId; ai: boolean; ready: boolean;
  connection: Connection; deadline?: number;
}
export interface Cell {
  id: number; terrain: Terrain; team: TeamId | null; home: TeamId | null;
  front: boolean; plotFor?: string; ruinedUntil?: number;
  claim?: { team: TeamId; since: number; ticks: number; pay: boolean };
}
export interface City { seat: string; team: TeamId; cell: number; hp: number }

export const UNITS = {
  infantry: '歩兵', archer: '弓兵', cavalry: '騎兵', engineer: '工兵',
  pike: 'パイク兵', gunner: '銃兵', dragoon: '竜騎兵', mountedGun: '銃騎兵',
  scout: '高機動偵察', machine: '機械化騎兵', tank: '戦車', gatling: 'ガトリング兵',
} as const;
export type UnitKind = keyof typeof UNITS;
export const FACILITIES = {
  farm: '農地', lab: '研究施設', barracks: '兵舎',
  bridge: '橋', pontoon: '浮体橋梁', boat: '船', fort: '砦', barrier: '防衛設備',
  trench: '塹壕', siege: '攻城兵器', cannon: '大砲', tunnel: '短距離トンネル', antiTank: '対戦車防衛設備',
} as const;
export type FacilityKind = keyof typeof FACILITIES;
export interface Facility {
  id: number; owner: string; team: TeamId; kind: FacilityKind; cell: number; hp: number;
  readyAt: number; remaining?: number; worker?: number; boatUnit?: number;
}
export interface Unit {
  id: number; owner: string; team: TeamId; kind: UnitKind; cell: number; hp: number;
  next: number; fireAt: number; barracks?: number; expiresAt?: number; reserve?: boolean;
  destination?: number; attack?: number; retreat?: boolean; formation?: boolean;
  dismounted?: boolean; gear?: 'spear' | 'crossbow'; onboard?: number; landing?: number; work?: number; staggered?: boolean;
}
export interface Team {
  funds: number; debtUsed: boolean; rescueUsed: boolean; age: number; research: string[];
  income: number; upkeep: number; recon?: { cell: number; until: number };
}
export interface GameEvent {
  index: number; tick: number; season: number; kind: string; team?: TeamId; seat?: string;
  label: string; amount?: number; cell?: number;
}
export interface GameResult { winner: TeamId | null; reason: 'defeat' | 'simultaneous' | 'stalemate' | 'aborted' }
export interface RoomView {
  id: string; phase: RoomPhase; settings: Settings; host: string | null; countDownMs: number;
  seats: Seat[]; self: string | null; spectator: boolean; closedReason?: string;
  match?: GameView; lastResult?: { id: string; result: GameResult; expiresAt?: number };
  notice?: { id: string; text: string };
}
export interface GameView {
  id: string; epoch: number; tick: number; season: number; seasonTicks: number; paused: boolean;
  width: number; height: number; cells: Cell[]; cities: City[]; facilities: Facility[]; units: Unit[];
  teams: (Team | null)[]; jobs: { facility: number; team: TeamId; name: string; until: number }[];
  events: GameEvent[]; result?: GameResult; votes: string[]; seen: number[];
}
export function other(team: TeamId): TeamId { return team === 0 ? 1 : 0; }
