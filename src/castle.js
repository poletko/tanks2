// Castle defence (`game.mode === 'castle'`): waves of monsters storm Ljubljana Castle, or the monastery at Želiv, and the tanks hold its walls.
// The ring of castle buildings is too narrow in places for a tank, so a wall-walk (`Deck`, WALK wide: room to overtake)
// runs all the way round on top of it, reached by an elevator (`Lift`). Phases: lobby -> prepare (mine the outskirts,
// answer questions, shop) -> wave -> prepare -> ... -> over, when the walls are in ruins or every tank is destroyed.
// The monsters and how they are drawn and hurt are co-op's (`Castle` extends `Coop`); they go for the walls.
//
// Tanks up on the walls stand higher than what they shoot at, so on screen they are shifted outward a little. To keep
// aiming true to what is seen, whatever they fire starts from the point on the ground that shows under the barrel
// (`below`) and flies at ground level, drawn over everything.
import * as THREE from '../vendor/three.module.js';
import { sound } from './audio.js';
import { Coop, COOP_HP } from './coop.js';
import { Field, pointInPolygon } from './map.js';
import { MAP } from './maps.js';
import { Traps } from './traps.js';
import { Rig, part, pivot, BOX, CLOD, DRUM } from './rig.js';
import { Z, setBuildingHeight, setBuildingDamage, buildingHeight } from './world.js';
import { SNOW_LEVEL } from './snow.js';
import { HEAP_MAX } from './rubble.js';

const CASTLE_VIEW = 168;     // shorter screen side, metres: the castle and some 35 m around it
const { centre: CENTRE, ring: RING, lift: LIFT_AT, whole: WHOLE } = MAP.castle || {};   // maps.js; Piran has none
export const CASTLE_H = 7;                 // the buildings are lowered to this here, so walls don't hide what is at their foot
export const DECK_Z = 8.4;          // the wall-walk, just over their battlements
export const WALK = 7, HALF = WALK / 2;    // a tank is 2.1 m across
// what the wall-walk and elevator are built from; townwall.js has Piran's. open: the walk has two ends; liftSide: 1 on
// its outer side, -1 inner; body: [thickness, colour(i)] of a wall drawn under it (the castle has its buildings)
const PLAN = { ring: RING, open: false, liftAt: LIFT_AT, liftSide: 1, body: null };
const LIFT_HALF = 3.2, LIFT_SPEED = 4, LIFT_WAIT = 0.6;
export const SEGMENTS = 12, SEGMENT_HP = 25;
const PREPARE_FIRST = 75, PREPARE = 50, PREPARE_HEAL = 6;   // seconds to lay mines and traps before each wave
const FREE_MINES = 6, FREE_TRAPS = 1;   // each player gets these mines and bear traps for every prepare phase
const WAVE_COINS = 2;
const WAVE_SPAWN = 22;              // seconds over which a wave's monsters arrive
const STUCK_TIME = 25;              // seconds without getting anywhere before a monster is moved
const SHUT_IN = 4;                  // detours in a row without a way round (detour.js) before it is moved too
const THROW_RANGE = 30, THROW_EVERY = 4.5, THROW_FLIGHT = 1.4, THROW_HIT = 2.2;
const WALL_BITE = 1.0;
// one boss a wave, so everyone gets to meet every monster: the gentler ones first, then round again
export const BOSSES = ['sheep', 'worm', 'hermit', 'spider', 'santa', 'alien', 'dino'];
const BOSS_AT = 0.35;               // share of the wave arrived before the boss comes
const SHEEP_WALK = 4.5;               // m/s: a sheep here trots to the walls and goes off at their foot
const HERMIT_REACH = 70;            // a hermit here fires right across the castle, at tanks up on the walls
const ALIEN_SQUEEZE_WALL = 1.2, SANTA_SLAM = 1.4, WORM_WALL = 4;
const ALARM_TIME = 1.5;             // seconds a stretch of wall glows red after a hit
const GHOST_Z = 6.8;                // a hidden monster's outline: just under the walls' top, so they alone cover it
const TOWER_LURE = 16;              // monsters go for a tower (traps.js) this close rather than for the walls
// a monster at a tower: seconds between its blows, and what each takes off
const BALL_BLOW = 2;                // what a dung beetle's ball does to a wall or a tower
const TOWER_BLOW = { zombie: [1, 1], bunny: [1, 1], hermit: [1.2, 1], spider: [1.3, 2], alien: [1.2, 1], santa: [1.4, 3], dino: [1.4, 3], yeti: [1.6, 2] };

const rand = (a, b) => a + Math.random() * (b - a);

function segDist(x, y, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1], k = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(x - a[0] - dx * k, y - a[1] - dy * k);
}

// a collision field given by a function instead of a raster
class Shape extends Field {
  constructor(at) {
    super(null, 0);
    this.at = at;
  }
}

// ------------------------------------------------------------------ the wall-walk

