// Destructible buildings, in every mode: shells wear a building down until the whole of it collapses
// into a heap of rubble (rubble.js) tanks can drive and shoot over. What takes long, the heap and the fields to drive on, is
// worked out by `jobs`, a few milliseconds a frame, so nothing stops while a building comes down. Nothing here is saved: a mode switch, the editor and time bring
// every building back.
import * as THREE from '../vendor/three.module.js';
import { buildingHeight, buildingShape, setBuildingDamage, setBuildingHeight, sinkBuilding, Z } from './world.js';
import { Debris, Heap, noise } from './rubble.js';
import { pointInPolygon, GRID_RES } from './map.js';
import { MAP } from './maps.js';
import { sound } from './audio.js';
import { snowy } from './snow.js';

const HP_PER = 600;          // m3 of building per hit point
const HP_MIN = 2, HP_MAX = 30;
export const COLLAPSE_TIME = 1.6;   // seconds a building takes to come down
export const GROW = 0.35;    // metres a footprint is grown when opened, so no raster sliver of wall remains
export const REBUILD_TIME = 120;    // seconds after collapse before a ruin rises again
const HIT_MARGIN = 1.0;      // metres outside a footprint an impact still counts for that building
const CELL = 32;             // metres, lookup grid
const REACH_SLACK = 1.0;     // metres, see offReach
const TANK_R = 1.05;         // game.js TANK_R: a ruin waits to rise until no tank is this close to it (plus GROW)
export const SHAKE = 1.5;           // metres of camera shake as a building comes down
export const SHAKE_TIME = 0.6;      // seconds it takes to fade
const JOB_TIME = 4;          // milliseconds a frame for what is worked out bit by bit
const UNEVEN = 0.45;         // the share of the fall by which its last part starts after the first
const LEAN = 1.6;            // metres its top goes aside
const DUST = [0.6, 0.54, 0.45];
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
      const max = b.k === 'castle' || b.id === MAP.garage?.id || b.id === MAP.armoury?.id ? Infinity
        : Math.max(HP_MIN, Math.min(HP_MAX, Math.ceil(area * h / HP_PER)));
      return { hp: max, max, phase: 'standing', t: 0 };
    });
    this.rubble = new Map();   // building index -> { mesh, rings, areas, heap, mound }
    this.jobs = [];            // { i: building, start(): a generator, done(what it returns) }, one after another
    this.texture = rubbleTexture();
    this.flat = snowy(new THREE.MeshBasicMaterial({ map: this.texture, depthWrite: false }));
    this.rough = snowy(new THREE.MeshBasicMaterial({ map: this.texture, vertexColors: true }));
    this.heaps = new THREE.Group();
    game.scene.add(this.heaps);
    this.debris = new Debris(game.scene, 8.5, {
      wall: (x, y, i) => game.map.shot.at(x, y) < 0 && this.distance(i, x, y) > 0,
      wet: (x, y) => game.map.water.at(x, y) < 0,
    });
    // ready before the first building falls: the original fields, and the shaders (a triangle of no size draws nothing)
    for (const f of [game.map.tank, game.map.shot]) if (!f.base) f.base = f.sdf.slice();
    for (const mat of [this.flat, this.rough]) {
      const geo = new THREE.BufferGeometry();
      for (const [name, n] of [['position', 3], ['uv', 2], ['color', 3]]) geo.setAttribute(name, new THREE.Float32BufferAttribute(new Float32Array(3 * n), n));
      const m = new THREE.Mesh(geo, mat);
      m.frustumCulled = false;
      game.scene.add(m);
    }
  }

  // building i comes down; by: the tank that shot it down, if one did
  collapse(i, by = null) {
    const s = this.state[i], g = this.game, h = buildingHeight(g.map.buildings[i], i, g.corrections.heights);
    const a = Math.random() * Math.PI * 2;
    Object.assign(s, { phase: 'collapsing', t: 0, h0: h, way: [Math.cos(a), Math.sin(a)], shape: buildingShape(g.world.city, i),
                       thrown: 0, dusted: 0, bared: false, solving: false });
    this.addRubble(i, h);
    g.deeds.house(i, by);
    sound.collapse();
    g.cam.shake = SHAKE_TIME;
  }

  update(dt) {
    this.state.forEach((s, i) => {
      if (s.phase === 'standing') return;
      s.t += dt;
      if (s.phase === 'collapsing') this.fall(i, s);
      else if (s.t >= REBUILD_TIME && !s.solving && !this.occupied(i)) this.rise(i);
    });
    this.work();
    this.debris.update(dt);
  }

  // the jobs, for a few milliseconds
  work() {
    const until = performance.now() + JOB_TIME, g = this.game;
    while (this.jobs.length && performance.now() < until) {
      const j = this.jobs[0];
      if (!j.run || j.version !== g.fieldsVersion) {   // new, or what it began with has changed meanwhile
        j.run = j.start();
        j.version = g.fieldsVersion;
      }
      const step = j.run.next();
      if (!step.done) continue;
      this.jobs.shift();
      j.done(step.value);
    }
  }

  // a frame of building i falling: a shudder, then it goes down unevenly, the side it leans to first
  fall(i, s) {
    const g = this.game, city = g.world.city, r = this.rubble.get(i), k = Math.min(1, s.t / COLLAPSE_TIME);
    if (k >= 1) {
      if (s.solving) return;
      sinkBuilding(city, i, s.shape);
      setBuildingHeight(city, i, 0, false);
      if (r.mound) r.mound.scale.z = 1;
      s.solving = true;
      const areas = r.rings.map(pts => ({ kind: 'open', pts }));
      this.jobs.push({ i, start: () => g.solveFields(this.footprint(i), [...this.areas(), ...areas]), done: p => this.ruin(i, areas, p) });
      return;
    }
    const [x0, y0, x1, y1] = this.bounds[i], [wx, wy] = s.way, cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
    const half = (Math.abs(wx) * (x1 - x0) + Math.abs(wy) * (y1 - y0)) / 2 || 1, deep = s.h0 + 1.5;   // with its parapet
    const drop = (x, y) => {
      const late = 0.5 - ((x - cx) * wx + (y - cy) * wy) / half / 2;   // 0 on the side it leans to, 1 across from it
      const u = Math.max(0, (k - UNEVEN * (0.6 * late + 0.4 * noise(x / 5, y / 5))) / (1 - UNEVEN));
      return deep * Math.min(1, u) ** 2;
    };
    const lean = LEAN * k * k, shake = 0.22 * (1 - k);
    sinkBuilding(city, i, s.shape, drop, s.h0, [wx * lean, wy * lean], [(Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake]);
    if (r.mound) {
      r.mound.scale.z = Math.max(0.01, Math.min(1, (k - 0.2) / 0.6));
      if (!s.bared) this.bare(r.heap);   // fresh rubble has no snow on it yet
      s.bared = true;
    }
    this.throwOff(i, s, r, k, drop);
  }

  // lumps from its walls and roof, and dust, as many as are due at k (0-1) of the fall
  throwOff(i, s, r, k, drop) {
    const B = this.game.map.buildings[i], [x0, y0, x1, y1] = this.bounds[i], d = this.debris;
    const due = Math.min(1, k / 0.85), ground = (x, y) => r.heap.at(x, y);
    const rnd = (a, b) => a + Math.random() * (b - a);
    for (; s.thrown < r.lumps * due; s.thrown++) {
      const kind = Math.random(), shade = rnd(0.65, 1.1);
      let x, y, v, size, color;
      if (kind < 0.5) {   // off a wall, outwards
        const [px, py, nx, ny] = this.onWall(B);
        const out = rnd(0.5, 4.5);
        x = px;
        y = py;
        v = [nx * out + rnd(-1, 1), ny * out + rnd(-1, 1), rnd(-2, 4)];
        const l = rnd(0.35, 1.15);
        size = [l, l * rnd(0.5, 0.9), l * rnd(0.3, 0.6)];
        color = Math.random() < 0.6 ? r.paint : [0.24, 0.2, 0.17];
      } else {   // out of the roof and the floors
        for (let n = 0; n < 12; n++) {
          x = rnd(x0, x1);
          y = rnd(y0, y1);
          if (pointInPolygon(x, y, B.o[0])) break;
        }
        v = [rnd(-2, 2), rnd(-2, 2), rnd(0, 6)];
        if (kind < 0.8) {   // tiles, or slabs of a flat roof
          size = [rnd(0.4, 0.9), rnd(0.3, 0.6), 0.12];
          color = (B.rt ?? 1) >= 0.3 ? [0.4, 0.13, 0.06] : [0.26, 0.26, 0.27];
        } else {   // beams
          size = [rnd(1.6, 3.4), 0.2, 0.2];
          color = [0.13, 0.075, 0.04];
        }
      }
      const top = Math.max(0.5, s.h0 - drop(x, y));
      d.chunk(i, x, y, kind < 0.5 ? rnd(0.4, 1) * top : top, v, size, color.map(c => c * shade), ground);
    }
    for (; s.dusted < r.puffs * Math.min(1, k * 1.1); s.dusted++) {
      // some rolls out along the ground, most wells up through the roof, where the houses next door don't hide it
      const [px, py, nx, ny] = this.onWall(B), g = rnd(0.85, 1.15), low = Math.random() < 0.35, out = low ? rnd(2, 8) : rnd(-1, 3);
      const inwards = low ? 0 : rnd(0, 0.9), x = px + ((x0 + x1) / 2 - px) * inwards, y = py + ((y0 + y1) / 2 - py) * inwards;
      d.puff(x, y, low ? rnd(1, 4) : Math.max(1, s.h0 - drop(x, y)) + rnd(1, 3), nx * out + rnd(-1.5, 1.5), ny * out + rnd(-1.5, 1.5),
             low ? rnd(0.5, 3) : rnd(2, 6), rnd(3, 5), rnd(5, 9), rnd(1.8, 3.4), DUST.map(c => c * g), rnd(0.65, 0.95));
    }
  }

  // a random spot on building b's walls and the way out from there: [x, y, nx, ny]
  onWall(b) {
    const ring = b.o[Math.floor(Math.random() * b.o.length)], sign = ringArea(ring) > 0 ? 1 : -1;
    let at = Math.random() * ring.reduce((l, p, k) => (k ? l + Math.hypot(p[0] - ring[k - 1][0], p[1] - ring[k - 1][1]) : 0), 0);
    for (let k = 1; k < ring.length; k++) {
      const [ax, ay] = ring[k - 1], dx = ring[k][0] - ax, dy = ring[k][1] - ay, l = Math.hypot(dx, dy);
      if (at <= l && l > 0) return [ax + dx * at / l, ay + dy * at / l, dy / l * sign, -dx / l * sign];
      at -= l;
    }
    return [...ring[0], 0, 0];
  }

  bare(heap) {
    const { x0, y0, x1, y1 } = heap, gap = Math.max(4, Math.sqrt((x1 - x0) * (y1 - y0) / 50));
    for (let y = y0; y <= y1; y += gap) {
      for (let x = x0; x <= x1; x += gap) if (heap.at(x, y) > 0) this.game.snow.clear(x, y, gap * 0.75);
    }
  }

  // how high the rubble lies at (x, y); 0 where there is none
  heightAt(x, y) {
    let h = 0;
    for (const r of this.rubble.values()) h = Math.max(h, r.heap.at(x, y));
    return h;
  }

  // rubble over the grown footprint: flat, hiding the roof the orthophoto shows on the ground, and the heap on it (open for
  // driving only once the building is down: ruin)
  addRubble(i, height) {
    const b = this.game.map.buildings[i], rings = b.o.map(r => grow(r, GROW)), city = this.game.world.city;
    const geo = new THREE.ShapeGeometry(rings.map(r => new THREE.Shape(r.map(([x, y]) => new THREE.Vector2(x, y)))));
    const uv = geo.attributes.uv;
    for (let v = 0; v < uv.count; v++) uv.setXY(v, uv.getX(v) / RUBBLE_TILE, uv.getY(v) / RUBBLE_TILE);
    const mesh = new THREE.Mesh(geo, this.flat);
    mesh.position.z = Z.overlay - 0.01;
    mesh.renderOrder = 0.5;
    this.heaps.add(mesh);
    // in the colour of its walls
    const at = city.ranges[i].wallStart, wall = city.walls.geometry.attributes.paint;
    const paint = new THREE.Color().setRGB(wall.getX(at), wall.getY(at), wall.getZ(at), THREE.SRGBColorSpace).toArray();
    const grey = Math.max(0.05, (paint[0] + paint[1] + paint[2]) / 3), area = b.o.reduce((s, r) => s + Math.abs(ringArea(r)), 0);
    const heap = new Heap(rings, height, paint.map(c => 1.25 * (0.6 + 0.4 * c / grey)));
    const r = { mesh, rings, heap, mound: null, areas: [], paint, lumps: Math.round(Math.max(45, Math.min(260, area * 0.45))),
                puffs: Math.round(Math.max(20, Math.min(70, Math.sqrt(area) * 2.4))) };
    this.rubble.set(i, r);
    this.jobs.unshift({ i, start: () => heap.build(), done: () => {   // before any fields: it is wanted at once
      r.mound = new THREE.Mesh(heap.geometry, this.rough);
      r.mound.position.z = Z.overlay;
      r.mound.scale.z = 0.01;
      this.heaps.add(r.mound);
    } });
  }

  // fallen: the rubble opens for tanks and shells
  ruin(i, areas, patches) {
    const g = this.game, s = this.state[i], r = this.rubble.get(i);
    Object.assign(s, { phase: 'ruin', t: 0, solving: false, shape: null });
    r.areas = areas;
    g.commitFields(patches);
    for (let k = 0; k < 8; k++) {
      const p = r.rings[0][Math.floor(Math.random() * r.rings[0].length)];
      g.burst(p[0], p[1], 4, [150, 140, 125], 7, 1.2, 5);
    }
  }

  // time for a ruin to be a building again: once the fields without it are ready, if still nobody is in the way
  rise(i) {
    const s = this.state[i], own = this.rubble.get(i).areas;
    s.solving = true;
    this.jobs.push({ i, start: () => this.game.solveFields(this.footprint(i), this.areas().filter(a => !own.includes(a))), done: patches => {
      s.solving = false;
      if (this.occupied(i)) return;
      this.restore(i, false);
      this.game.commitFields(patches);
    } });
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
    if (this.game.indoors(t.x, t.y)) return false;   // at the mechanic's, in the weapon shop
    const g = this.game;
    const k = Math.ceil(REACH_SLACK / GRID_RES);
    for (let r = -k; r <= k; r++) {
      for (let c = -k; c <= k; c++) if (g.reachable(t.x + c * GRID_RES, t.y + r * GRID_RES)) return false;
    }
    return true;
  }

  // building i whole again. refresh: false leaves the fields to the caller (restoreAll does them at once)
  restore(i, refresh = true) {
    const g = this.game, s = this.state[i], city = g.world.city;
    if (s.phase === 'standing' && s.hp === s.max) return false;
    this.jobs = this.jobs.filter(j => j.i !== i);
    if (s.phase === 'collapsing') sinkBuilding(city, i, s.shape);
    s.shape = null;
    s.solving = false;
    if (s.phase !== 'standing') setBuildingHeight(city, i, buildingHeight(g.map.buildings[i], i, g.corrections.heights));
    setBuildingDamage(city, i, 0);
    const r = this.rubble.get(i);
    if (r) {
      for (const m of [r.mesh, r.mound]) {
        if (!m) continue;
        this.heaps.remove(m);
        m.geometry.dispose();
      }
      this.debris.clear(i);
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

  // one of the biggest
  giant(i) { return this.state[i].max === HP_MAX; }

  // a shell, or something as heavy, met a wall at (x, y); by: the tank whose it is
  hit(x, y, by = null) {
    const g = this.game;
    const i = this.buildingAt(x, y, HIT_MARGIN, true);
    if (i < 0) return;
    const s = this.state[i];
    if (s.max === Infinity || s.phase !== 'standing') return;
    s.hp -= 1;
    setBuildingDamage(g.world.city, i, 1 - Math.max(0, s.hp) / s.max);
    g.burst(x, y, 10, [170, 160, 145], 8, 0.5, 1.4);
    if (s.hp <= 0 && this.collapse) this.collapse(i, by);
  }
}
