// Destructible buildings (battle mode only): shells wear a building down until the whole of it collapses
// into rubble tanks can drive and shoot over. Nothing here is saved: races, the editor and time bring
// every building back.
import { buildingHeight, setBuildingDamage } from './world.js';
import { pointInPolygon } from './map.js';

const HP_PER = 600;          // m3 of building per hit point
const HP_MIN = 2, HP_MAX = 30;
export const COLLAPSE_TIME = 1.2;   // seconds a building takes to sink to the ground
export const GROW = 0.35;    // metres a footprint is grown when opened, so no raster sliver of wall remains
export const REBUILD_TIME = 120;    // seconds after collapse before a ruin rises again
const HIT_MARGIN = 1.0;      // metres outside a footprint an impact still counts for that building
const CELL = 32;             // metres, lookup grid

function ringArea(ring) {
  let a = 0;
  for (let k = 0; k < ring.length - 1; k++) a += ring[k][0] * ring[k + 1][1] - ring[k + 1][0] * ring[k][1];
  return a / 2;
}

function segDist(x, y, [x0, y0], [x1, y1]) {
  const dx = x1 - x0, dy = y1 - y0, l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, ((x - x0) * dx + (y - y0) * dy) / l2)) : 0;
  return Math.hypot(x - x0 - t * dx, y - y0 - t * dy);
}

export class Destruction {
  constructor(game) {
    this.game = game;
    const B = game.map.buildings;
    this.bounds = B.map(b => {
      const xs = b.o.flatMap(r => r.map(p => p[0])), ys = b.o.flatMap(r => r.map(p => p[1]));
      return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
    });
    this.grid = new Map();
    this.bounds.forEach(([x0, y0, x1, y1], i) => {
      for (let cx = Math.floor((x0 - HIT_MARGIN) / CELL); cx <= Math.floor((x1 + HIT_MARGIN) / CELL); cx++) {
        for (let cy = Math.floor((y0 - HIT_MARGIN) / CELL); cy <= Math.floor((y1 + HIT_MARGIN) / CELL); cy++) {
          const key = cx * 65536 + cy;
          if (!this.grid.has(key)) this.grid.set(key, []);
          this.grid.get(key).push(i);
        }
      }
    });
    this.state = B.map((b, i) => {
      const area = b.o.reduce((s, r) => s + Math.abs(ringArea(r)), 0);
      const h = buildingHeight(b, i, game.corrections.heights);
      const max = b.k === 'castle' ? Infinity
        : Math.max(HP_MIN, Math.min(HP_MAX, Math.ceil(area * h / HP_PER)));
      return { hp: max, max, phase: 'standing', t: 0 };
    });
  }

  // distance from a point to building i's outer rings, 0 inside
  distance(i, x, y) {
    const b = this.game.map.buildings[i];
    let d = Infinity;
    for (const r of b.o) {
      if (pointInPolygon(x, y, r)) return 0;
      for (let k = 0; k < r.length - 1; k++) d = Math.min(d, segDist(x, y, r[k], r[k + 1]));
    }
    return d;
  }

  // the building an impact at (x, y) belongs to, or -1: the nearest within margin, ties to the lower index,
  // so the shared wall of two houses belongs to exactly one of them
  buildingAt(x, y, margin = HIT_MARGIN) {
    const list = this.grid.get(Math.floor(x / CELL) * 65536 + Math.floor(y / CELL));
    let best = -1, bestD = Infinity;
    for (const i of list || []) {
      const [x0, y0, x1, y1] = this.bounds[i];
      if (x < x0 - margin || x > x1 + margin || y < y0 - margin || y > y1 + margin) continue;
      const d = this.distance(i, x, y);
      if (d <= margin && (d < bestD || (d === bestD && i < best))) { best = i; bestD = d; }
    }
    return best;
  }

  // a shell met a wall at (x, y)
  hit(x, y) {
    const g = this.game;
    if (g.mode !== 'battle') return;
    const i = this.buildingAt(x, y);
    if (i < 0) return;
    const s = this.state[i];
    if (s.max === Infinity || s.phase !== 'standing') return;
    s.hp -= 1;
    setBuildingDamage(g.world.city, i, 1 - Math.max(0, s.hp) / s.max);
    g.burst(x, y, 10, [170, 160, 145], 8, 0.5, 1.4);
    if (s.hp <= 0 && this.collapse) this.collapse(i);
  }
}