export class Deck {
  constructor(scene, plan = PLAN) {
    this.plan = plan;
    // the centreline smoothed (Catmull-Rom) and sampled about every 1.25 m
    const curve = new THREE.CatmullRomCurve3(plan.ring.map(([x, y]) => new THREE.Vector3(x, y, 0)), !plan.open, 'centripetal');
    const n = this.n = Math.round(curve.getLength() / 1.25);
    this.length = curve.getLength();
    this.pts = curve.getSpacedPoints(n).slice(0, n).map(p => [p.x, p.y]);
    this.dir = this.pts.map((p, i) => {
      const a = this.pts[plan.open ? Math.max(0, i - 1) : (i + n - 1) % n];
      const b = this.pts[plan.open ? Math.min(n - 1, i + 1) : (i + 1) % n], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      return [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
    });
    // outward is to the left of a clockwise loop
    this.out = this.dir.map(([dx, dy]) => [-dy, dx]);
    this.lift = this.nearest(...plan.liftAt);
    this.scene = scene;
    this.rigs = [];
  }

  nearest(x, y) {
    let best = 0, d = Infinity;
    this.pts.forEach((p, i) => {
      const e = Math.hypot(p[0] - x, p[1] - y);
      if (e < d) { d = e; best = i; }
    });
    return best;
  }

  segment(i) { return Math.floor(i / this.n * SEGMENTS); }

  // metres to the walk's edge, positive on it
  at(x, y) {
    let d = Infinity;
    for (let i = 0; i < (this.plan.open ? this.n - 1 : this.n); i++) {
      const p = this.pts[i];
      if (Math.abs(p[0] - x) > 16 || Math.abs(p[1] - y) > 16) continue;
      d = Math.min(d, segDist(x, y, p, this.pts[(i + 1) % this.n]));
    }
    return d === Infinity ? -12 : HALF - d;
  }

  // paving, battlements on both sides and, hidden until it falls, the rubble of each stretch of wall
  build() {
    for (let s = 0; s < SEGMENTS; s++) {
      const rig = new Rig(this.scene), floor = pivot(rig.root, 0, 0, DECK_Z), wall = pivot(rig.root, 0, 0, DECK_Z);
      rig.material.uniforms.snow = SNOW_LEVEL;
      const heap = pivot(rig.root, 0, 0, 0);
      const planks = ['#dcd7cc', '#d2ccbf', '#e3dfd6'].map(c => rig.look(c, { grain: 0.25 }));   // pale stone paving
      const stone = rig.look('#eeebe4', { grain: 0.2 }), dark = rig.look('#d6d1c6', { grain: 0.2 }), broken = rig.look('#a9a296', { grain: 0.5 });
      for (let i = 0; i < this.n; i++) {
        if (this.segment(i) !== s) continue;
        const [x, y] = this.pts[i], [ox, oy] = this.out[i], turn = Math.atan2(this.dir[i][1], this.dir[i][0]);
        part(floor, BOX, planks[i % 3], [x, y, -0.35 + (i % 2) * 0.02], [1.6, WALK, 0.7]).rotation.z = turn;
        for (const side of [1, -1]) {
          if (side === this.plan.liftSide && Math.abs(((i - this.lift + this.n * 1.5) % this.n) - this.n / 2) * 1.25 < LIFT_HALF) continue;   // gate
          const ex = x + ox * side * (HALF + 0.25), ey = y + oy * side * (HALF + 0.25);
          part(wall, BOX, dark, [ex, ey, 0.1], [1.7, 0.6, 0.9]).rotation.z = turn;
          if (i % 2) part(wall, BOX, stone, [ex, ey, 0.75], [1.15, 0.62, 0.7]).rotation.z = turn;
        }
        if (this.plan.body) {
          const [thick, color] = this.plan.body;
          part(wall, BOX, rig.look(color(x, y, i), { grain: 0.35 }), [x, y, -DECK_Z / 2 - 0.3], [1.7, thick, DECK_Z - 0.6]).rotation.z = turn;
        }
        for (let k = 0; k < 3; k++) {
          const far = HALF + rand(-1, 4.5), r = rand(0.5, 1.3);
          part(heap, CLOD, k ? broken : dark, [x + ox * far + rand(-1, 1), y + oy * far + rand(-1, 1), 0.2], [r, r, r]).rotation.set(rand(0, 6), rand(0, 6), 0);
        }
      }
      rig.bake(`deck:${s}`);
      this.rigs.push({ rig, wall, heap });
    }
    this.show(false);
  }

  show(on) {
    for (const { rig } of this.rigs) rig.root.visible = on;
  }

  // how segment s looks with k (1 to 0) of its strength left
  wear(s, k) {
    const { rig, wall, heap } = this.rigs[s];
    rig.material.uniforms.dim.value = 0.45 + 0.55 * k;
    wall.visible = k > 0;
    heap.visible = k <= 0;
  }
}

// ------------------------------------------------------------------ the elevator

// A platform at the outer side of the wall-walk. A tank that drives onto it is taken to the other level; one waiting
// next to it calls it. A tank just carried has to drive off before it carries it again.
class Lift {
  constructor(scene, deck) {
    const i = deck.lift, [ox, oy] = this.out = deck.out[i].map(v => v * deck.plan.liftSide);
    this.gate = deck.pts[i];
    this.x = this.gate[0] + ox * (HALF + LIFT_HALF + 0.1);
    this.y = this.gate[1] + oy * (HALF + LIFT_HALF + 0.1);
    this.angle = Math.atan2(oy, ox);
    this.z = 0;
    this.to = 0;          // the level it is at or going to: 0 or DECK_Z
    this.wait = 0;
    this.call = 0;
    this.rides = 0;       // for the browser test
    const rig = this.rig = new Rig(scene), yellow = rig.look('#f2c218'), black = rig.look('#26262a');
    const steel = rig.look('#7d8792', { gloss: 0.4 }), plate = rig.look('#59616b', { grain: 0.15 }), green = rig.look('#57d977');
    const posts = pivot(rig.root, 0, 0, 0), p = this.platform = pivot(rig.root, 0, 0, 0);
    rig.root.position.set(this.x, this.y, 0);
    rig.root.rotation.z = this.angle;
    part(p, BOX, plate, [0, 0, 0], [LIFT_HALF * 2, LIFT_HALF * 2, 0.16]);
    for (let k = 0; k < 8; k++) {   // warning stripes round the edge
      for (const side of [-1, 1]) {
        const at = (k - 3.5) * LIFT_HALF / 4;
        part(p, BOX, k % 2 ? yellow : black, [at, side * (LIFT_HALF - 0.2), 0.08], [LIFT_HALF / 4, 0.4, 0.06]);
        part(p, BOX, k % 2 ? black : yellow, [side * (LIFT_HALF - 0.2), at, 0.08], [0.4, LIFT_HALF / 4, 0.06]);
      }
    }
    for (const s of [-1, 1]) {   // an arrow: in and up
      const a = part(p, BOX, green, [-0.35, s * 0.55, 0.1], [1.7, 0.4, 0.04]);
      a.rotation.z = -s * 0.75;
    }
    for (const [a, b] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      part(posts, DRUM, steel, [a * (LIFT_HALF + 0.25), b * (LIFT_HALF + 0.25), DECK_Z / 2], [0.22, 0.22, DECK_Z]);
    }
    rig.bake('lift');
    rig.root.visible = false;
    const inside = (x, y) => {
      const [u, v] = this.local(x, y);
      return LIFT_HALF - Math.max(Math.abs(u), Math.abs(v));
    };
    this.inside = inside;
    this.cage = new Shape(inside);
  }

