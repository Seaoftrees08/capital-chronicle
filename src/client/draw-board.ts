import type { GameView } from '../shared/model.js';

const glyphs: Record<string, string> = {
  infantry: '歩', archer: '弓', cavalry: '騎', engineer: '工', pike: '槍', gunner: '銃',
  dragoon: '竜', mountedGun: '銃騎', scout: '偵', machine: '機', tank: '戦', gatling: '連',
  farm: '畑', lab: '研', barracks: '舎', bridge: '橋', pontoon: '浮', boat: '舟', fort: '砦',
  barrier: '柵', trench: '壕', siege: '弩', cannon: '砲', tunnel: '隧', antiTank: '障',
};

export function drawBoard(canvas: HTMLCanvasElement, game: GameView, size: number,
  selected: number | undefined, unitId: number | undefined, cursor: number | undefined) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const style = getComputedStyle(canvas);
  const color = (name: string) => style.getPropertyValue(`--map-${name}`).trim();
  const terrains = { plain: color('plain'), mountain: color('mountain'), shallow: color('shallow'), deep: color('deep') };
  const factions = [color('blue'), color('red')];
  const grid = color('grid'), accent = color('selected'), text = color('label');
  const xOf = (id: number) => id % game.width * size;
  const yOf = (id: number) => Math.floor(id / game.width) * size;
  const center = (id: number) => [xOf(id) + size / 2, yOf(id) + size / 2] as const;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  for (const tile of game.cells) {
    const x = xOf(tile.id), y = yOf(tile.id);
    ctx.fillStyle = terrains[tile.terrain];
    ctx.fillRect(x, y, size, size);
    if (tile.team !== null) {
      const teamColor = factions[tile.team];
      ctx.fillStyle = `${teamColor}40`;
      ctx.fillRect(x, y, size, size);
      ctx.fillStyle = teamColor;
      ctx.fillRect(x + (tile.team === 0 ? 2 : size - 6), y + 2, 4, 6);
    }
    if ((tile.ruinedUntil ?? 0) > game.tick) {
      ctx.fillStyle = `${grid}42`;
      ctx.fillRect(x, y, size, size);
    }
    ctx.strokeStyle = `${grid}66`;
    ctx.lineWidth = 1;
    ctx.strokeRect(x + .5, y + .5, size - 1, size - 1);
    if (tile.claim) {
      ctx.fillStyle = factions[tile.claim.team];
      ctx.fillRect(x + 2, y + size - 5, Math.min(1, (game.tick - tile.claim.since) / tile.claim.ticks) * (size - 4), 3);
    }
  }
  for (const city of game.cities.filter(city => city.hp > 0)) {
    const [x, y] = center(city.cell);
    ctx.fillStyle = factions[city.team];
    ctx.fillRect(x - 14, y - 14, 28, 28);
    ctx.fillStyle = text;
    ctx.font = 'bold 13px sans-serif';
    ctx.fillText('都', x, y - 8);
    ctx.fillRect(x - 12, y + 11, 24 * city.hp / 25, 2);
  }
  const ink = color('ink'), badge = color('facility');
  for (const facility of game.facilities) {
    const [x, y] = center(facility.cell);
    const pending = facility.readyAt > game.tick || facility.remaining !== undefined;
    ctx.beginPath();
    ctx.roundRect(x - 10, y - 16, 20, 14, 4);
    ctx.fillStyle = badge;
    ctx.fill();
    if (pending) {
      ctx.strokeStyle = ink;
      ctx.lineWidth = 1;
      ctx.setLineDash([2, 2]);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.fillStyle = ink;
    ctx.font = 'bold 12px sans-serif';
    ctx.fillText(glyphs[facility.kind], x, y - 9);
  }
  for (const unit of game.units.filter(unit => !unit.onboard)) {
    const [x, y] = center(unit.cell);
    ctx.beginPath();
    if (unit.team === 0) ctx.arc(x, y + 6, 9, 0, 2 * Math.PI);
    else {
      ctx.moveTo(x, y - 4);
      ctx.lineTo(x + 10, y + 6);
      ctx.lineTo(x, y + 16);
      ctx.lineTo(x - 10, y + 6);
      ctx.closePath();
    }
    ctx.fillStyle = factions[unit.team];
    ctx.fill();
    if (unit.id === unitId) { ctx.lineWidth = 2; ctx.strokeStyle = text; ctx.stroke(); }
    ctx.fillStyle = text;
    ctx.font = 'bold 11px sans-serif';
    ctx.fillText(glyphs[unit.kind], x, y + 6);
  }
  if (selected !== undefined) {
    ctx.lineWidth = 3;
    ctx.strokeStyle = accent;
    ctx.strokeRect(xOf(selected) + 2, yOf(selected) + 2, size - 4, size - 4);
  }
  if (cursor !== undefined) {
    ctx.setLineDash([4, 3]);
    ctx.lineWidth = 2;
    ctx.strokeStyle = color('cursor');
    ctx.strokeRect(xOf(cursor) + 6, yOf(cursor) + 6, size - 12, size - 12);
    ctx.lineDashOffset = 4;
    ctx.strokeStyle = grid;
    ctx.strokeRect(xOf(cursor) + 6, yOf(cursor) + 6, size - 12, size - 12);
    ctx.setLineDash([]);
    ctx.lineDashOffset = 0;
  }
}
