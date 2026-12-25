// Destructible buildings, in every mode: shells wear a building down until the whole of it collapses
// into rubble tanks can drive and shoot over. Nothing here is saved: a mode switch, the editor and time bring
// every building back.
import * as THREE from '../vendor/three.module.js';
import { buildingHeight, setBuildingDamage, setBuildingHeight, Z } from './world.js';
import { pointInPolygon, GRID_RES } from './map.js';
import { sound } from './audio.js';

const HP_PER = 600;          // m3 of building per hit point
const HP_MIN = 2, HP_MAX = 30;
export const COLLAPSE_TIME = 1.2;   // seconds a building takes to sink to the ground
export const GROW = 0.35;    // metres a footprint is grown when opened, so no raster sliver of wall remains
export const REBUILD_TIME = 120;    // seconds after collapse before a ruin rises again
const HIT_MARGIN = 1.0;      // metres outside a footprint an impact still counts for that building
const CELL = 32;             // metres, lookup grid
const REACH_SLACK = 1.0;     // metres, see offReach
const TANK_R = 1.05;         // game.js TANK_R: a ruin waits to rise until no tank is this close to it (plus GROW)
export const SHAKE = 1.5;           // metres of camera shake as a building comes down
export const SHAKE_TIME = 0.6;      // seconds it takes to fade
const RUBBLE_TILE = 6;       // metres the rubble texture repeats over

// broken grey-brown blocks, tiling
function rubbleTexture() {
  const n = 256, c = document.createElement('canvas');
  c.width = c.height = n;
  const g = c.getContext('2d');
  g.fillStyle = '#6d655a';
  g.fillRect(0, 0, n, n);
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let k = 0; k < 420; k++) {
    const x = rnd() * n, y = rnd() * n, r = 4 + rnd() * 14, v = 70 + rnd() * 90, warm = rnd() * 18;
    g.fillStyle = `rgb(${v + warm},${v + warm * 0.6},${v})`;
    g.beginPath();
    const sides = 4 + Math.floor(rnd() * 3), a0 = rnd() * 6.28;
    for (let j = 0; j < sides; j++) {
      const a = a0 + j / sides * 6.28, rr = r * (0.6 + rnd() * 0.5);
      g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
    }
    g.closePath();
    g.fill();
    g.strokeStyle = 'rgba(20,16,12,0.5)';
    g.lineWidth = 1.5;
    g.stroke();
  }
  // copy the middle over the edges' seams: draw the canvas shifted by half onto itself
  const tile = document.createElement('canvas');
  tile.width = tile.height = n;
  const t = tile.getContext('2d');
  for (const [ox, oy] of [[0, 0], [n / 2, 0], [-n / 2, 0], [0, n / 2], [0, -n / 2]]) {
    t.globalAlpha = ox || oy ? 0.5 : 1;
    t.drawImage(c, ox, oy);
    if (ox) t.drawImage(c, ox - Math.sign(ox) * n, oy);
    if (oy) t.drawImage(c, ox, oy - Math.sign(oy) * n);
  }
  const tex = new THREE.CanvasTexture(tile);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// a ring grown outward by d (mitred corners, capped at 2 d)