  // (x, y) from the platform's middle: outward, and along the wall
  local(x, y) {
    const dx = x - this.x, dy = y - this.y, [ox, oy] = this.out;
    return [dx * ox + dy * oy, -dx * oy + dy * ox];
  }

  get moving() { return this.z !== this.to; }
  get up() { return !this.moving && this.to > 0; }

  // the way from the wall-walk onto the raised platform
  gateway(x, y) {
    const [u, v] = this.local(x, y), depth = HALF + LIFT_HALF + 0.1;
    return Math.max(this.inside(x, y), Math.min(2.3 - Math.abs(v), -u, u + depth));
  }

  reset() {
    this.z = this.to = this.wait = this.call = 0;
    this.platform.position.z = 0.1;
  }

  update(dt, tanks) {
    const aboard = tanks.filter(t => Math.abs(t.z - this.z) < 0.6 && this.inside(t.x, t.y) > 0.3);
    for (const t of tanks) if (!aboard.includes(t)) t.rode = false;
    if (this.moving) {
      const step = LIFT_SPEED * dt, d = this.to - this.z;
      this.z = Math.abs(d) <= step ? this.to : this.z + Math.sign(d) * step;
      for (const t of aboard) {
        t.z = this.z;
        t.riding = this.moving;
        t.rode = true;
      }
      if (!this.moving && aboard.length) {
        this.rides++;
        sound.gate();
      }
    } else {
      const fresh = aboard.filter(t => !t.rode);
      this.wait = fresh.length ? this.wait + dt : 0;
      // someone at the other level, close to where the platform would be
      const calling = tanks.some(t => !aboard.includes(t) && Math.abs(t.z - this.z) > 1 && Math.hypot(t.x - this.x, t.y - this.y) < LIFT_HALF + HALF + 2.5);
      this.call = calling ? this.call + dt : 0;
      if (this.wait > LIFT_WAIT || this.call > (aboard.length ? 4 : 0.3)) {
        this.to = this.z > 0 ? 0 : DECK_Z;
        this.wait = this.call = 0;
        for (const t of aboard) t.riding = true;
        sound.lift();
      }
    }
    this.platform.position.z = this.z + 0.1;
  }
}

// ------------------------------------------------------------------ the game

export class Castle extends Coop {
  constructor(game, coop) {
    super(game, coop);
    const B = game.map.buildings;
    this.parts = B.map((b, i) => (b.k === 'castle' ? i : -1)).filter(i => i >= 0);
    this.main = this.parts.reduce((m, i) => (m == null || B[i].o[0].length > B[m].o[0].length ? i : m), null);
    this.ok = this.main != null;
    this.walled = WHOLE ? this.parts : [this.main];   // the buildings under the wall-walk
    if (!this.ok) return;
    this.deck = new Deck(game.scene, this.plan);
    this.lift = new Lift(game.scene, this.deck);
    // where tanks can go: on the walk (and the platform while it is up), or on the ground but not in the shaft
    this.walkField = new Shape((x, y) => (this.lift.up ? Math.max(this.deck.at(x, y), this.lift.gateway(x, y)) : this.deck.at(x, y)));
    this.groundField = new Shape((x, y) => (this.lift.z > 0 ? Math.min(game.map.tank.at(x, y), -this.lift.inside(x, y)) : game.map.tank.at(x, y)));
    // the foot of the walls, every 2 m: what the monsters attack
    this.foot = this.buildFoot(this.walled.map(i => B[i].o[0]));
    this.rocks = [];
    this.traps = new Traps(game, this);
    this.deck.build();
    // a red glow along the top of each stretch of wall, lit while it is under attack
    this.alarm = Array.from({ length: SEGMENTS }, () => ({ t: 0, glows: [] }));
    this.foot.forEach((f, k) => {
      if (k % 2) return;
      const s = new THREE.Mesh(new THREE.PlaneGeometry(7, 7), new THREE.MeshBasicMaterial({ map: game.glow, transparent: true,
        depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending, color: new THREE.Color(1, 0.12, 0.05) }));
      s.position.set(f.x, f.y, CASTLE_H);
      s.renderOrder = 9;
      s.visible = false;
      game.scene.add(s);
      this.alarm[f.segment].glows.push(s);
    });
    // what a hidden monster's outline is drawn with
    this.ghostRing = new THREE.MeshBasicMaterial({ color: 0xff3020, transparent: true, opacity: 0.85, depthWrite: false,
                                                   depthFunc: THREE.GreaterDepth });
    this.ghostFill = new THREE.MeshBasicMaterial({ map: game.glow, color: 0xff3020, transparent: true, opacity: 0.5, depthWrite: false,
                                                   depthFunc: THREE.GreaterDepth, blending: THREE.AdditiveBlending });
    this.ghostGeo = [new THREE.RingGeometry(0.82, 1, 32), new THREE.PlaneGeometry(2.6, 2.6)];
  }

