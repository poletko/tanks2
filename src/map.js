// Map data and collision. World units are metres: x east, y north, (0, 0) at the south-west corner.
// Collision uses signed distance fields (positive = free, negative = inside an obstacle) precomputed by
// tools/build_collision.py into data/collision.png, so circles slide smoothly along walls at any angle.

import { fetchRetry, loadImage } from './load.js';

export const GRID_RES = 0.5;   // metres per collision cell

export async function loadMap(base) {
  const [data, img, real] = await Promise.all([
    fetchRetry(base + 'map.json').then(r => r.json()),
    loadImage(base + 'collision.png'),
    fetchRetry(base + 'facades.json').then(r => (r.ok ? r.json() : {}), () => ({})),
  ]);
  // what is known of how a house really looks (facades.js)
  for (const b of data.buildings) if (real.houses?.[b.id]) b.real = real.houses[b.id];
  const n = img.width;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = n;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0);
  const px = ctx.getImageData(0, 0, n, n).data;
  const tank = new Float32Array(n * n), shot = new Float32Array(n * n), water = new Float32Array(n * n);
  for (let r = 0; r < n; r++) {   // image row 0 is north; field row 0 is south
    const src = (n - 1 - r) * n * 4, dst = r * n;
    for (let c = 0; c < n; c++) {
      tank[dst + c] = (px[src + c * 4] - 128) / 10;
      shot[dst + c] = (px[src + c * 4 + 1] - 128) / 10;
      water[dst + c] = (px[src + c * 4 + 2] - 128) / 10;
    }
  }
  return {
    x0: 0, y0: 0,   // its south-west corner
    size: data.size,
    tiles: data.tiles,
    attribution: data.attribution,
    buildings: data.buildings,
    collisionImage: img,   // also drawn as the drivable-area overlay
    tank: new Field(tank, n),
    shot: new Field(shot, n),
    water: new Field(water, n),   // positive on land; a tank whose centre goes below 0 falls in
  };
}

// cells a circle of radius r can drive to from (x, y) without touching walls or water (closed courtyards and
// the far bank of the river from a bridge-less start are left out)
export function reachable(field, water, x, y, r) {
  const n = field.n, out = new Uint8Array(n * n), sdf = field.sdf, wet = water.sdf;
  r *= field.scale;
  const start = Math.floor((y - field.origin) / GRID_RES) * n + Math.floor((x - field.origin) / GRID_RES);
  const stack = [start];
  out[start] = 1;
  while (stack.length) {
    const i = stack.pop(), c = i % n;
    for (const j of [c > 0 ? i - 1 : -1, c < n - 1 ? i + 1 : -1, i - n, i + n]) {
      if (j >= 0 && j < n * n && !out[j] && sdf[j] > r && wet[j] > r) {
        out[j] = 1;
        stack.push(j);
      }
    }
  }
  return out;
}

export class Field {
  // origin: the map's west and south edge; scale: what a metre is in sdf (10 when kept in bytes, city.js)
  constructor(sdf, n, origin = 0, scale = 1) {
    Object.assign(this, { sdf, n, origin, scale });
  }

  // signed distance in metres at a world point; outside the map counts as wall
  at(x, y) {
    const n = this.n;
    x -= this.origin;
    y -= this.origin;
    const gx = x / GRID_RES - 0.5, gy = y / GRID_RES - 0.5;
    if (gx < 0 || gy < 0 || gx > n - 1 || gy > n - 1) {
      const out = Math.max(-x, -y, x - n * GRID_RES, y - n * GRID_RES);
      return -Math.max(out, 0.01);
    }
    const c = Math.min(Math.floor(gx), n - 2), r = Math.min(Math.floor(gy), n - 2);
    const fx = gx - c, fy = gy - r, i = r * n + c, s = this.sdf;
    const a = s[i] + (s[i + 1] - s[i]) * fx;
    const b = s[i + n] + (s[i + n + 1] - s[i + n]) * fx;
    return (a + (b - a) * fy) / this.scale;
  }

  // unit vector pointing away from the nearest wall
  normal(x, y) {
    const e = GRID_RES;
    const nx = this.at(x + e, y) - this.at(x - e, y);
    const ny = this.at(x, y + e) - this.at(x, y - e);
    const m = Math.hypot(nx, ny) || 1;
    return [nx / m, ny / m];
  }

  // push a circle out of walls; returns the corrected position
  collideCircle(x, y, r) {
    for (let i = 0; i < 4; i++) {
      const d = this.at(x, y);
      if (d >= r) break;
      const [nx, ny] = this.normal(x, y);
      x += nx * (r - d);
      y += ny * (r - d);
    }
    return [x, y];
  }
}

// ------------------------------------------------------------------ corrections from the editor

