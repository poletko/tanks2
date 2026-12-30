// Race mode: ten loops through the city from data/tracks.json (tools/build_tracks.py), painted on the ground
// all the way round (amber in the corners, on the roof where the track runs under a building), raced over LAPS laps. A lap counts once every checkpoint (one each 50 m, the first on the
// start line) has been driven past in order, so cutting through other streets doesn't pay.
import * as THREE from '../vendor/three.module.js';
import { Z } from './world.js';
import { footing } from './rubble.js';
import { fetchRetry } from './load.js';
import { MAP } from './maps.js';
import { buildTrack } from './tracks.js';
import { cleanJumps, cleanBoosts } from './stunts.js';

export const LAPS = 3;
export const COUNTDOWN = 3;
export const FINISH_WAIT = 25;   // seconds the others get after the winner crosses the line
const GRID_GAP = 6;       // metres between grid rows
const RESPAWN_GAP = 8;    // metres behind the next tank a lost one comes back
// a tank that drove past its next gate without going through it: a warning this many metres on, and blown up at
// MISS_LIMIT (it comes back before that gate), so a missed gate is never a short cut, catch-up boost or not
export const MISS_WARN = 8, MISS_LIMIT = 30;
const BESIDE = 10;        // metres: two stretches of a track this close can't be told apart by where a tank is

// every track: the automatic ones from data/tracks.json with the track editor's changes from
// data/custom_tracks.json (tracks.js) applied; hidden ones are kept (for the editor) but marked
export async function loadTracks(map) {
  const none = () => ({ tracks: [] });
  const load = url => fetchRetry(url).then(r => (r.ok ? r.json() : none()), none), data = await load((MAP.data || MAP.city) + 'tracks.json');
  if (MAP.city && MAP.data) data.tracks = [...(await load(MAP.city + 'tracks.json')).tracks, ...data.tracks];   // the big map's own ten first
  const custom = !MAP.data ? {} : await fetchRetry(MAP.data + 'custom_tracks.json').then(r => (r.ok ? r.json() : {}), () => ({}));
  const edits = custom.tracks || {};
  return data.tracks.map(t => {
    const pts = t.pts, n = pts.length;
    // unit direction of travel at every point
    const dir = pts.map((p, k) => {
      const a = pts[(k + n - 1) % n], b = pts[(k + 1) % n];
      const dx = b[0] - a[0], dy = b[1] - a[1], m = Math.hypot(dx, dy) || 1;
      return [dx / m, dy / m];
    });
    const auto = { ...t, n, dir, step: data.step };
    const e = edits[t.name] || {};
    const track = e.ctrl && e.ctrl.length >= 3 && map ? buildTrack(auto, e.ctrl, map, data.step) : { ...auto };
    track.auto = auto;
    track.hidden = !!e.hidden;
    track.jumps = cleanJumps(e.jumps);
    track.boosts = cleanBoosts(e.boosts);
    return track;
  });
}

export function formatTime(s) {
  if (s == null) return '–';
  const m = Math.floor(s / 60), r = s - m * 60;
  return `${m}:${r < 10 ? '0' : ''}${r.toFixed(1)}`;
}