  get plan() { return PLAN; }

  // the shorter screen side, metres
  get view() { return CASTLE_VIEW; }

  buildFoot(rings) {
    const foot = [], open = (x, y) => [0, 1, 2, 3, 4, 5, 6, 7].some(q => this.game.reachable(x + Math.cos(q * 0.785) * 4, y + Math.sin(q * 0.785) * 4));
    for (const ring of rings) {
      for (let k = 0; k < ring.length - 1; k++) {
        const [a, b] = [ring[k], ring[k + 1]], len = Math.hypot(b[0] - a[0], b[1] - a[1]), m = Math.max(1, Math.round(len / 2));
        for (let j = 0; j < m; j++) {
          const x = a[0] + (b[0] - a[0]) * (j + 0.5) / m, y = a[1] + (b[1] - a[1]) * (j + 0.5) / m;
          if (rings.length > 1 && !open(x, y)) continue;   // between two buildings
          foot.push({ x, y, r: 0.9, wall: true, segment: this.deck.segment(this.deck.nearest(x, y)) });
        }
      }
    }
    return foot;
  }

  reset() {
    super.reset();
    for (const r of this.rocks || []) this.dropRock(r);
    this.rocks = [];
    this.traps?.clear();
    for (const a of this.alarm || []) {
      a.t = 0;
      for (const s of a.glows) s.visible = false;
    }
    this.wave = 0;
    this.timer = 0;
    this.queue = [];
    this.walls = Array(SEGMENTS).fill(SEGMENT_HP);
    this.waveTime = 0;
    this.boss = null;         // the wave's boss while it lives
    this.bossNews = null;     // { kind, time }: the last one to arrive, for the HUD's banner
  }

  // the boss of wave n
  bossOf(n) { return BOSSES[(n - 1) % BOSSES.length]; }

  get playing() { return this.state === 'prepare' || this.state === 'wave'; }
  get strength() { return this.walls.reduce((a, b) => a + b, 0) / (SEGMENTS * SEGMENT_HP); }
  centre() { return CENTRE; }

  // where the camera looks and how much it shows: it stands still here (townwall.js follows the tanks)
  look() { return [...this.centre(), this.view]; }
  get still() { return true; }

  // the ground the game is played on, in metres: the whole screen, where the camera stands still
  bounds() {
    const [hw, hh] = this.game.halfView(this.view), [cx, cy] = this.centre();
    return [cx - hw, cy - hh, cx + hw, cy + hh];
  }

  // areas the castle takes up, open to shells in this mode (refreshArea)
  areas() {
    if (this.state === 'off' || !this.active) return [];
    return this.parts.map(i => ({ kind: 'open', pts: this.game.map.buildings[i].o[0] }));
  }

  // areas opened or closed for tanks and monsters on the ground (refreshArea): the courtyard, which has a way in but is no
  // place to get at the walls from, so monsters wandered in and stayed there; townwall.js: the gate and breaches
  ground() { return this.active ? this.walled.flatMap(i => this.game.map.buildings[i].i.map(pts => ({ kind: 'block', pts }))) : []; }

  // the fields around the castle again, after it changed
  refresh() {
    const all = this.walled.map(i => this.game.destruction.footprint(i));
    this.game.refreshArea([0, 1, 2, 3].map(k => Math[k < 2 ? 'min' : 'max'](...all.map(f => f[k]))), { reach: false });
  }

  // ---------------------------------------------------------------- entering and leaving

  enter() {
    const g = this.game, first = !this.active;
    this.reset();
    this.state = 'lobby';
    this.active = true;
    g.weapons.clear();
    for (const i of this.parts) {
      g.destruction.restore(i);
      setBuildingHeight(g.world.city, i, CASTLE_H);
      setBuildingDamage(g.world.city, i, 0);
    }
    if (first) {
      this.refresh();
      g.drawOver(true);
    }
    this.deck.show(true);
    this.walls.forEach((_, s) => this.deck.wear(s, 1));
    this.lift.rig.root.visible = true;
    this.lift.reset();
    g.players.forEach((p, k) => {
      p.out = false;
      p.score = 0;
      p.free = {};
      p.desk = null;
      this.place(p, k);
    });
  }

  leave() {
    const g = this.game;
    this.reset();
    this.state = 'lobby';
    this.active = false;
    for (const i of this.parts) setBuildingHeight(g.world.city, i, buildingHeight(g.map.buildings[i], i, g.corrections.heights));
    this.refresh();
    g.drawOver(false);
    this.deck.show(false);
    this.lift.rig.root.visible = false;
    for (const p of g.players) {
      p.free = {};
      p.desk = null;
    }
  }

  // player k's tank: on the ground by the elevator, or up on the walls during a wave
  place(p, k) {
    const g = this.game, up = this.state === 'wave';
    if (p.tank) p.tank.remove(g.scene);
    let x, y, a;
    if (up) {
      const i = (this.deck.lift + 6 + k * 4) % this.deck.n;
      [x, y] = this.deck.pts[i];
      a = Math.atan2(this.deck.out[i][1], this.deck.out[i][0]);
    } else {
      const { out: [ox, oy], x: lx, y: ly, angle } = this.lift, far = LIFT_HALF + 4 + Math.floor(k / 3) * 4, side = ((k % 3) - 1) * 4;
      x = lx + ox * far - oy * side;
      y = ly + oy * far + ox * side;
      [x, y] = g.map.tank.collideCircle(x, y, g.tankR);
      a = angle;
    }
    p.tank = g.newTank(p, x, y, a, COOP_HP);
    p.tank.z = up ? DECK_Z : 0;
  }