const REACH = 26;   // cells: distances are stored up to ~13 m, so an edit changes the field this far around it

export function pointInPolygon(x, y, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export function polygonBounds(pts) {
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

// steps: how many cells down each column to the nearest one where mask == target (0 there), at most cap
function columnDistance(mask, W, H, target, cap) {
  const g = new Uint8Array(W * H);
  for (let c = 0; c < W; c++) {
    let d = cap;
    for (let i = c; i < W * H; i += W) g[i] = d = mask[i] === target ? 0 : Math.min(cap, d + 1);
    d = cap;
    for (let i = (H - 1) * W + c; i >= 0; i -= W) {
      d = mask[i] === target ? 0 : Math.min(cap, d + 1);
      if (d < g[i]) g[i] = d;
    }
  }
  return g;
}

const ROWS = 6;   // rows of cells worked out between two pauses of solveAreas

// The field around bounds [x0, y0, x1, y1] (metres) from the original data plus every area in order:
// {kind: 'block' | 'open', pts: [[x, y], ...]}. A generator that pauses every few rows, so that a big change can be spread
// over several frames (destruction.js); returns { range: the cells [c0, r0, c1, r1], values } for commitAreas.
export function* solveAreas(field, areas, bounds) {
  const n = field.n, M = REACH, O = field.origin;
  if (!field.base) field.base = field.sdf.slice();
  const cell = v => Math.floor((v - O) / GRID_RES);
  const clampc = v => Math.max(0, Math.min(n - 1, v));
  const o = [clampc(cell(bounds[0]) - M), clampc(cell(bounds[1]) - M), clampc(cell(bounds[2]) + M), clampc(cell(bounds[3]) + M)];
  const w = [clampc(o[0] - M), clampc(o[1] - M), clampc(o[2] + M), clampc(o[3] + M)];
  const W = w[2] - w[0] + 1, H = w[3] - w[1] + 1;
  const mask = new Uint8Array(W * H);
  for (let r = 0; r < H; r++) {
    for (let c = 0; c < W; c++) mask[r * W + c] = field.base[(w[1] + r) * n + w[0] + c] < 0 ? 1 : 0;
  }
  yield;
  for (const a of areas) {
    const b = polygonBounds(a.pts);
    const c0 = Math.max(w[0], cell(b[0])), c1 = Math.min(w[2], cell(b[2]));
    const r0 = Math.max(w[1], cell(b[1])), r1 = Math.min(w[3], cell(b[3]));
    const v = a.kind === 'block' ? 1 : 0;
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        if (pointInPolygon((c + 0.5) * GRID_RES + O, (r + 0.5) * GRID_RES + O, a.pts)) mask[(r - w[1]) * W + c - w[0]] = v;
      }
      if ((r - r0) % ROWS === ROWS - 1) yield;
    }
  }
  const cap = M + 1, toWall = columnDistance(mask, W, H, 1, cap);
  yield;
  const toFree = columnDistance(mask, W, H, 0, cap);
  yield;
  const wide = o[2] - o[0] + 1, values = new field.sdf.constructor(wide * (o[3] - o[1] + 1));
  let k = 0;
  for (let r = o[1]; r <= o[3]; r++) {
    for (let c = o[0]; c <= o[2]; c++) {
      const at = c - w[0], i = (r - w[1]) * W + at, blocked = mask[i], g = blocked ? toFree : toWall;
      // sideways from here, until going further can't find anything nearer
      let best = Math.min(cap * cap, g[i] * g[i]);
      for (let dx = 1; dx <= M && dx * dx < best; dx++) {
        if (at >= dx) best = Math.min(best, g[i - dx] * g[i - dx] + dx * dx);
        if (at + dx < W) best = Math.min(best, g[i + dx] * g[i + dx] + dx * dx);
      }
      const d = (Math.sqrt(best) - 0.5) * GRID_RES, v = Math.max(-12.8, Math.min(12.7, blocked ? -d : d));
      values[k++] = field.scale === 1 ? v : Math.round(v * field.scale);
    }
    if ((r - o[1]) % ROWS === ROWS - 1) yield;
  }
  return { range: o, values };
}

// what solveAreas worked out, into the field; returns the changed cell range [c0, r0, c1, r1]
export function commitAreas(field, { range, values }) {
  const [c0, r0, c1, r1] = range, wide = c1 - c0 + 1;
  for (let r = r0; r <= r1; r++) field.sdf.set(values.subarray((r - r0) * wide, (r - r0 + 1) * wide), r * field.n + c0);
  return range;
}

// both at once
export function applyAreas(field, areas, bounds) {
  return commitAreas(field, finish(solveAreas(field, areas, bounds)));
}

// a generator run to its end
export function finish(job) {
  let step = job.next();
  while (!step.done) step = job.next();
  return step.value;
}