function grow(ring, d) {
  const pts = ring.slice(0, -1), n = pts.length, sign = ringArea(ring) > 0 ? 1 : -1;
  const normal = (a, b) => {
    const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1;
    return [dy / l * sign, -dx / l * sign];
  };
  return pts.map((p, k) => {
    const n1 = normal(pts[(k + n - 1) % n], p), n2 = normal(p, pts[(k + 1) % n]);
    let mx = n1[0] + n2[0], my = n1[1] + n2[1];
    const ml = Math.hypot(mx, my);
    if (ml < 1e-6) { mx = n1[0]; my = n1[1]; } else { mx /= ml; my /= ml; }
    const m = Math.min(2 * d, d / Math.max(0.05, mx * n1[0] + my * n1[1]));
    return [p[0] + mx * m, p[1] + my * m];
  });
}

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
    this.bounds = [];
    this.grid = new Map();
    this.state = [];
    game.map.buildings.forEach((_, i) => this.add(i));
    if (game.map.city) {   // V4: more come as the squares of the city do
      game.map.city.onHouse = i => this.add(i);
      game.map.city.onBuilt = list => this.redraw(list);
    }
    this.rubble = new Map();   // building index -> { mesh, areas }
    this.texture = null;
  }

  add(i) {
    const b = this.game.map.buildings[i];
    const xs = b.o.flatMap(r => r.map(p => p[0])), ys = b.o.flatMap(r => r.map(p => p[1]));
    const [x0, y0, x1, y1] = this.bounds[i] = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
    for (let cx = Math.floor((x0 - HIT_MARGIN) / CELL); cx <= Math.floor((x1 + HIT_MARGIN) / CELL); cx++) {
      for (let cy = Math.floor((y0 - HIT_MARGIN) / CELL); cy <= Math.floor((y1 + HIT_MARGIN) / CELL); cy++) {
        const key = cx * 65536 + cy;
        if (!this.grid.has(key)) this.grid.set(key, []);
        this.grid.get(key).push(i);
      }
    }
    const area = b.o.reduce((s, r) => s + Math.abs(ringArea(r)), 0);
    const h = buildingHeight(b, i, this.game.corrections.heights);
    const max = b.k === 'castle' ? Infinity
      : Math.max(HP_MIN, Math.min(HP_MAX, Math.ceil(area * h / HP_PER)));
    this.state[i] = { hp: max, max, phase: 'standing', t: 0 };
  }

  // V4: a square of the city was drawn anew, with every house whole: damage and ruins back on
  redraw(list) {
    const g = this.game, castle = g.mode === 'castle' && g.castle;
    for (const i of list) {
      const s = this.state[i];
      if (s.hp < s.max) setBuildingDamage(g.world.city, i, 1 - Math.max(0, s.hp) / s.max);
      if (s.phase === 'ruin') setBuildingHeight(g.world.city, i, 0);
      if (castle && castle.active && castle.parts.includes(i)) castle.redraw(i);
    }
  }

  // building i comes down
  collapse(i) {
    const s = this.state[i], g = this.game;
    s.phase = 'collapsing';
    s.t = 0;
    s.h0 = buildingHeight(g.map.buildings[i], i, g.corrections.heights);
    this.addRubble(i);
    sound.collapse();
    g.cam.shake = SHAKE_TIME;
  }

  update(dt) {
    const g = this.game, B = g.map.buildings;
    for (const i of [...this.rubble.keys()]) {   // only what is falling or down
      const s = this.state[i];
      s.t += dt;
      if (s.phase === 'ruin') {
        if (s.t >= REBUILD_TIME && !this.occupied(i)) this.restore(i);
        continue;
      }
      const k = Math.min(1, s.t / COLLAPSE_TIME);
      setBuildingHeight(g.world.city, i, s.h0 * (1 - k) ** 2, false);
      const ring = B[i].o[0], p = ring[Math.floor(Math.random() * (ring.length - 1))];
      g.burst(p[0], p[1], 3, [150, 140, 125], 5, 0.9, 4);
      if (k >= 1) this.ruin(i);
    }
  }

  // rubble over the grown footprint, hiding the roof the orthophoto shows on the ground (open for driving
  // only once the building is down: ruin)
  addRubble(i) {
    const rings = this.game.map.buildings[i].o.map(r => grow(r, GROW));
    if (!this.texture) this.texture = rubbleTexture();
    const geo = new THREE.ShapeGeometry(rings.map(r => new THREE.Shape(r.map(([x, y]) => new THREE.Vector2(x, y)))));
    const uv = geo.attributes.uv;
    for (let v = 0; v < uv.count; v++) uv.setXY(v, uv.getX(v) / RUBBLE_TILE, uv.getY(v) / RUBBLE_TILE);
    const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: this.texture, depthWrite: false }));
    mesh.position.z = Z.overlay - 0.01;
    mesh.renderOrder = 0.5;
    this.game.scene.add(mesh);
    this.rubble.set(i, { mesh, rings, areas: [] });
  }

  // fallen: the rubble opens for tanks and shells
  ruin(i) {
    const g = this.game, s = this.state[i], r = this.rubble.get(i);
    s.phase = 'ruin';
    s.t = 0;
    r.areas = r.rings.map(pts => ({ kind: 'open', pts }));
    for (let k = 0; k < 8; k++) {
      const p = r.rings[0][Math.floor(Math.random() * r.rings[0].length)];
      g.burst(p[0], p[1], 4, [150, 140, 125], 7, 1.2, 5);
    }
    g.refreshArea(this.footprint(i), { reach: false });
  }

  // a live tank on or next to building i's rubble, or anywhere the intact city doesn't reach (a yard it got
  // into over rubble): it would be shut in if the building rose
  occupied(i) {
    return this.game.players.some(p => p.tank && p.tank.alive &&
                                       (this.distance(i, p.tank.x, p.tank.y) <= GROW + TANK_R || this.offReach(p.tank)));
  }

  // no cell within REACH_SLACK of the tank is in game.reach (the flood fill of the city without rubble, which
  // keeps TANK_R + 0.3 from walls, so a tank along a wall is a cell or two outside it)
  offReach(t) {
    const g = this.game, k = Math.ceil(REACH_SLACK / GRID_RES);
    for (let r = -k; r <= k; r++) {
      for (let c = -k; c <= k; c++) if (g.reachable(t.x + c * GRID_RES, t.y + r * GRID_RES)) return false;
    }
    return true;
  }

  // building i whole again. refresh: false leaves the fields to the caller (restoreAll does them at once)
  restore(i, refresh = true) {
    const g = this.game, s = this.state[i], city = g.world.city;
    if (s.phase === 'standing' && s.hp === s.max) return false;
    if (s.phase !== 'standing') setBuildingHeight(city, i, buildingHeight(g.map.buildings[i], i, g.corrections.heights));
    setBuildingDamage(city, i, 0);
    const r = this.rubble.get(i);
    if (r) {
      g.scene.remove(r.mesh);
      r.mesh.geometry.dispose();
      r.mesh.material.dispose();
      this.rubble.delete(i);
    }
    s.hp = s.max;
    s.phase = 'standing';
    s.t = 0;
    const opened = !!(r && r.areas.length);
    if (opened && refresh) g.refreshArea(this.footprint(i), { reach: false });
    return opened;
  }

  // every building whole: on a mode switch and for the editor
  restoreAll() {
    let box = null;
    this.state.forEach((s, i) => {
      if (!this.restore(i, false)) return;
      const f = this.footprint(i);
      box = box ? [Math.min(box[0], f[0]), Math.min(box[1], f[1]), Math.max(box[2], f[2]), Math.max(box[3], f[3])] : f;
    });
    if (box) this.game.refreshArea(box, { reach: false });
  }

  // grown footprint bounds of building i
  footprint(i) {
    const [x0, y0, x1, y1] = this.bounds[i];
    return [x0 - 2 * GROW, y0 - 2 * GROW, x1 + 2 * GROW, y1 + 2 * GROW];
  }

  // open areas over every ruin, for the tank and shell fields
  areas() {
    return [...this.rubble.values()].flatMap(r => r.areas);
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
  // standing: only buildings still up (a ruin next door must not swallow the hit)
  buildingAt(x, y, margin = HIT_MARGIN, standing = false) {
    const list = this.grid.get(Math.floor(x / CELL) * 65536 + Math.floor(y / CELL));
    let best = -1, bestD = Infinity;
    for (const i of list || []) {
      const [x0, y0, x1, y1] = this.bounds[i];
      if (x < x0 - margin || x > x1 + margin || y < y0 - margin || y > y1 + margin) continue;
      if (standing && this.state[i].phase !== 'standing') continue;
      const d = this.distance(i, x, y);
      if (d <= margin && (d < bestD || (d === bestD && i < best))) { best = i; bestD = d; }
    }
    return best;
  }

  // a shell met a wall at (x, y)
  hit(x, y) {
    const g = this.game;
    const i = this.buildingAt(x, y, HIT_MARGIN, true);
    if (i < 0) return;
    const s = this.state[i];
    if (s.max === Infinity || s.phase !== 'standing') return;
    s.hp -= 1;
    setBuildingDamage(g.world.city, i, 1 - Math.max(0, s.hp) / s.max);
    g.burst(x, y, 10, [170, 160, 145], 8, 0.5, 1.4);
    if (s.hp <= 0 && this.collapse) this.collapse(i);
  }
}