  join(p) {
    p.free = { mina: this.playing ? FREE_MINES : 0, past: this.playing ? FREE_TRAPS : 0 };
    if (this.playing && this.outPads.has(p.padId)) {
      p.out = true;
      p.respawn = Infinity;
    } else {
      this.place(p, this.game.players.length - 1);
    }
  }

  // the field a tank moves on
  fieldFor(t) {
    return t.riding ? this.lift.cage : t.z > 0 ? this.walkField : this.groundField;
  }

  // the point at ground level that shows at the same place on screen as (x, y) at height z
  below(x, y, z) {
    const cam = this.game.camera.position, k = (cam.z - Z.bullet) / (cam.z - z);
    return [cam.x + (x - cam.x) * k, cam.y + (y - cam.y) * k];
  }

  // ---------------------------------------------------------------- phases

  start() {
    if (!this.game.players.length) return;
    this.enter();
    this.prepare();
    sound.join();
  }

  prepare() {
    const g = this.game;
    this.state = 'prepare';
    this.timer = this.wave ? PREPARE : PREPARE_FIRST;
    this.wave++;
    this.outPads.clear();
    g.players.forEach((p, k) => {
      p.free = { ...p.free, mina: FREE_MINES, past: FREE_TRAPS };
      p.flown = false;   // the plane: once a wave
      if (p.out || !p.tank || !p.tank.alive) {   // destroyed in the last wave: in again
        p.out = false;
        this.place(p, k);
      }
      p.tank.hp = p.tank.maxHp;
    });
    if (this.wave > 1) g.deeds.wave(this.wave - 1);
    if (this.wave > 1) {   // standing walls are patched up; fallen ones stay down
      this.walls = this.walls.map(h => this.mend(h));
      this.walls.forEach((_, s) => this.worn(s));
      for (const p of g.players) if (!p.padId.startsWith('demo')) g.bank.earn(p.name, WAVE_COINS);
      sound.good();
    }
  }

  mend(h) { return h > 0 ? Math.min(SEGMENT_HP, h + PREPARE_HEAL) : 0; }

  // Start: from preparing straight to the wave
  startWave() {
    if (this.state !== 'prepare') return;
    const n = this.wave, more = this.game.players.length - 1, q = [];
    const add = (kind, k) => { for (let i = 0; i < Math.floor(k); i++) q.push(kind); };
    add('zombie', 7 + 4 * n + 3 * more);
    if (n >= 2) add('thrower', 1 + n * 0.8 + more * 0.5);
    if (n >= 2) add('bunny', n + more);
    if (n >= 3) add('spider', (n - 1) / 2 + more * 0.3);
    if (n >= 4) add('dino', (n - 2) / 2);
    if (n >= 3) add('hermit', n / 2 + more * 0.5);   // more of the big ones as the waves go on
    if (n >= 5) add('santa', (n - 3) / 2 + more * 0.4);
    if (n >= 2) add('beetle', n / 3);
    if (n >= 3) add('snake', n / 3);
    if (n >= 4) add('yeti', (n - 1) / 3);
    if (more && n >= 2) add('mosquito', (n + more) / 3);   // (somebody else has to shoot it off)
    for (let i = q.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [q[i], q[j]] = [q[j], q[i]];
    }
    q.splice(Math.round(q.length * (1 - BOSS_AT)), 0, `boss:${this.bossOf(n)}`);   // the queue is taken from its end
    this.queue = q;
    this.waveSize = q.length;
    this.state = 'wave';
    this.waveTime = 0;
    this.spawnTimer = 0;
    sound.roar();
  }

  update(dt) {
    const g = this.game;
    if (this.state === 'over') {
      this.updateZombies(dt);
      return;
    }
    const tanks = g.players.map(p => p.tank).filter(t => t && t.alive);
    this.lift.update(dt, tanks);
    if (this.state === 'lobby') return;
    this.clock += dt;
    if (this.state === 'prepare') {
      this.timer -= dt;
      if (this.timer <= 0) this.startWave();
    } else {
      this.waveTime += dt;
      this.spawnTimer -= dt;
      if (this.queue.length && this.spawnTimer <= 0) {
        this.spawnTimer = WAVE_SPAWN / this.waveSize;
        this.arrive(this.queue.pop());
      }
    }
    this.updateZombies(dt);
    this.traps.update(dt);
    this.updateRocks(dt);
    this.updateAlarm(dt);
    if (g.players.length && g.players.every(p => p.out)) this.finish();
    else if (this.state === 'wave' && !this.queue.length && !this.zombies.length) this.prepare();
  }

  finish() {
    this.state = 'over';
    sound.collapse();
  }

  // ---------------------------------------------------------------- monsters

  // where one with `room` metres to spare all round can come from: as far out as there is a clear way to the walls, off
  // screen if possible, in a random direction
  wayIn(room) {
    const g = this.game, [x0, y0, x1, y1] = this.bounds();
    let best = null, bestD = 0;
    for (let tries = 0; tries < 14; tries++) {
      const a = rand(0, Math.PI * 2), c = Math.cos(a), s = Math.sin(a);
      // along a ray from the middle: from the castle's outer wall outward while it is clear
      let r = 70;
      while (r > 25 && g.map.tank.at(CENTRE[0] + c * r, CENTRE[1] + s * r) > 0) r--;
      r += room + 1;
      let end = r;
      for (; end < 190; end++) {
        const x = CENTRE[0] + c * end, y = CENTRE[1] + s * end;
        if (end > r + 2 && (g.map.tank.at(x, y) < room || g.map.water.at(x, y) < 3)) break;
        if (x < x0 - 4 || x > x1 + 4 || y < y0 - 4 || y > y1 + 4) break;
      }
      end -= 1;
      if (end - r > bestD) { bestD = end - r; best = [CENTRE[0] + c * end, CENTRE[1] + s * end]; }
      if (bestD > 24 && tries > 2) break;
    }
    return best;
  }