// painted chevron pointing along +x, white so materials can tint it
function chevronTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  g.strokeStyle = '#fff';
  g.lineWidth = 26;
  g.lineJoin = 'miter';
  g.lineCap = 'butt';
  g.beginPath();
  g.moveTo(38, 18);
  g.lineTo(88, 64);
  g.lineTo(38, 110);
  g.stroke();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function checkerTexture() {
  const c = document.createElement('canvas');
  c.width = 16;
  c.height = 64;
  const g = c.getContext('2d');
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 2; x++) {
      g.fillStyle = (x + y) % 2 ? '#111' : '#f4f1e8';
      g.fillRect(x * 8, y * 8, 8, 8);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.magFilter = THREE.NearestFilter;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// markings of one track: amber chevrons through every corner (bigger for sharp ones), a fainter white one every
// STRAIGHT_GAP metres along the straights, the whole way round, and a chequered start line. Where the track goes
// through a building (a passage) the chevrons are painted on its roof, closer together, and on the ground again
// once the building has fallen (destruction.js).
const UP = new THREE.Vector3(0, 0, 1);
const STRAIGHT_GAP = 16;  // metres between the chevrons along a straight
const CORNER_GAP = 6;     // ... through a corner
const ROOF_GAP = 4;       // ... on a roof over the track
const CORNER_PAD = 6;     // metres before and after a corner still marked as one
const AMBER = 0xffc21a;

export class TrackMarks {
  // roofAt(x, y): [building index, roof height in metres] of the building over that point, or null
  constructor(scene, renderOrder, roofAt = () => null) {
    this.scene = scene;
    this.renderOrder = renderOrder;
    this.roofAt = roofAt;
    this.chevron = chevronTexture();
    this.checker = checkerTexture();
    this.group = new THREE.Group();
    this.roofs = [];      // { i: building, roof: mesh up there, ground: mesh for when it is down }
    scene.add(this.group);
  }

  show(track) {
    for (const m of this.group.children) {
      m.geometry.dispose();
      m.material.dispose();
    }
    this.group.clear();
    this.roofs = [];
    if (!track) return;
    const n = track.n, step = track.step, at = i => ((i % n) + n) % n;
    // which points are in a corner (with a little run-up), and which under a roof
    const bend = new Int8Array(n);   // 0 straight, 1 corner, 2 sharp corner
    const pad = Math.round(CORNER_PAD / step);
    for (const c of track.corners) {
      const kind = Math.abs(c.turn) > 1.3 ? 2 : 1;
      const to = c.to < c.from ? c.to + n : c.to;
      for (let k = c.from - pad; k <= to + pad; k++) bend[at(k)] = Math.max(bend[at(k)], kind);
    }
    const roof = track.pts.map(([x, y]) => this.roofAt(x, y));
    const spots = [];   // [point index, look]
    // walk round from a point where the kind of stretch changes (or the start), a mark every gap of that kind
    const kindOf = i => (roof[i] ? 3 : bend[i]);
    let i0 = 0;
    for (let i = 0; i < n; i++) if (kindOf(i) !== kindOf(at(i - 1))) { i0 = i; break; }
    let since = Infinity, last = -1;
    for (let k = 0; k < n; k++) {
      const i = at(i0 + k), kind = kindOf(i);
      if (kind !== last) since = Infinity;   // a new stretch starts with a mark (straights: half a gap in)
      if (kind !== last && kind === 0) since = STRAIGHT_GAP / 2;
      last = kind;
      const gap = kind === 3 ? ROOF_GAP : kind ? CORNER_GAP : STRAIGHT_GAP;
      since += step;
      if (since < gap) continue;
      const fromStart = Math.min(i, n - i) * step;
      if (fromStart < 4) continue;   // the start line has its own marking
      spots.push([i, kind]);
      since = 0;
    }
    this.spots = spots;   // for the browser test
    const geo = new THREE.PlaneGeometry(1, 1);
    const looks = [[0xffffff, 0.55, 0.7], [AMBER, 0.9, 1], [AMBER, 0.95, 1.2], [AMBER, 0.95, 1]];
    const mesh = (list, look, z) => {
      const [color, opacity, scale] = looks[look];
      const mat = new THREE.MeshBasicMaterial({ map: this.chevron, transparent: true, depthWrite: false, opacity, color });
      const m = new THREE.InstancedMesh(geo, mat, list.length);
      const mx = new THREE.Matrix4(), q = new THREE.Quaternion(), zAxis = new THREE.Vector3(0, 0, 1);
      list.forEach((i, k) => {
        const [x, y] = track.pts[i], [dx, dy] = track.dir[i];
        q.setFromAxisAngle(zAxis, Math.atan2(dy, dx));
        const size = (look === 3 ? 3.6 : Math.min(4.5, Math.max(2.6, track.clear[i] * 0.9))) * scale;
        mx.compose(new THREE.Vector3(x, y, typeof z === 'function' ? z(i) : z), q, new THREE.Vector3(size, size, 1));
        m.setMatrixAt(k, mx);
      });
      m.renderOrder = this.renderOrder;
      m.frustumCulled = false;
      this.group.add(m);
      return m;
    };
    for (let look = 0; look < 3; look++) {
      const list = spots.filter(s => s[1] === look).map(s => s[0]);
      if (list.length) mesh(list, look, Z.marks);
    }
    // on the roofs, one pair of meshes per building
    const byBuilding = new Map();
    for (const [i, kind] of spots) {
      if (kind !== 3) continue;
      const b = roof[i][0];
      if (!byBuilding.has(b)) byBuilding.set(b, []);
      byBuilding.get(b).push(i);
    }
    for (const [b, list] of byBuilding) {
      this.roofs.push({ i: b, list, pts: track.pts, roof: mesh(list, 3, i => roof[i][1] + 0.3), ground: mesh(list, 3, Z.marks) });
    }
    this.update(() => 'standing');
    const [x, y] = track.pts[0], [dx, dy] = track.dir[0];
    const width = Math.min(14, track.clear[0] * 2);
    const line = new THREE.Mesh(new THREE.PlaneGeometry(1.6, width),
                                new THREE.MeshBasicMaterial({ map: this.checker, transparent: true, depthWrite: false,
                                                              opacity: 0.85 }));
    this.checker.repeat.set(1, Math.max(1, Math.round(width / 3)));
    this.checker.wrapT = THREE.RepeatWrapping;
    line.position.set(x, y, Z.marks);
    line.rotation.z = Math.atan2(dy, dx);
    line.renderOrder = this.renderOrder;
    this.group.add(line);
  }

  // phase(i): of building i (destruction.js); the roof marks of one that is down move onto its rubble, height(x, y) of it
  update(phase, height = () => 0) {
    for (const r of this.roofs) {
      const now = phase(r.i), down = now === 'ruin';
      if (down && !r.ground.visible) this.lay(r, height);
      r.roof.visible = now === 'standing';
      r.ground.visible = down;
    }
  }

  // the marks on the rubble, tilted as it lies
  lay({ list, pts, ground }, height) {
    const m = new THREE.Matrix4(), p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3(), tilt = new THREE.Quaternion();
    list.forEach((i, k) => {
      const [x, y] = pts[i], [h, up] = footing(height, x, y, 0);
      ground.getMatrixAt(k, m);
      m.decompose(p, q, s);
      const turn = 2 * Math.atan2(q.z, q.w);
      q.setFromAxisAngle(UP, turn).premultiply(tilt.setFromUnitVectors(UP, up));
      ground.setMatrixAt(k, m.compose(p.set(x, y, Z.marks + h + (h ? 0.3 : 0)), q, s));
    });
    ground.instanceMatrix.needsUpdate = true;
  }
}

// State of a race on one track. Players carry their progress in p.race.
export class Race {
  constructor(tracks, laps = LAPS) {
    this.all = tracks;      // including hidden ones (track editor)
    this.tracks = [];
    this.refresh();
    this.laps = laps;
    this.index = 0;
    this.state = 'lobby';   // lobby -> countdown -> racing -> done
    this.clock = 0;
    this.timer = 0;
  }

  get track() {
    return this.tracks[this.index];
  }

  // the tracks to race on: every one not hidden, numbered; keeps the selected track where it can
  refresh() {
    const current = this.track;
    this.tracks = this.all.filter(t => !t.hidden);
    this.tracks.forEach((t, i) => { t.number = i + 1; });
    const i = this.tracks.indexOf(current);
    this.index = i >= 0 ? i : Math.min(this.index || 0, Math.max(0, this.tracks.length - 1));
  }

  // grid spot k behind the start line, two abreast where the street is wide enough: [x, y, angle]
  gridSpot(k, clearOf) {
    const t = this.track;
    const row = Math.floor(k / 2), side = k % 2 ? -1 : 1;
    const i = (t.n - 2 - Math.round(row * GRID_GAP / t.step)) % t.n;
    const j = (i + t.n) % t.n;
    const [x, y] = t.pts[j], [dx, dy] = t.dir[j];
    const off = Math.max(0, Math.min(2.4, t.clear[j] - 1.6)) * side;
    let px = x - dy * off, py = y + dx * off;
    if (clearOf && clearOf(px, py) < 1.4) { px = x; py = y; }
    return [px, py, Math.atan2(dy, dx)];
  }

  // track points from the start of the race to the one nearest (x, y), looking only between the last checkpoint p
  // passed and the next (the track may cross itself); negative before the start line
  along(p, x, y) {
    const t = this.track, r = p.race, cps = t.checkpoints;
    const from = cps[(r.next - 1 + cps.length) % cps.length], to = r.next === 0 ? t.n : cps[r.next];
    return r.lap * t.n + this.nearest(x, y, from, to);
  }

  nearest(x, y, from = 0, to = this.track.n) {
    let best = from, bestD = Infinity;
    for (let i = from; i < to; i++) {
      const [px, py] = this.track.pts[i], d = Math.hypot(px - x, py - y);
      if (d < bestD) { bestD = d; best = i; }
    }
    return best;
  }

  // where a tank lost in a race (destroyed or drowned) comes back, facing on: on the track beside where it was lost,
  // or, if others are further on, RESPAWN_GAP behind the last of them, with the checkpoints up to there counted.
  // others: the rest still racing with a live tank; busy(x, y): is a tank standing there
  respawnSpot(p, others, busy) {
    const t = this.track, r = p.race, { x, y } = p.tank;
    let at;
    if (this.state !== 'racing' || r.finished != null) {
      at = this.nearest(x, y);
    } else {
      const own = this.along(p, x, y);
      const ahead = others.map(q => this.along(q, q.tank.x, q.tank.y)).filter(s => s > own);
      at = ahead.length ? Math.max(own, Math.min(...ahead) - Math.round(RESPAWN_GAP / t.step)) : own;
      for (;;) {
        const next = r.next === 0 ? (r.lap + 1) * t.n : r.lap * t.n + t.checkpoints[r.next];
        if (next > at) break;
        this.progress(p, ...t.pts[t.checkpoints[r.next]]);
      }
    }
    const index = s => ((s % t.n) + t.n) % t.n;
    for (let k = 0; k < 30 && busy(...t.pts[index(at)]); k++) at--;
    const i = r.at = index(at), [dx, dy] = t.dir[i];
    return [...t.pts[i], Math.atan2(dy, dx)];
  }

  reset(p) {
    p.race = { lap: -1, next: 0, lapStart: 0, best: null, last: null, finished: null, place: 0 };
  }

  // checkpoints passed, laps counted; returns true when p just finished
  progress(p, x, y) {
    const t = this.track, r = p.race;
    if (this.state !== 'racing' || r.finished != null) return false;
    const cp = t.checkpoints[r.next];
    const [cx, cy] = t.pts[cp];
    if (Math.hypot(x - cx, y - cy) > Math.max(7, t.clear[cp] + 3)) return false;
    if (r.next === 0) {
      if (r.lap >= 0) {
        const lapTime = this.clock - r.lapStart;
        r.last = lapTime;
        r.best = r.best == null ? lapTime : Math.min(r.best, lapTime);
      }
      r.lap++;
      r.lapStart = this.clock;
      if (r.lap >= this.laps) {
        r.finished = this.clock;
        return true;
      }
    }
    r.next = (r.next + 1) % t.checkpoints.length;
    return false;
  }

  // how far tank of player p at (x, y) has gone on past its next gate without driving through it: metres along the
  // track (0 if it hasn't). Looks only between the last gate passed and a little beyond the next (the track may cross
  // itself)
  pastGate(p, x, y) {
    const t = this.track, r = p.race, cps = t.checkpoints;
    if (this.state !== 'racing' || r.finished != null) return 0;
    const g = cps[r.next], back = ((g - cps[(r.next - 1 + cps.length) % cps.length]) % t.n + t.n) % t.n || t.n;
    const ahead = Math.round((MISS_LIMIT + 20) / t.step);
    let best = 0, bestD = Infinity, before = Infinity;
    for (let k = -back; k <= ahead; k++) {
      const [px, py] = t.pts[((g + k) % t.n + t.n) % t.n], d = Math.hypot(px - x, py - y);
      if (d < bestD) { bestD = d; best = k; }
      if (k <= 0) before = Math.min(before, d);
    }
    // where the road beyond the gate runs back beside the one before it, a tank still on its way there hasn't missed it
    return best > 0 && before > bestD + BESIDE ? best * t.step : 0;
  }

  // metres of the race a player has covered (checkpoints passed, less the way to the next one)
  metres(p, x, y) {
    const t = this.track, r = p.race, L = t.n * t.step;
    if (r.finished != null) return this.laps * L;
    const cp = t.checkpoints[r.next], [cx, cy] = t.pts[cp];
    const at = r.lap < 0 ? 0 : r.next === 0 ? L : cp * t.step;
    return Math.max(0, r.lap) * L + at - Math.hypot(x - cx, y - cy);
  }

  // for the standings: finished by time, the rest by distance covered
  distance(p, x, y) {
    return p.race.finished != null ? 1e9 - p.race.finished : this.metres(p, x, y);
  }
}

// Checkpoints shown as gates across the road: a faint bar with a post at each side for every checkpoint after the
// start line, and each player's next gate brighter, pulsing in their colour. Game.updateRace flashes a gate as
// someone drives through it.
const GATE_HALF = 7;        // at most this many metres either side of the centreline
const GATE_BAR = 0.5;       // bar thickness, metres

export class Gates {
  constructor(scene, renderOrder, glow) {
    this.scene = scene;
    this.renderOrder = renderOrder;
    this.glow = glow;
    this.group = new THREE.Group();
    this.next = [];          // per player: { bar, posts }
    scene.add(this.group);
  }

  // the gate across checkpoint cp: centre, angle of the bar, half width
  gate(cp) {
    const t = this.track, [x, y] = t.pts[cp], [dx, dy] = t.dir[cp];
    return { x, y, angle: Math.atan2(dy, dx) + Math.PI / 2, half: Math.min(GATE_HALF, Math.max(2.5, t.clear[cp])),
             nx: -dy, ny: dx };
  }

  show(track) {
    for (const m of this.group.children) {
      m.geometry.dispose();
      m.material.dispose();
    }
    this.group.clear();
    this.next = [];
    this.track = track;
    if (!track) return;
    const cps = track.checkpoints.slice(1), geo = new THREE.PlaneGeometry(1, 1);
    const bars = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({
      color: 0xffffff, transparent: true, opacity: 0.45, depthWrite: false }), cps.length);
    const posts = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({
      map: this.glow, color: 0xfff2c0, transparent: true, opacity: 0.8, depthWrite: false,
      blending: THREE.AdditiveBlending }), cps.length * 2);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), zAxis = new THREE.Vector3(0, 0, 1);
    cps.forEach((cp, k) => {
      const g = this.gate(cp);
      q.setFromAxisAngle(zAxis, g.angle);
      m.compose(new THREE.Vector3(g.x, g.y, Z.marks), q, new THREE.Vector3(g.half * 2, GATE_BAR, 1));
      bars.setMatrixAt(k, m);
      for (const [j, s] of [[0, 1], [1, -1]]) {
        m.compose(new THREE.Vector3(g.x + g.nx * g.half * s, g.y + g.ny * g.half * s, Z.marks), q, new THREE.Vector3(1.6, 1.6, 1));
        posts.setMatrixAt(k * 2 + j, m);
      }
    });
    for (const mesh of [bars, posts]) {
      mesh.renderOrder = this.renderOrder;
      mesh.frustumCulled = false;
      this.group.add(mesh);
    }
  }

  // players: [{ cp, color }] (cp null: none); time: seconds, for the pulse
  update(players, time) {
    if (!this.track) return;
    while (this.next.length < players.length) {
      const geo = new THREE.PlaneGeometry(1, 1);
      // the bar in the player's own colour (normal blending, so it stays pink or red on light paving too)
      const bar = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false }));
      const posts = [0, 1].map(() => new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
        map: this.glow, transparent: true, depthWrite: false })));
      for (const o of [bar, ...posts]) o.renderOrder = this.renderOrder + 0.1;
      this.group.add(bar, ...posts);
      this.next.push({ bar, posts });
    }
    this.next.forEach((n, i) => {
      const p = players[i], on = p && p.cp != null;
      n.bar.visible = n.posts[0].visible = n.posts[1].visible = on;
      if (!on) return;
      const g = this.gate(p.cp), pulse = 0.65 + 0.35 * Math.sin(time * 6 + i);
      const [r, gr, b] = p.color.map(v => v / 255);
      // several players heading for the same gate: their bars sit side by side along the road
      const shift = (i - (players.length - 1) / 2) * 0.9;
      const bx = g.x - g.ny * shift, by = g.y + g.nx * shift;
      n.bar.position.set(bx, by, Z.marks + 0.005);
      n.bar.rotation.z = g.angle;
      n.bar.scale.set(g.half * 2, GATE_BAR * 3.5, 1);
      n.bar.material.color.setRGB(r, gr, b);
      n.bar.material.opacity = 0.55 + 0.4 * pulse;
      n.posts.forEach((post, j) => {
        const s = j ? -1 : 1;
        post.position.set(g.x + g.nx * g.half * s, g.y + g.ny * g.half * s, Z.marks + 0.006);
        post.scale.setScalar(5.5 * pulse);
        post.material.color.setRGB(r, gr, b);
      });
    });
  }
}