  arrive(kind) {
    const boss = kind.startsWith('boss:');
    if (boss) kind = kind.slice(5);
    const g = this.game, [x0, y0, x1, y1] = this.bounds(), CENTRE = this.centre();
    const [x, y] = this.wayIn(kind === 'dino' || kind === 'santa' || kind === 'yeti' ? 2.4 : 1.2), z = this.addMonster(kind === 'thrower' ? 'zombie' : kind, x, y);
    if (kind === 'thrower') {
      z.thrower = true;
      z.throw = rand(1, THROW_EVERY);
      z.hp++;
      z.mesh.scale.setScalar(1.3);
    }
    if (kind === 'dino') z.facing = Math.atan2(CENTRE[1] - y, CENTRE[0] - x);
    if (kind === 'sheep') Object.assign(z, { speed: SHEEP_WALK, walk: 0, angle: Math.atan2(CENTRE[1] - y, CENTRE[0] - x) });
    if (kind === 'alien') z.cool = Infinity;   // it squeezes the walls here instead of grabbing tanks
    if (boss) {   // a golden glow under it, and a banner
      z.boss = true;
      z.maxHp = z.hp;
      z.crown = this.glowSprite(9, Z.shadow + 0.02);
      z.crown.material.color.setRGB(1, 0.75, 0.15);
      this.boss = z;
      this.bossNews = { kind, time: g.time };
      sound.roar();
    }
    if (x > x0 && x < x1 && y > y0 && y < y1) g.burst(x, y, 10, [110, 84, 56], 6, 0.6, 1.8);   // out of the ground
    return z;
  }

  tooFar() { return false; }

  // spiders climb up to the tanks; the rest go for the nearest wall still standing, or a tank on the ground near them
  quarry(z, tanks) {
    let target = null, best = Infinity;
    for (const t of tanks) {
      if (z.kind !== 'spider' && t.z > 0) continue;
      const d = Math.hypot(t.x - z.x, t.y - z.y);
      if (d < best && (z.kind === 'spider' || d < 16)) { best = d; target = t; }
    }
    // a tower near it (one up on the walls only for a spider), unless a tank is nearer
    const tower = this.traps.towerNear(z.x, z.y, z.kind === 'spider' ? Math.min(best, TOWER_LURE * 2) : Math.min(best, TOWER_LURE),
                                       t => z.kind === 'spider' || z.kind === 'alien' || !(t.z > 0));
    if (tower) return [tower, Math.hypot(tower.x - z.x, tower.y - z.y)];
    if (target) return [target, best];
    const waits = z.kind === 'hermit' || z.kind === 'alien';   // shoots from where it stands, squeezes from above
    if (!z.aim || this.walls[z.aim.segment] <= 0 || this.clock > z.aimed) {
      z.aimed = this.clock + rand(0.6, 1.2);
      let bd = Infinity;
      z.aim = null;
      for (const f of this.foot) {
        if (this.walls[f.segment] <= 0) continue;
        // the nearest; one that found others standing there picks a spot of its own near it
        const d = Math.hypot(f.x - z.x, f.y - z.y) + (z.crowded ? ((f.x * 7 + f.y * 13 + z.crowded * 31) % 10) * 1.2 : 0);
        if (d < bd) { bd = d; z.aim = f; }
      }
      if (!z.aim) return [null, 0];
      const shut = z.lost >= SHUT_IN;   // it walks about, but there is no way out (among houses)
      if (shut || (z.was && z.kind !== 'spider' && !waits && Math.hypot(z.x - z.was[0], z.y - z.was[1]) < 3 && bd > 5)) {
        if (shut || this.clock - z.was[2] > STUCK_TIME) {   // never got here: somewhere else
          z.dead = true;
          this.queue.push(z.boss ? `boss:${z.kind}` : z.thrower ? 'thrower' : z.kind);
        }
      } else {
        z.was = [z.x, z.y, this.clock];
      }
    }
    const d = Math.hypot(z.aim.x - z.x, z.aim.y - z.y);
    // pressed against the wall near it counts as there
    const there = d < 4 && this.game.map.tank.at(z.x, z.y) < z.r + 0.35;
    return [z.aim, there ? 0 : d];
  }

  biteTarget(z, target, n = 1) {
    if (target.tower) return this.traps.hurt(target, n);
    if (!target.wall) return super.biteTarget(z, target, n);
    this.hitWall(target.segment, 1);
    this.game.burst(target.x, target.y, 4, [190, 175, 150], 5, 0.4, 1.2);
  }

  updateZombies(dt) {
    const g = this.game;
    super.updateZombies(dt);
    if (this.boss && this.boss.dead) this.boss = null;
    for (const z of this.zombies) {
      if (z.crown) z.crown.position.set(z.x, z.y, Z.shadow + 0.02 + (z.kind === 'spider' ? z.ground || 0 : 0));
    }
    const tanks = g.targets().filter(o => o.player);
    this.updateGhosts();
    for (const z of this.zombies) {   // whoever is right at a tower hits it (zombies bite it in Coop.updateZombies)
      if (z.dead || z.stop > 0 || z.taunt > 0 || z.under || z.bite > 0 || z.kind === 'sheep' || z.kind === 'worm' || z.flies || z.held || z.air || (z.kind === 'snake' && z.prey)) continue;
      const reach = z.kind === 'alien' ? 9 : z.r + 0.8, high = z.kind === 'spider' || z.kind === 'alien';
      const t = this.traps.towerNear(z.x, z.y, reach, t => high || !(t.z > 0));
      if (!t) continue;
      const [every, n] = TOWER_BLOW[z.kind] || [1, 1];
      z.bite = every;
      if (z.kind === 'santa') z.arms = 1;
      this.traps.hurt(t, n);
      (n > 1 ? sound.thud : sound.splatSmall)();
    }
    for (const z of this.zombies) {
      if (z.dead || z.stop > 0 || z.taunt > 0 || z.held || z.air || this.state === 'over') continue;
      if (z.thrower) {
        z.throw -= dt;
        if (z.throw > 0) continue;
        const t = tanks.filter(t => Math.hypot(t.x - z.x, t.y - z.y) < THROW_RANGE)[0];
        if (!t) continue;
        z.throw = THROW_EVERY * rand(0.8, 1.2);
        this.throwRock(z, t);
      } else if (z.kind === 'santa' && z.state === 'chase' && z.bite <= 0 && z.aim && Math.hypot(z.aim.x - z.x, z.aim.y - z.y) < z.r + 2.5) {
        z.bite = SANTA_SLAM;   // pounding the wall with both fists
        z.arms = 1;
        this.hitWall(z.aim.segment, 2);
        g.burst(z.aim.x, z.aim.y, 8, [190, 175, 150], 6, 0.5, 1.6);
        sound.thud();
      } else if (z.kind === 'alien' && z.bite <= 0 && z.aim && Math.hypot(z.aim.x - z.x, z.aim.y - z.y) < 9) {
        z.bite = ALIEN_SQUEEZE_WALL;   // tentacles round the battlements
        this.hitWall(z.aim.segment, 1);
        sound.slurp();
      } else if (z.kind === 'dino' && z.state === 'stalk' && z.bite <= 0 && z.aim && Math.hypot(z.aim.x - z.x, z.aim.y - z.y) < z.r + 2.5) {
        z.bite = WALL_BITE;
        this.hitWall(z.aim.segment, 2);
      }
    }
  }

  ballHits(b) {
    const t = this.traps.towerNear(b.x, b.y, b.r + 0.8, t => !(t.z > 0)), f = this.nearFoot(b.x, b.y, b.r + 1.2);
    if (t) this.traps.hurt(t, BALL_BLOW);
    else if (f) this.hitWall(f.segment, BALL_BLOW);
    return !!(t || f);
  }

  // room for a charge: at a wall, up to its foot
  clearRun(z, t) {
    if (!t.wall) return super.clearRun(z, t);
    const f = this.game.map.tank, d = Math.hypot(t.x - z.x, t.y - z.y);
    for (let k = 2; k < d - 4; k += 1.5) if (f.at(z.x + (t.x - z.x) * k / d, z.y + (t.y - z.y) * k / d) < z.r * 0.8) return false;
    return true;
  }

  ram(x, y, n) {
    const f = this.nearFoot(x, y, 4);
    if (f) this.hitWall(f.segment, n * 2);
    else super.ram(x, y, n);
  }

  blast(z, reach, damage, by) {
    super.blast(z, reach, damage, by);
    this.traps.blast(z.x, z.y, reach, damage * 2);
    const f = this.nearFoot(z.x, z.y, reach);
    if (f) this.hitWall(f.segment, damage * 2);
  }

  // a sheep trots to the nearest wall and goes off at its foot (or at a tank on the ground near it)
  updateSheep(z, dt, tanks) {
    const ground = tanks.filter(t => !(t.z > 0));
    if (!z.fuse) {
      const [aim, d] = this.quarry(z, ground);
      if (aim && d > z.r + 1.6) {
        this.walk(z, dt, aim);
        z.face = 0;
      } else if (aim) {
        z.fuse = 1e-3;
        sound.baa();
      }
    }
    super.updateSheep(z, dt, ground);
  }

  // a worm with nothing to feel heads under the nearest wall still standing, and bursts up at its foot
  updateWorm(z, dt, tanks) {
    if (z.state === 'under' && !z.goal) {
      const f = this.nearFoot(z.x, z.y, Infinity);
      if (f) z.goal = [f.x, f.y];
    }
    super.updateWorm(z, dt, tanks.filter(t => !(t.z > 0)));
  }

  erupt(z) {
    super.erupt(z);
    const f = this.nearFoot(z.x, z.y, 6);
    if (f) this.hitWall(f.segment, WORM_WALL);
    this.traps.blast(z.x, z.y, 4, WORM_WALL);
  }

  get hermitRange() { return HERMIT_REACH; }

  // a hermit shoots at the nearest tank in reach, up on the walls too, wherever it is going
  laserTarget(z) {
    let best = null, far = Infinity;
    for (const p of this.game.players) {
      const t = p.tank;
      if (!t || !t.alive || t.sinking) continue;
      const d = Math.hypot(t.x - z.x, t.y - z.y);
      if (d < far) { far = d; best = t; }
    }
    return [best, far];
  }

  nearFoot(x, y, reach) {
    let best = null;
    for (const f of this.foot) {
      const d = Math.hypot(f.x - x, f.y - y);
      if (d < reach && this.walls[f.segment] > 0) { reach = d; best = f; }
    }
    return best;
  }

  groundAt(x, y) {
    if (this.deck.at(x, y) > 0) return DECK_Z;
    if (!this.parts.some(i => pointInPolygon(x, y, this.game.map.buildings[i].o[0]))) return super.groundAt(x, y);
    return this.courtyard(x, y) ? 0 : CASTLE_H;
  }

  courtyard(x, y) {
    return this.walled.some(i => this.game.map.buildings[i].i.some(r => pointInPolygon(x, y, r)));
  }

  // ---------------------------------------------------------------- walls

  hitWall(s, n) {
    if (this.state !== 'wave' || this.walls[s] <= 0) return;
    const g = this.game;
    this.walls[s] = Math.max(0, this.walls[s] - n);
    g.deeds.wallHit = true;
    this.alarm[s].t = ALARM_TIME;
    this.worn(s);
    if (this.walls[s] > 0) return;
    sound.collapse();
    g.cam.shake = Math.max(g.cam.shake || 0, 0.5);
    for (const f of this.foot) if (f.segment === s) g.burst(f.x, f.y, 5, [170, 160, 140], 9, 0.9, 3);
    this.fallen(s);
  }

  // stretch s has just come down
  fallen() {
    if (this.walls.every(h => h <= 0)) this.ruin();
  }

  // the stretches of wall under attack glow red, pulsing, fading out ALARM_TIME after the last hit
  updateAlarm(dt) {
    for (const a of this.alarm) {
      a.t = Math.max(0, a.t - dt);
      const on = a.t > 0;
      for (const s of a.glows) {
        s.visible = on;
        if (on) s.material.opacity = Math.min(1, a.t) * (0.6 + 0.4 * Math.sin(this.clock * 14));
      }
    }
  }

  // an outline of each monster where something taller hides it (the castle, the walls): drawn only where it is
  // behind what is already there (GreaterDepth), at GHOST_Z, so the monster's own body never covers it. A zombie's
  // is its own picture in red; a bigger monster's a red ring with a glow, its size
  updateGhosts() {
    for (const z of this.zombies) {
      if (z.dead || z.falling) continue;
      if (!z.ghost) {
        if (z.kind === 'zombie') {
          z.ghost = new THREE.Mesh(new THREE.PlaneGeometry(3.3, 3.3), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.75,
            depthWrite: false, depthFunc: THREE.GreaterDepth, color: new THREE.Color(1, 0.2, 0.12) }));
        } else {
          z.ghost = new THREE.Group();
          for (const [geo, mat] of [[this.ghostGeo[0], this.ghostRing], [this.ghostGeo[1], this.ghostFill]]) {
            const m = new THREE.Mesh(geo, mat);
            m.renderOrder = 8;
            z.ghost.add(m);
          }
        }
        z.ghost.renderOrder = 8;
        this.game.scene.add(z.ghost);
      }
      const up = z.ground > HEAP_MAX || z.under || z.flies;   // on the walls or a roof, seen anyway; under the ground, not at all
      z.ghost.visible = !up && !(z.taunt > 0) && !!(z.mesh || z.rig);
      if (z.kind === 'zombie') {
        z.ghost.position.set(z.x, z.y, Z.body + 0.1);
        z.ghost.rotation.z = z.angle;
        if (z.mesh) z.ghost.material.map = z.mesh.material.map;
      } else {
        z.ghost.position.set(z.x, z.y, GHOST_Z);
        z.ghost.scale.setScalar(z.r * 1.5 + 0.8);
      }
    }
    this.ghostFill.opacity = 0.4 + 0.2 * Math.sin(this.clock * 8);
  }

  worn(s) {
    this.deck.wear(s, this.walls[s] / SEGMENT_HP);
    for (const i of this.parts) setBuildingDamage(this.game.world.city, i, 1 - this.strength);
  }

  // the last wall is down: the whole castle comes down with everyone on it
  ruin() {
    const g = this.game;
    this.finish();
    this.deck.show(false);
    this.lift.rig.root.visible = false;
    for (const i of this.parts) {
      g.destruction.collapse(i);
      g.destruction.state[i].h0 = CASTLE_H;
    }
    for (const p of g.players) if (p.tank && p.tank.alive && p.tank.z > 0) g.killTank(p.tank);
  }

  // ---------------------------------------------------------------- thrown rocks

  throwRock(z, t) {
    const g = this.game, rig = new Rig(g.scene), grey = rig.look('#8d8a84', { grain: 0.4 });
    const rock = part(rig.root, CLOD, grey, [0, 0, 0], [0.7, 0.6, 0.55]);
    rig.bake('rock');
    const mark = new THREE.Mesh(new THREE.RingGeometry(THROW_HIT - 0.35, THROW_HIT, 24),
      new THREE.MeshBasicMaterial({ color: 0xff4a2a, transparent: true, opacity: 0.8, depthWrite: false }));
    mark.position.set(t.x, t.y, t.z + 0.2);
    mark.renderOrder = 5;
    g.scene.add(mark);
    this.rocks.push({ x0: z.x, y0: z.y, x: t.x, y: t.y, z: t.z, t: 0, rig, rock, mark, by: z });
  }

  updateRocks(dt) {
    const g = this.game;
    for (const r of this.rocks) {
      r.t += dt / THROW_FLIGHT;
      const k = Math.min(1, r.t);
      r.rig.root.position.set(r.x0 + (r.x - r.x0) * k, r.y0 + (r.y - r.y0) * k, 1.5 + (r.z + 0.5 - 1.5) * k + 14 * Math.sin(Math.PI * k));
      r.rig.root.rotation.set(k * 9, k * 6, 0);
      if (r.t < 1) continue;
      r.dead = true;
      g.burst(r.x, r.y, 10, [170, 165, 155], 7, 0.4, 1.5);
      sound.thud();
      for (const t of g.targets()) {
        if (t.player && Math.abs(t.z - r.z) < 3 && Math.hypot(t.x - r.x, t.y - r.y) < THROW_HIT) g.hitTank(t, r.by, 1);
      }
      this.dropRock(r);
    }
    this.rocks = this.rocks.filter(r => !r.dead);
  }

  dropRock(r) {
    r.rig.remove();
    this.game.scene.remove(r.mark);
    r.mark.geometry.dispose();
    r.mark.material.dispose();
  }
}
