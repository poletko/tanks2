// Tromostovje tanks: top-down local multiplayer on real maps: Ljubljana, and Želiv (CZ) with its surroundings (region.js).
// Tuning follows Tank Arena at 10 Arena pixels per metre (a tank is 4 m across).
import * as THREE from '../vendor/three.module.js';
import { fetchRetry } from './load.js';
import { loadCity } from './city.js';
import { Start } from './start.js';
import { REGION, switchRegion, keptMode } from './region.js';
import { loadMap, reachable, applyAreas, polygonBounds, pointInPolygon, GRID_RES } from './map.js';
import { Input, KB_MAPS } from './input.js';
import { TankModel } from './tankmodel.js';
import { makeTankTextures, makeGlowTexture, makeScorchTexture } from './sprites.js';
import { sound } from './audio.js';
import { buildWorld, buildingHeight, updateFieldTexture, Z } from './world.js';
import { Editor } from './editor.js';
import { loadTracks, Race, TrackMarks, Gates, LAPS, FINISH_WAIT, COUNTDOWN } from './race.js';
import { PowerUps, POWERUPS } from './powerups.js';
import { Destruction, SHAKE, SHAKE_TIME } from './destruction.js';
import { Bank } from './bank.js';
import { Quiz } from './quiz.js';
import { Weapons, HIGH_CLEAR } from './weapons.js';
import { iconTexture } from './icons.js';
import { ink } from './rig.js';
import { Coop, COOP_VIEW, COOP_HP, splatTexture } from './coop.js';
import { Castle, CASTLE_VIEW, CASTLE_H } from './castle.js';
import { settings, mapSize } from './settings.js';
import { PLAYER_COLORS, baseName } from './names.js';
export { PLAYER_COLORS };

const TANK_SCALE = 0.7;       // tanks are 30% smaller than Tank Arena's 4 m
const TANK_SIZE = 4 * TANK_SCALE;   // body sprite side, metres
const TANK_R = 1.5 * TANK_SCALE;
const TANK_SPEED = 24.375;    // m/s (Tank Arena's 15, +25%, +30%)
const TURN_SPEED = 7.0;       // rad/s
const SQUEAL_FROM = 0.3;      // tyres squeal above this share of top speed x share of top turn rate ...
const SQUEAL_RANGE = 0.3;     // ... at full volume this much above it
const TURRET_SPEED = 14.0;
const KB_TURRET_SPEED = 3.5;
const BULLET_SPEED = 48;
const BULLET_R = 0.4;
const BULLET_LIFE = 4.0;
const BULLET_BOUNCES = 1;
const FIRE_COOLDOWN = 0.35;
export const AMMO_MAX = 15;   // shells a tank carries, and starts with (the user's wish; 12 in V2, 5 in the original)
const AMMO_TIME = 3.0;        // seconds to get one back
// Racing, whoever is behind the leader catches up: up to CATCHUP x the speed, turning and reloading, and a
// truer gun (the leader's shells stray up to SPREAD radians), scaling from CATCHUP_FROM to CATCHUP_FULL
// metres behind. That keeps the pack together.
const CATCHUP = 2.0;
const CATCHUP_FROM = 15;
const CATCHUP_FULL = 200;
const SPREAD = 0.1;
const TURBO_TIME = 3.0;       // power-ups
const TURBO_SPEED = 1.5;
const MAX_SPEED = 2.2;        // speed multiplier never over this, catch-up and turbo together
const SHIELD_TIME = 5.0;
const TRIPLE_SHOTS = 3;
const TRIPLE_ANGLE = 0.16;
const TANK_HP = 3;
const HIT_INVULN = 1.0;
const RESPAWN_TIME = 3.0;
const RACE_RESPAWN_TIME = 1.5;
const SINK_TIME = 1.0;        // seconds a tank takes to go under after driving into the river
const SPLASH_RESPAWN = 0.6;   // then this long until it is back on the bank
const VIEW_MIN = 120;         // shorter screen side in metres, close up
const VIEW_MAX = 220;         // furthest the shared camera zooms out (tanks still ~15 px on a 1080p screen)
const VIEW_MARGIN = 30;       // room kept around the tanks
const SPAWN_CENTER = REGION.centre;   // region.js, in map metres
const SPAWN_RADIUS = 140;
const SPAWN_EDGE = 12;        // metres a tank coming back keeps from the screen edge
const ICON_SIZE = 2.6;        // metres, the selected special item's icon beside a tank (icons.js)
const SHADOW_OFFSET = [-0.35 * TANK_SCALE, 0.7 * TANK_SCALE];   // away from the sun (world.js)
const GHOST_Z = 2.2 * TANK_SCALE;   // above the tank, so only a building over it counts as in front
const WRECK_FLAT = 0.4;       // wrecks are squashed, so tanks can drive over them
const MAX_WRECKS = 24;
const MAX_RENDER_PIXELS = 2.4e6;   // drawing buffer cap, a bit over 1080p
const FOV = 40;
// V2: auto-aim, as in Tank Arena V3
const AUTO_AIM_MANUAL = 1.2;   // seconds a player's own turret movement keeps it off
const AUTO_AIM_LOOK = 0.12;    // seconds between looks for a better target
const AUTO_AIM_KEEP = 0.8;     // another enemy must be this much nearer (a ratio) before the turret changes its mind
const AUTO_AIM_RACE = 45;      // metres; elsewhere anything on screen
// seconds of play between breaks (quiz.js): settings.breakMinutes                // vertical field of view: how strongly walls lean out toward the screen edges

const angleDiff = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a));
function approachAngle(a, target, step) {
  const d = angleDiff(a, target);
  return Math.abs(d) <= step ? target : a + Math.sign(d) * step;
}
const rand = (a, b) => a + Math.random() * (b - a);

// one flat textured quad lying on the map (buildings hide it through the depth test)
function quad(w, h, map, opts = {}) {
  const mat = new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, ...opts });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
  return m;
}

// draw order of the transparent layers, bottom to top (ground and buildings are opaque and go first)
const L = { overlay: 1, marks: 1.5, treads: 2, scorch: 3, splat: 3.5, wreck: 4, shadow: 5, body: 6, turret: 7, ghost: 8, bullet: 9, fx: 10 };

class Pool {
  // instanced quads with a ring buffer (treads, scorches) or free slots (particles)
  constructor(scene, count, map, layer, z, blending, opacity = 1) {
    const mat = new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, blending, opacity });
    this.height = z;
    this.mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), mat, count);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.renderOrder = layer;
    this.mesh.frustumCulled = false;
    this.count = count;
    this.next = 0;
    this.m = new THREE.Matrix4();
    this.q = new THREE.Quaternion();
    this.z = new THREE.Vector3(0, 0, 1);
    this.zero = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < count; i++) this.mesh.setMatrixAt(i, this.zero);
    scene.add(this.mesh);
  }

  set(i, x, y, angle, sx, sy) {
    this.q.setFromAxisAngle(this.z, angle);
    this.m.compose(new THREE.Vector3(x, y, this.height), this.q, new THREE.Vector3(sx, sy, 1));
    this.mesh.setMatrixAt(i, this.m);
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  add(x, y, angle, sx, sy) {
    this.set(this.next, x, y, angle, sx, sy);
    this.next = (this.next + 1) % this.count;
  }
}

const MODES = ['battle', 'race', 'coop', 'castle'];

class Tank {
  constructor(game, player, x, y, angle, hp = TANK_HP) {
    this.player = player;
    this.x = x;
    this.y = y;
    this.angle = angle ?? Math.atan2(SPAWN_CENTER[1] - y, SPAWN_CENTER[0] - x);
    this.safe = [x, y];   // last spot firmly on land: where it comes back after falling into the river
    this.sinking = 0;
    this.z = 0;           // up on the castle walls (castle.js)
    this.turret = this.angle;
    this.hp = this.maxHp = hp;
    this.cooldown = 0;
    this.ammo = AMMO_MAX;
    this.reload = 0;
    this.turbo = 0;
    this.shield = 0;
    this.triple = 0;
    this.invuln = HIT_INVULN;
    this.flash = 0;
    this.tread = 0;
    this.treadPhase = 0;
    this.alive = true;
    this.r = TANK_R;      // for weapons.js, which treats tanks and zombies alike
    this.aim = null;      // mortar range while its button is held (weapons.js)
    this.game = game;
    const tex = player.tex;
    this.shadow = quad(TANK_SIZE, TANK_SIZE, tex.shadow, { opacity: 0.35 });
    this.model = new TankModel(game.scene, player.color, TANK_SCALE);
    this.kick = 0;        // the barrel's recoil, 1 just after a shot
    // seen through buildings (passages, or walls leaning over it near the screen edge) as a faint silhouette
    this.ghost = quad(TANK_SIZE, TANK_SIZE, tex.bodyWhite, { depthFunc: THREE.GreaterDepth, opacity: 0.45 });
    this.ghost.material.color.setRGB(...player.color.map(v => v / 255));
    this.ghost.renderOrder = L.ghost;
    // glow under a tank with a shield (cyan) or turbo (orange)
    this.aura = quad(TANK_SIZE * 2.2, TANK_SIZE * 2.2, game.glow, { blending: THREE.AdditiveBlending });
    this.aura.renderOrder = L.shadow;
    // the special item selected (weapons.js), beside the tank
    this.icon = quad(ICON_SIZE, ICON_SIZE, null);
    this.icon.renderOrder = L.fx;
    this.shadow.renderOrder = L.shadow;
    // V4: under a roof (game.roofed) the whole tank shows through, larger than life, in a ring of its colour
    const through = { depthTest: false };
    this.finder = new THREE.Group();
    this.finder.add(this.findRing = quad(1, 1, tex.finder, through), this.findDark = quad(1.3, 1.3, tex.shadow, { ...through, opacity: 0.85 }),
                    this.findBody = quad(1.12, 1.12, tex.body, through), this.findGun = new THREE.Group());
    for (const [w, h, col] of [[0.98, 0.3, 0x14141a], [0.86, 0.16, 0xffffff]]) {
      const m = quad(w, h, null, through);
      m.material.color.set(col);
      m.position.x = 0.3;
      this.findGun.add(m);
    }
    [this.findRing, this.findDark, this.findBody, ...this.findGun.children].forEach((m, k) => { m.renderOrder = L.ghost + 0.1 + k * 0.1; });
    this.finder.visible = false;
    game.scene.add(this.shadow, this.ghost, this.aura, this.icon, this.finder);
    this.sync();
  }

  sync() {
    const blink = this.invuln > 0 && Math.floor(this.invuln * 12) % 2 === 0 && !this.sinking;
    this.model.root.visible = !blink;
    // going under, nose first
    const k = this.sinking > 0 ? this.sinking / SINK_TIME : 1;
    const z = this.z;
    this.model.pose(this.x, this.y, this.angle, this.turret,
                    { k, kick: this.kick, rolled: this.treadPhase / TANK_SCALE, flash: this.flash > 0 });
    // lift: held up or thrown by a bad Santa (coop.js), drawn only; tumble: turning over through the air
    // (not `spin`: that is how fast the tank turns, for the tyre squeal)
    const lift = this.lift || 0;
    this.model.root.position.z += z + lift;
    if (this.tumble) this.model.root.rotateX(this.tumble);
    this.shadow.visible = this.ghost.visible = k === 1;
    const roofed = k === 1 && !lift && this.game.roofed(this);
    this.finder.visible = roofed;
    if (roofed) {
      const size = Math.max(TANK_SIZE, this.game.cam.view * 0.026), beat = 1 + 0.07 * Math.sin(this.game.time * 6);   // never tiny on the screen
      this.ghost.visible = false;
      this.finder.position.set(this.x, this.y, z + 1);
      for (const m of [this.findDark, this.findBody]) { m.scale.setScalar(size); m.rotation.z = this.angle; }
      this.findGun.scale.setScalar(size);
      this.findGun.rotation.z = this.turret;
      this.findRing.scale.setScalar(size * 2.5 * beat);
    }
    this.ghost.position.set(this.x, this.y, z + lift + GHOST_Z);
    this.ghost.rotation.z = this.angle;
    this.shadow.position.set(this.x + SHADOW_OFFSET[0] - lift * 0.3, this.y + SHADOW_OFFSET[1] + lift * 0.6, z + Z.shadow);
    this.shadow.rotation.z = this.angle;
    const glow = this.shield > 0 ? [0.3, 0.8, 1] : this.turbo > 0 ? [1, 0.55, 0.15] : null;
    this.aura.visible = !!glow && k === 1 && (this.shield > 1 || this.turbo > 0 || Math.floor(this.shield * 8) % 2 === 0);
    if (glow) this.aura.material.color.setRGB(...glow.map(v => v * 0.8));
    this.aura.position.set(this.x, this.y, z + Z.shadow);
    const item = this.game.weapons.selected(this.player);
    this.icon.visible = !!item && k === 1;
    if (item) {
      const map = iconTexture(item);
      if (this.icon.material.map !== map) {
        this.icon.material.map = map;
        this.icon.material.needsUpdate = true;
      }
      this.icon.position.set(this.x + TANK_SIZE * 0.75, this.y + TANK_SIZE * 0.75, z + Z.fx);
    }
  }

  silence() {
    this.engine?.stop();
    this.engine = null;
  }

  remove(scene) {
    this.silence();
    this.model.remove();
    scene.remove(this.shadow, this.ghost, this.aura, this.icon, this.finder);
    for (const m of [this.findRing, this.findDark, this.findBody, ...this.findGun.children]) { m.geometry.dispose(); m.material.dispose(); }
    if (this.aimMesh) scene.remove(this.aimMesh);
  }
}

class Player {
  constructor(padId, slot) {
    this.padId = padId;
    this.setSlot(slot);
    this.score = 0;
    this.item = null;     // selected special item (weapons.js)
    this.tank = null;
    this.respawn = 0;
    this.boost = 0;       // catch-up, 0 (leading) to 1 (CATCHUP_FULL metres behind)
    this.label = null;    // power-up just taken, shown on the player's chip: { text, time }
  }

  setSlot(slot) {
    this.slot = slot;
    const [color, name] = PLAYER_COLORS[slot];
    this.color = color;
    this.name = name;
    this.tex = makeTankTextures(color);
  }
}

export class Game {
  constructor(container, hud) {
    this.container = container;
    this.hud = hud;
    this.input = new Input();
    this.players = [];
    this.bullets = [];
    this.particles = [];
    this.wrecks = [];
    this.shots = 0;       // shells fired, for the browser test
    this.time = 0;        // simulated seconds
    this.fakePads = [];   // demo bots for testing (?demo=N)
    this.cam = { x: SPAWN_CENTER[0], y: SPAWN_CENTER[1], view: VIEW_MIN * 1.6, t: 0 };
    this.mode = 'battle';   // or 'race', 'coop', 'castle'
    this.tankR = TANK_R;
    this.bank = new Bank();
    this.quiz = null;       // the math break (quiz.js), while it is on
    this.quizClock = 0;     // seconds played since the last one
    this.dt = 0;
    this.paused = null;   // while the help is open: closes it
  }

  async start() {
    const km = mapSize();
    this.map = await (km === 1 && REGION.small ? loadMap(REGION.data) : loadCity(REGION.data, km));
    // the editor's corrections (tools/server.py saves them): areas opened or blocked, building heights
    this.corrections = this.map.city ? {} : await fetchRetry('data/corrections.json').then(r => (r.ok ? r.json() : {}), () => ({}));
    this.corrections.areas = this.corrections.areas || [];
    this.corrections.heights = this.corrections.heights || {};
    if (this.map.city) this.corrections = { areas: [], heights: {} };   // V4: tools/build_city.py has them built in
    for (const a of this.corrections.areas) applyAreas(this.map.tank, this.corrections.areas, polygonBounds(a.pts));
    this.updateReach();

    // V3: smooth edges for the drawn outlines (the drawing buffer is capped, see MAX_RENDER_PIXELS); ?smooth=0 for slow devices
    const renderer = this.renderer = new THREE.WebGLRenderer({ antialias: new URLSearchParams(location.search).get('smooth') !== '0' });
    renderer.setClearColor(0x1a1c18);
    this.container.appendChild(renderer.domElement);
    this.scene = new THREE.Scene();
    // looking straight down, with perspective so buildings lean out toward the screen edges
    this.camera = new THREE.PerspectiveCamera(FOV, 1, 5, 3000);
    this.world = await buildWorld(this.scene, this.map, renderer, this.corrections.heights);
    this.editor = new Editor(this);
    this.destruction = new Destruction(this);
    this.weapons = new Weapons(this);
    const shopBtn = document.getElementById('shopbtn');
    if (shopBtn) shopBtn.addEventListener('click', () => { shopBtn.blur(); this.openShop(); });
    this.coop = new Coop(this);
    this.castle = new Castle(this, this.coop);

    const glow = makeGlowTexture();
    this.treads = new Pool(this.scene, 6000, null, L.treads, Z.treads, THREE.NormalBlending, 0.12);
    this.treads.mesh.material.color.set(0x15120e);
    this.scorches = new Pool(this.scene, 80, makeScorchTexture(), L.scorch, Z.scorch, THREE.NormalBlending);
    this.splats = new Pool(this.scene, 120, splatTexture(), L.splat, Z.scorch, THREE.NormalBlending);
    this.fx = new Pool(this.scene, 500, glow, L.fx, Z.fx, THREE.AdditiveBlending);
    this.fx.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(500 * 3), 3);
    this.fxFree = [...Array(500).keys()];
    this.glow = glow;

    const params = new URLSearchParams(location.search);
    this.race = new Race(await loadTracks(this.map), +params.get('laps') || LAPS);
    // track markings go on the roof where a track runs through a building
    this.marks = new TrackMarks(this.scene, L.marks, (x, y) => {
      const i = this.destruction.buildingAt(x, y, 0);
      return i < 0 ? null : [i, buildingHeight(this.map.buildings[i], i, this.corrections.heights)];
    });
    this.gates = new Gates(this.scene, L.marks, glow);
    this.powerups = new PowerUps(this.scene, L.wreck, Z.wreck);
    addEventListener('keydown', e => this.onKey(e));
    this.starts = new Start(this, document.getElementById('starts'));   // V4.2: where a battle begins
    await this.starts.load();
    await this.whenThere([this.starts.at], () => { [this.cam.x, this.cam.y] = this.starts.at; });
    if (params.has('race') && this.race.tracks.length) {
      await this.whenThere(this.race.tracks[(+params.get('race') || 1) - 1]?.pts || [], () => { this.race.index = Math.max(0, (+params.get('race') || 1) - 1); this.setMode('race'); });
    } else if (params.has('coop') && this.race.tracks.length) {
      this.coop.fixed = true;
      await this.whenThere(this.race.tracks[(+params.get('coop') || 1) - 1]?.pts || [], () => { this.race.index = Math.max(0, (+params.get('coop') || 1) - 1); this.setMode('coop'); });
    } else if (params.has('castle')) {
      this.setMode('castle');
    } else {
      const mode = keptMode();   // V3.2: on with it after a switch of place
      if (mode) this.setMode(mode);
    }
    const demo = +params.get('demo') || 0;
    for (let i = 0; i < demo; i++) this.addDemoPlayer();
    if (demo && this.mode === 'race') this.startRace();

    addEventListener('resize', () => this.resize());
    this.resize();
    this.last = performance.now();
    this.frames = 0;
    this.fpsTime = 0;
    this.fps = 0;
    renderer.setAnimationLoop(now => this.frame(now));
    window.game = this;   // for debugging and the browser test
  }

  resize() {
    const w = innerWidth, h = innerHeight;
    // The orthophoto has 4 px per metre and a close view shows 60 m, so pixels beyond ~1080p add no detail.
    // Rendering 4K on integrated graphics dropped to 19 FPS with frames queueing up: visible controller lag.
    const ratio = Math.min(devicePixelRatio, 2, Math.sqrt(MAX_RENDER_PIXELS / (w * h)));
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(w, h);
    this.aspect = w / h;
  }

  // ------------------------------------------------------------------ players

  // the name this controller played as last time if it is free, else the first free one; after: the next free one
  freeSlot(padId, after = null) {
    const used = new Set(this.players.map(p => p.slot)), n = PLAYER_COLORS.length;
    if (after == null) {
      const last = PLAYER_COLORS.findIndex(([, name]) => baseName(name) === this.bank.padName(padId));
      if (last >= 0 && !used.has(last)) return last;
      return PLAYER_COLORS.findIndex((_, i) => !used.has(i));
    }
    for (let k = 1; k < n; k++) if (!used.has((after + k) % n)) return (after + k) % n;
    return -1;
  }

  // V3: names changed in the settings (names.js)
  renamed() {
    for (const p of this.players) p.name = PLAYER_COLORS[p.slot][1];
  }

  // in the race lobby the special button switches to the next free name (and colour)
  rename(p) {
    const slot = this.freeSlot(p.padId, p.slot);
    if (slot < 0) return;
    p.setSlot(slot);
    p.item = null;
    this.bank.setPadName(p.padId, p.name);
    const t = p.tank;
    if (t) {
      t.remove(this.scene);
      p.tank = new Tank(this, p, t.x, t.y, t.angle, t.maxHp);
    }
    sound.join();
  }

  join(padId) {
    const slot = this.freeSlot(padId);
    if (slot < 0) return;
    const p = new Player(padId, slot);
    if (!padId.startsWith('demo')) this.bank.setPadName(padId, p.name);
    this.players.push(p);
    this.race.reset(p);
    if (this.mode === 'race') {
      const [x, y, a] = this.race.gridSpot(this.players.length - 1, (x, y) => this.map.tank.at(x, y));
      p.tank = new Tank(this, p, x, y, a);
    } else if (this.mode === 'coop') {
      if (this.coop.state === 'play' && this.coop.outPads.has(padId)) {
        p.out = true;
        p.respawn = Infinity;
      } else {
        p.tank = this.newTank(p, ...this.coop.spawnSpot(this.players.length - 1), COOP_HP);
      }
    } else if (this.mode === 'castle') {
      this.castle.join(p);
    } else {
      if (this.players.length === 1) p.respawnAt = this.freeNear(...this.starts.at);   // V4.2: the first one right at the chosen place
      this.spawn(p);
    }
    sound.join();
  }

  leave(p) {
    if (p.tank) p.tank.remove(this.scene);
    this.players = this.players.filter(q => q !== p);
    if (this.mode === 'coop' && this.coop.state === 'play') {
      if (p.out) this.coop.outPads.add(p.padId);   // leaving and joining again doesn't bring a player back
      if (!this.players.length) this.newRoute(() => this.coop.enter());
    }
    if (this.mode === 'castle' && this.castle.playing) {
      if (p.out) this.castle.outPads.add(p.padId);
      if (!this.players.length) this.castle.enter();
    }
  }

  // the monsters of the mode being played (co-op or castle defence), or null
  get horde() {
    return this.mode === 'coop' ? this.coop : this.mode === 'castle' ? this.castle : null;
  }

  // castle defence: shells, sparks and flames show over the castle instead of behind its walls
  drawOver(on) {
    this.over = on;
    this.fx.mesh.material.depthTest = !on;
    this.weapons.drawOver(on);
  }

  addDemoPlayer() {
    const pad = { id: 'demo' + this.fakePads.length, move: [0, 0], aim: null, turretRot: 0, held: new Set(),
                  pressed: new Set(), connected: true, t: 0, rumble() {} };
    this.fakePads.push(pad);
    this.join(pad.id);
  }

  // somewhere on screen (around Tromostovje only if there is no room there), away from other tanks
  spawnPoint() {
    const others = this.players.filter(p => p.tank && p.tank.alive).map(p => p.tank);
    const [hw, hh] = this.halfView(this.cam.view);
    const home = this.map.city || !others.length ? [this.cam.x, this.cam.y] : SPAWN_CENTER;   // V4: wherever the game has got to
    let best = null, bestD = -1;
    for (let i = 0; i < 500; i++) {
      if (i === 300 && best) break;   // on screen, if not quite 30 m from everyone
      let x, y;
      if (i < 300) {
        x = this.cam.x + rand(-1, 1) * Math.max(0, hw - SPAWN_EDGE);
        y = this.cam.y + rand(-1, 1) * Math.max(0, hh - SPAWN_EDGE);
      } else {
        const a = rand(0, Math.PI * 2), r = Math.sqrt(Math.random()) * SPAWN_RADIUS;
        x = home[0] + Math.cos(a) * r;
        y = home[1] + Math.sin(a) * r;
      }
      if (!this.reachable(x, y) || this.map.tank.at(x, y) < TANK_R + 1.5) continue;
      const d = Math.min(1e9, ...others.map(t => Math.hypot(t.x - x, t.y - y)));
      if (d > 30) return [x, y];
      if (d > bestD) { bestD = d; best = [x, y]; }
    }
    return best || this.freeNear(...home) || SPAWN_CENTER;
  }

  spawn(p) {
    let spot = p.respawnAt;   // back on the bank after the river
    p.respawnAt = null;
    if (!spot && this.mode === 'battle' && p.diedAt) spot = this.backWhere(p);
    p.diedAt = null;
    if (this.mode === 'race' && p.tank) {
      const live = this.players.filter(q => q !== p && q.tank && q.tank.alive && !q.tank.sinking);
      spot = this.race.respawnSpot(p, live.filter(q => q.race.finished == null),
        (x, y) => live.some(q => Math.hypot(q.tank.x - x, q.tank.y - y) < TANK_R * 2));
    }
    if (this.mode === 'coop') {   // back from the river: on screen, and no free repair
      const [x0, y0, x1, y1] = this.coop.bounds(), m = TANK_R + 2;
      if (spot && (spot[0] < x0 + m || spot[0] > x1 - m || spot[1] < y0 + m || spot[1] > y1 - m)) spot = null;
      if (!spot) spot = this.coop.spawnSpot(this.players.indexOf(p));
    }
    const [x, y, angle] = spot || this.spawnPoint();
    p.tank = new Tank(this, p, x, y, angle, this.mode === 'coop' ? COOP_HP : TANK_HP);
    if (this.mode === 'coop' && p.keepHp) p.tank.hp = p.keepHp;
    p.keepHp = null;
  }

  newTank(p, x, y, angle, hp) {
    return new Tank(this, p, x, y, angle, hp);
  }

  // is (x, y) on ground tanks can get to from the city centre
  reachable(x, y) {
    if (this.map.city) return this.map.city.reachable(x, y);
    const n = this.map.tank.n, c = Math.floor(x / GRID_RES), r = Math.floor(y / GRID_RES);
    return c >= 0 && r >= 0 && c < n && r < n && !!this.reach[r * n + c];
  }

  // V4: is a building between tank t and the camera (it drives through a passage, or a tall house leans over it)
  roofed(t) {
    if (t.roofedAt != null && this.time - t.roofedAt < 0.1 && this.time >= t.roofedAt) return t.roofed;
    t.roofedAt = this.time;
    const H = this.halfView(this.cam.view)[1] / Math.tan(THREE.MathUtils.degToRad(FOV / 2)), dx = this.cam.x - t.x, dy = this.cam.y - t.y;
    const hidden = (x, y) => {
      for (let z = (t.z || 0) + 1.6; z < 90; z += Math.min(4, Math.max(1.5, H / Math.max(1, Math.hypot(dx, dy)) * 1.5))) {   // up the line of sight
        const px = x + dx * z / H, py = y + dy * z / H, i = this.destruction.buildingAt(px, py, 0, true);
        if (i >= 0 && this.roofOf(i) > z && !this.map.buildings[i].i.some(yard => pointInPolygon(px, py, yard))) return true;   // a yard is open
      }
      return false;
    };
    // most of it, not just a corner
    const r = TANK_R * 0.6;
    return (t.roofed = [[0, 0], [r, r], [r, -r], [-r, r], [-r, -r]].filter(([x, y]) => hidden(t.x + x, t.y + y)).length >= 3);
  }

  roofOf(i) {
    if (this.mode === 'castle' && this.castle.parts.includes(i)) return CASTLE_H;
    return buildingHeight(this.map.buildings[i], i, this.corrections.heights);
  }

  // V4: Bitka: where p was destroyed, or as near as there is room; null if the camera couldn't show that and the others
  backWhere(p) {
    const others = this.players.filter(q => q !== p && q.tank && q.tank.alive).map(q => q.tank);
    const spot = this.freeNear(...p.diedAt, others);
    if (!spot) return null;
    const xs = [spot[0], ...others.map(t => t.x)], ys = [spot[1], ...others.map(t => t.y)], [hw, hh] = this.halfView(VIEW_MAX), m = TANK_R + 4;
    return Math.max(...xs) - Math.min(...xs) > 2 * (hw - m) || Math.max(...ys) - Math.min(...ys) > 2 * (hh - m) ? null : spot;
  }

  // V4: the nearest open spot to (x, y) a tank can drive away from and not on top of the others, or null
  freeNear(x, y, others = []) {
    for (let r = 0; r < 240; r += 3) {
      for (let k = 0, n = Math.max(1, Math.ceil(r * 2)); k < n; k++) {
        const px = x + Math.cos(k / n * 6.283) * r, py = y + Math.sin(k / n * 6.283) * r;
        if (this.reachable(px, py) && this.map.tank.at(px, py) > TANK_R + 0.4 && this.map.water.at(px, py) > TANK_R + 0.6
            && others.every(t => Math.hypot(t.x - px, t.y - py) > 6)) return [px, py];
      }
    }
    return null;
  }

  // V4: fn at once if the city round these points is loaded (on the first map it always is), else when it is; the
  // game holds still meanwhile
  whenThere(points, fn) {
    const city = this.map.city;
    if (!city || city.has(points)) return fn();
    if (this.loading) return null;
    this.loading = true;
    return city.need(points).then(() => { this.loading = false; fn(); }, e => {
      this.loading = false;
      console.warn('mesto se ni naložilo', e);
    });
  }

  // V4: everyone to (x, y), from the overview (hud, main.js); in Bitka only
  travel(x, y) {
    if (this.mode !== 'battle' || this.quiz) return;
    const { lox, loy, hix, hiy } = this.map;
    const at = [Math.min(hix - 40, Math.max(lox + 40, x)), Math.min(hiy - 40, Math.max(loy + 40, y))];
    this.whenThere([at], () => {
      const [cx, cy] = this.freeNear(...at) || at;
      Object.assign(this.cam, { x: cx, y: cy, view: VIEW_MIN });
      for (const b of this.bullets) this.scene.remove(b.mesh);
      this.bullets = [];
      this.weapons.clear();
      for (const p of this.players) {
        const old = p.tank;
        if (old) old.remove(this.scene);
        p.tank = null;
        p.respawnAt = p.diedAt = null;
        this.spawn(p);
        if (old?.alive && !old.sinking) Object.assign(p.tank, { hp: old.hp, ammo: old.ammo });
      }
      this.updateCamera(0);
      sound.join();
    });
  }

  // ------------------------------------------------------------------ modes and races

  // V3.2: to the other place (region.js), only before a game: Bitka runs from the first player on
  changeRegion(key) {
    if (this.quiz || this.paused || this.loading || this.editor?.active || (this.mode === 'battle' ? this.players.length : this.running())) return;
    switchRegion(key, this.mode);
  }

  onKey(e) {
    if (this.editor?.active || this.loading) return;
    if (this.quiz) {   // typing an answer
      if (e.repeat) return;   // a held key doesn't use up tries
      if (e.code === 'Escape') {   // a way out, e.g. when a keyboard half joined by accident
        this.quiz = null;
        return;
      }
      const digit = /^(Digit|Numpad)(\d)$/.exec(e.code), padOf = p => this.livePad(p);
      if (digit) this.quiz.typeDigit(+digit[2], padOf);
      else if (e.code === 'Backspace') this.quiz.backspace(padOf);
      else if (e.code === 'Enter' || e.code === 'NumpadEnter') this.quiz.submitKeyboard(padOf);
      if (digit || e.code === 'Backspace' || e.code === 'Tab') e.preventDefault();
      return;
    }
    if (this.mode === 'castle' && this.castleKey(e)) return;
    if (e.code === 'Tab') {
      e.preventDefault();
      this.nextMode();   // not while a race or co-op game is on
    } else if (e.code === KB_MAPS.all.map && !e.repeat && !e.metaKey && !e.ctrlKey) {
      this.changeRegion();
    } else if (e.code === 'KeyM' && this.mode === 'battle') {
      this.openShop();
    } else if (this.mode === 'battle' && this.starts.free) {   // V4.2: the place it starts at
      const digit = /^(Digit|Numpad)([1-9])$/.exec(e.code);
      if (digit) { if (this.starts.places[+digit[2] - 1]) this.starts.choose(+digit[2] - 1); }
      else if (e.code === 'PageDown' || e.code === KB_MAPS.all.next) this.starts.choose(this.starts.index + 1);
      else if (e.code === 'PageUp' || e.code === KB_MAPS.all.prev) this.starts.choose(this.starts.index - 1);
    } else if (this.mode !== 'battle') {
      const digit = /^(Digit|Numpad)(\d)$/.exec(e.code);
      if (digit) this.selectTrack((+digit[2] + 9) % 10);
      else if (e.code === 'PageDown' || e.code === KB_MAPS.all.next) this.selectTrack(this.race.index + 1);
      else if (e.code === 'PageUp' || e.code === KB_MAPS.all.prev) this.selectTrack(this.race.index - 1);
      else if (e.code === 'KeyM') this.openShop();
      else if (e.code === 'Enter' || e.code === 'NumpadEnter') this.startOrAbort();   // the keyboard's Start
    }
  }

  // castle defence: M opens the left keyboard player's questions and shop, L the right one's (either, if there is only
  // one); while a panel is open digits and Enter answer in it, and in its shop a digit buys and Enter asks another
  // question. Returns true when the key was for a panel
  castleKey(e) {
    const kb = this.players.filter(p => ['kb1', 'kb2'].includes(this.pad(p)?.kind));
    if (e.code === 'KeyM' || e.code === 'KeyL') {
      const p = kb.length === 1 ? kb[0] : kb.find(p => this.pad(p).kind === (e.code === 'KeyM' ? 'kb1' : 'kb2'));
      if (p && !e.repeat) this.castle.toggleDesk(p);
      return true;
    }
    const open = kb.find(p => p.desk), padOf = p => this.livePad(p), digit = /^(Digit|Numpad)(\d)$/.exec(e.code);
    if (!open) return false;
    const slot = open.desk.slots[0];
    if (digit) { if (!e.repeat && !open.desk.shopKey(slot, +digit[2])) open.desk.typeDigit(+digit[2], padOf); }
    else if (e.code === 'Backspace') open.desk.backspace(padOf);
    else if (e.code === 'Enter' || e.code === 'NumpadEnter') {
      if (!e.repeat && !open.desk.shopKey(slot, null)) open.desk.submitKeyboard(padOf);
    }
    else if (e.code === 'Escape') open.desk = null;
    else return false;
    e.preventDefault();
    return true;
  }

  // buttons any controller may press, joined or not: Y mode, LB/RB track, Start starts or aborts a race or
  // co-op game (the only way to stop one), Back the shop
  handleMenu(pad) {
    const pr = pad.pressed;
    if (pr.has('y')) this.nextMode();
    if (pr.has('map')) this.changeRegion();
    if (this.mode === 'battle') {   // V4.2: the place it starts at
      if (pr.has('lb')) this.starts.choose(this.starts.index - 1);
      if (pr.has('rb')) this.starts.choose(this.starts.index + 1);
      return;
    }
    if (pr.has('lb')) this.selectTrack(this.race.index - 1);
    if (pr.has('rb')) this.selectTrack(this.race.index + 1);
    if (pr.has('start') && pad.kind !== 'kb1' && pad.kind !== 'kb2') this.startOrAbort();   // keyboards: Enter in onKey
    if (pr.has('back')) this.openShop(pad);   // between games only (shopAllowed)
  }

  // a race (countdown included) or co-op game going on: only Start (Enter) stops it
  running() {
    if (this.mode === 'race') return this.race.state === 'countdown' || this.race.state === 'racing';
    if (this.mode === 'castle') return this.castle.playing;
    return this.mode === 'coop' && this.coop.state === 'play';
  }

  startOrAbort() {
    const c = this.castle;
    if (this.mode === 'castle') {   // preparing: on with the wave; during one it stops the game (not by a late press)
      if (c.state === 'prepare') c.startWave();
      else if (!c.playing) c.start();
      else if (c.waveTime > 3) c.enter();
      return;
    }
    if (this.running()) this.abortRace();
    else if (this.mode === 'race') this.startRace();
    else this.startCoop();
  }

  // the math break and shop on request: any time but in the middle of a race or a co-op game
  shopAllowed() {
    if (this.mode === 'race') return this.race.state === 'lobby' || this.race.state === 'done';
    if (this.mode === 'coop') return this.coop.state !== 'play';
    return true;
  }

  openShop(pad = null) {
    if (this.mode === 'castle') {   // each player's own panel (castle.js); the button opens everyone's
      for (const p of this.players) if (!pad || p.padId === pad.id) this.castle.toggleDesk(p);
      return;
    }
    if (this.quiz || !this.shopAllowed()) return;
    this.openQuiz();
    if (this.quiz) this.quizClock = 0;
  }

  // Y or Tab: battle -> race -> co-op -> battle
  nextMode() {
    if (this.running()) return;
    const i = MODES.indexOf(this.mode);
    for (let k = 1; k <= MODES.length; k++) {
      const m = MODES[(i + k) % MODES.length];
      if (m === 'battle' || (m === 'castle' ? this.castle.ok : this.race.tracks.length)) return this.setMode(m);
    }
  }

  // co-op: a game in the lobby or after the end starts (again) from the start of the route
  startCoop() {
    if (this.mode !== 'coop' || this.coop.state === 'play' || !this.players.length) return;
    if (this.coop.state === 'over') return this.newRoute(() => this.beginCoop());   // V4: every game somewhere else
    this.beginCoop();
  }

  // V4: co-op at another place: `fn` once the city there is loaded
  newRoute(fn) {
    const k = this.coop.pickTrack();
    this.whenThere(this.race.tracks[k].pts, () => {
      this.race.index = k;
      this.coop.reroute();
      fn();
    });
  }

  beginCoop() {
    this.weapons.clear();
    this.coop.start();
    if (this.map.city || !this.coop.fixed) this.updateCamera(0);   // V4: at the start of the route at once: its edge pushes the tanks
  }

  setMode(mode) {
    if (this.loading) return;
    if (mode === 'coop' && this.mode !== 'coop' && this.race.tracks.length) {
      this.coop.chosen = false;
      return void this.newRoute(() => this.changeMode(mode));
    }
    const at = mode === 'castle' ? [this.castle.centre()] : mode === 'battle' ? (this.players.length ? [] : [this.starts.at]) : this.race.track?.pts || [];
    this.whenThere(at, () => this.changeMode(mode));
  }

  changeMode(mode) {
    if (mode === this.mode || (mode === 'castle' ? !this.castle.ok : mode !== 'battle' && !this.race.tracks.length)) return;
    const was = this.mode;
    this.mode = mode;
    this.weapons.clear();
    for (const b of this.bullets) this.scene.remove(b.mesh);
    this.bullets = [];
    for (const p of this.players) { p.boost = 0; p.diedAt = null; }
    this.destruction.restoreAll();   // every mode starts with the city whole
    this.race.state = 'lobby';
    this.showTrack(mode === 'race' ? this.race.track : null);
    if (mode === 'race') this.toGrid();
    if (was === 'coop' || was === 'castle') {   // everyone in again, with normal tanks
      this[was].leave();
      for (const p of this.players) {
        p.out = false;
        if (p.tank) p.tank.remove(this.scene);
        p.tank = null;
        if (mode === 'battle') this.spawn(p);
      }
      if (mode === 'race') this.toGrid();
    }
    if (mode === 'coop') this.coop.enter();
    if (mode === 'castle') this.castle.enter();
    sound.join();
  }

  selectTrack(i) {
    const r = this.race, n = r.tracks.length;
    if (this.loading) return;
    if (this.mode === 'coop' && n && this.coop.state !== 'play') {   // the co-op route
      const k = ((i % n) + n) % n;
      this.whenThere(r.tracks[k].pts, () => { r.index = k; this.coop.chosen = true; this.coop.reroute(); this.coop.enter(); });
      return;
    }
    if (this.mode !== 'race' || !n || (r.state !== 'lobby' && r.state !== 'done')) return;
    const k = ((i % n) + n) % n;
    this.whenThere(r.tracks[k].pts, () => {
      r.index = k;
      r.state = 'lobby';
      this.showTrack(r.track);
      this.toGrid();
    });
  }

  showTrack(track) {
    this.marks.show(track);
    this.gates.show(track);
    this.powerups.show(track, (x, y) => this.map.tank.at(x, y));
  }

  // everyone back behind the start line
  toGrid() {
    for (const b of this.bullets) this.scene.remove(b.mesh);
    this.bullets = [];
    this.weapons.clear();
    this.powerups.reset();
    this.players.forEach((p, k) => {
      if (p.tank) p.tank.remove(this.scene);
      this.race.reset(p);
      p.boost = 0;
      p.label = null;
      p.respawnAt = null;
      const [x, y, a] = this.race.gridSpot(k, (x, y) => this.map.tank.at(x, y));
      p.tank = new Tank(this, p, x, y, a);
    });
  }

  startRace() {
    const r = this.race;
    if (this.mode !== 'race' || !this.players.length || (r.state !== 'lobby' && r.state !== 'done')) return;
    this.toGrid();
    r.state = 'countdown';
    r.timer = COUNTDOWN;
    r.clock = 0;
    sound.join();
  }

  abortRace() {
    if (this.mode === 'coop' && this.coop.state !== 'lobby') {
      this.weapons.clear();
      this.newRoute(() => this.coop.enter());
      return;
    }
    if (this.mode === 'race' && this.race.state !== 'lobby') {
      this.race.state = 'lobby';
      this.toGrid();
    }
  }

  updateRace(dt) {
    const r = this.race;
    if (this.mode !== 'race') return;
    if (r.state === 'countdown') {
      const before = Math.ceil(r.timer);
      r.timer -= dt;
      if (Math.ceil(r.timer) !== before) sound.join();
      if (r.timer <= 0) {
        r.state = 'racing';
        r.clock = 0;
        r.finishTimer = null;
      }
    } else if (r.state === 'racing') {
      r.clock += dt;
      for (const p of this.players) {
        const before = p.race.next;
        const done = p.tank && p.tank.alive && !p.tank.sinking && r.progress(p, p.tank.x, p.tank.y);
        if (p.race.next !== before || done) this.gatePassed(p, r.track.checkpoints[before]);
        if (done) {
          p.race.place = this.players.filter(q => q.race.finished != null).length;
          if (p.race.place === 1) {
            p.score++;
            r.finishTimer = FINISH_WAIT;
          }
          sound.join();
        }
      }
      if (r.finishTimer != null) r.finishTimer -= dt;
      const allIn = this.players.every(p => p.race.finished != null);
      if (allIn || (r.finishTimer != null && r.finishTimer <= 0)) {
        r.state = 'done';
      }
      // catch-up: the further behind the leader, the bigger the boost
      const at = new Map(this.players.map(p => [p, p.tank ? r.metres(p, p.tank.x, p.tank.y) : 0]));
      const lead = Math.max(...at.values());
      for (const p of this.players) {
        const behind = lead - at.get(p);
        const goal = p.race.finished != null ? 0
          : Math.min(1, Math.max(0, (behind - CATCHUP_FROM) / (CATCHUP_FULL - CATCHUP_FROM)));
        p.boost += (goal - p.boost) * Math.min(1, dt * 2);
      }
    }
    if (r.state !== 'racing') for (const p of this.players) p.boost = 0;
    // each player's next checkpoint, lit in their colour
    const live = r.state === 'racing' || r.state === 'countdown';
    this.gates.update(live ? this.players.map(p => ({
      cp: p.race.finished == null ? r.track.checkpoints[p.race.next] : null, color: p.color })) : [], this.time);
    // standings: finished by time, the rest by distance covered
    const order = this.players.filter(p => p.race)
      .map(p => [p, p.tank ? r.distance(p, p.tank.x, p.tank.y) : -1e9]).sort((a, b) => b[1] - a[1]);
    order.forEach(([p], k) => { p.race.position = k + 1; });
  }

  // a checkpoint driven through: the gate flashes in the player's colour
  gatePassed(p, cp) {
    const g = this.gates.gate(cp);
    for (let k = -1; k <= 1; k += 0.25) this.burst(g.x + g.nx * g.half * k, g.y + g.ny * g.half * k, 1, p.color, 3, 0.45, 2.2);
    sound.gate();
  }

  pad(p) {
    return this.input.pads.get(p.padId) || this.fakePads.find(f => f.id === p.padId);
  }

  // a player's pad if it is still there (a controller can be unplugged)
  livePad(p) {
    const pad = this.pad(p);
    return pad && pad.connected !== false ? pad : null;
  }

  // ------------------------------------------------------------------ math break

  // every settings.breakMinutes of play, at the next calm moment: a race waits until it is over, battle and
  // co-op stop where they are
  checkQuiz(dt) {
    if (this.mode === 'castle') return;   // everyone has their own there
    if (!this.players.some(p => !p.padId.startsWith('demo'))) return;
    this.quizClock += dt;
    const racing = this.mode === 'race' && (this.race.state === 'countdown' || this.race.state === 'racing');
    if (this.quizClock >= settings.breakMinutes * 60 && !racing) {
      this.quizClock = 0;
      this.openQuiz();
    }
  }

  // everyone at a controller or keyboard (not demo bots) answers questions and shops
  openQuiz() {
    const people = this.players.filter(p => !p.padId.startsWith('demo'));
    if (!people.length) return;
    this.quiz = new Quiz(people, this.bank, { good: sound.good, bad: sound.bad, tick: sound.tick, buy: sound.buy });
  }

  updateQuiz(dt) {
    const padOf = p => this.livePad(p);
    this.quiz.update(dt, padOf);
    if (this.quiz.finished(padOf)) {
      this.quiz = null;
      sound.join();
    }
  }

  handleJoins() {
    this.input.pads.get('touch').joined = this.players.some(p => p.padId === 'touch');
    // a controller press doesn't count as a user gesture for audio in most browsers, but try anyway
    if (!sound.ready() && [...this.input.pads.values()].some(p => p.kind === 'pad' && p.pressed.size)) sound.unlock();
    const lobby = this.mode === 'race' && (this.race.state === 'lobby' || this.race.state === 'done');
    for (const pad of this.input.pads.values()) {
      const p = this.players.find(q => q.padId === pad.id);
      if (p && (p.desk || p.deskTime === this.time) && !pad.pressed.has('back')) continue;   // busy with their questions (castle.js)
      this.handleMenu(pad);
      if (!p && pad.pressed.has('a')) this.join(pad.id);
      else if (p && pad.pressed.has('b')) this.leave(p);
      else if (p && lobby && pad.pressed.has('special')) this.rename(p);
    }
  }

  updateDemoPads(dt) {
    for (const pad of this.fakePads) {
      if (this.mode === 'race') {   // follow the track a few metres ahead
        const p = this.players.find(q => q.padId === pad.id), t = p?.tank;
        if (!t || !t.alive) continue;
        const tr = this.race.track, n = tr.n;
        if (pad.tank !== t) {   // new tank (respawned): start from the track point it comes back at, not the
          pad.tank = t;         // nearest point, which may be the other way through a crossing
          pad.ti = p.race.at ?? null;
        }
        let bi = -1, best = 400;
        if (pad.ti != null) {
          for (let k = -3; k < 20; k++) {
            const i = (pad.ti + k + n) % n, d = (tr.pts[i][0] - t.x) ** 2 + (tr.pts[i][1] - t.y) ** 2;
            if (d < best) { best = d; bi = i; }
          }
        }
        if (bi < 0) {   // lost (just respawned): nearest point anywhere
          best = 1e18;
          tr.pts.forEach(([x, y], i) => {
            const d = (x - t.x) ** 2 + (y - t.y) ** 2;
            if (d < best) { best = d; bi = i; }
          });
        }
        pad.ti = bi;
        const [tx, ty] = tr.pts[(bi + 4) % n], a = Math.atan2(ty - t.y, tx - t.x);
        pad.move = [Math.cos(a), -Math.sin(a)];
        pad.aim = null;
        pad.held = new Set();
        continue;
      }
      pad.t -= dt;
      if (pad.t <= 0) {
        pad.t = rand(0.5, 2);
        const a = rand(0, Math.PI * 2);
        pad.move = Math.random() < 0.85 ? [Math.cos(a), Math.sin(a)] : [0, 0];
        pad.aim = rand(-Math.PI, Math.PI);
        pad.held = Math.random() < 0.5 ? new Set(['fire']) : new Set();
      }
    }
  }

  // ------------------------------------------------------------------ simulation

  updateReach() {
    if (this.map.city) return;   // V4: worked out beforehand
    this.reach = reachable(this.map.tank, this.map.water, SPAWN_CENTER[0], SPAWN_CENTER[1], TANK_R + 0.3);
  }

  // re-run the corrections over a changed area (metres) and refresh what depends on the field
  // (correction areas first, then rubble from destruction.js; shells see only the rubble). reach: false skips the
  // full-map flood fill, for changes that only open space (they never make a spawn spot invalid)
  refreshArea(bounds, { reach = true } = {}) {
    const rubble = this.destruction.areas();
    if (this.map.city) {   // V4
      const squares = this.map.tank.apply(rubble, bounds);
      this.map.shot.apply([...rubble, ...this.castle.areas()], bounds);
      this.map.city.refresh(squares);
      return;
    }
    const range = applyAreas(this.map.tank, [...this.corrections.areas, ...rubble], bounds);
    applyAreas(this.map.shot, [...rubble, ...this.castle.areas()], bounds);
    updateFieldTexture(this.world.fieldTex, this.map, range);
    if (reach) this.updateReach();
  }

  update(dt) {
    if (this.editor.active) {   // the game holds still while editing
      this.editor.update(dt);
      this.updateEngines(true);
      return;
    }
    if (this.paused) {   // the help is open (help.js): a controller's B closes it
      this.input.poll();
      this.updateEngines(true);
      if ([...this.input.pads.values()].some(p => p.kind === 'pad' && p.pressed.has('b'))) this.paused();
      return;
    }
    if (this.loading) {   // V4: on the way to another part of the city
      this.input.poll();
      this.updateEngines(true);
      return;
    }
    this.time += dt;
    this.dt = dt;
    this.input.poll();
    if (this.quiz) {   // the game holds still during the math break
      this.updateQuiz(dt);
      this.updateParticles(dt);
      this.updateCamera(dt);
      this.updateEngines(true);
      return;
    }
    this.checkQuiz(dt);
    if (this.quiz) return;
    this.updateDemoPads(dt);
    if (this.mode === 'castle') this.castle.updateDesks(dt);   // before handleJoins: B closes a panel, not the game
    this.handleJoins();
    this.updateRace(dt);
    const tanks = this.players.map(p => p.tank).filter(t => t && t.alive && !t.sinking);
    const bounds = this.viewBounds();
    // before the start of a race everyone waits on the grid
    const held = this.mode === 'race' && this.race.state !== 'racing';
    for (const t of this.players.map(p => p.tank)) {
      if (t && t.alive && t.sinking) this.sink(t, dt);
    }
    for (const t of tanks) {
      // their castle defence panel open: a controller drives with the left stick and fires with RT / RB, as the D-pad
      // and A work the panel (castle.js updateDesks); a keyboard player answers with digits and Enter (castleKey)
      const pad = this.pad(t.player), desk = !!t.player.desk && pad?.kind === 'pad', fire = desk ? 'shoot' : 'fire';
      const field = this.mode === 'castle' ? this.castle.fieldFor(t) : this.map.tank;
      const boost = 1 + (CATCHUP - 1) * t.player.boost;   // 1 to CATCHUP
      t.cooldown -= dt;
      t.flash -= dt;
      t.kick = Math.max(0, t.kick - dt * 6);
      t.invuln -= dt;
      t.turbo -= dt;
      t.shield -= dt;
      if (t.ammo < AMMO_MAX) {
        t.reload += dt * boost;
        if (t.reload >= AMMO_TIME) {
          t.ammo++;
          t.reload = 0;
        }
      } else {
        t.reload = 0;
      }
      t.speedNow = 0;
      if (!pad) continue;
      const [mx, my] = held || t.carried ? [0, 0] : desk ? pad.stick : pad.move;   // carried: in a bad Santa's hands (coop.js)
      if (mx || my) {
        const target = Math.atan2(-my, mx);   // pads are y-down, the map is y-up
        t.angle = approachAngle(t.angle, target, TURN_SPEED * boost * dt);
        const speed = TANK_SPEED * Math.min(MAX_SPEED, boost * (t.turbo > 0 ? TURBO_SPEED : 1));
        const fwd = speed * Math.min(1, Math.hypot(mx, my)) * Math.max(0, Math.cos(angleDiff(t.angle, target)));
        const ox = t.x, oy = t.y;
        // in steps of at most 0.4 m, so a fast tank can't pass through a corner or jump the river bank
        const dist = fwd * dt, steps = Math.max(1, Math.ceil(dist / 0.4));
        const sx = Math.cos(t.angle) * dist / steps, sy = Math.sin(t.angle) * dist / steps;
        for (let k = 0; k < steps; k++) {
          [t.x, t.y] = field.collideCircle(t.x + sx, t.y + sy, TANK_R);
          if (bounds && this.mode !== 'coop') {   // camera fully zoomed out: keep everyone on screen
            t.x = Math.min(Math.max(t.x, bounds[0]), bounds[2]);
            t.y = Math.min(Math.max(t.y, bounds[1]), bounds[3]);
          }
          // the river: firmly on land remembers the spot, the centre over the water means falling in
          const wet = this.map.water.at(t.x, t.y);
          if (wet > TANK_R + 0.6) t.safe = [t.x, t.y];
          else if (wet < -0.2) {
            this.fallIn(t);
            break;
          }
        }
        if (fwd > TANK_SPEED * 1.15 && Math.random() < dt * 30) {   // exhaust when going faster than normal
          const c = Math.cos(t.angle), s = Math.sin(t.angle);
          this.burst(t.x - c * 1.6, t.y - s * 1.6, 1, t.turbo > 0 ? [255, 150, 50] : [120, 190, 255], 3, 0.35, 1.4);
        }
        const moved = Math.hypot(t.x - ox, t.y - oy);
        t.speedNow = moved / dt;
        t.tread += moved;
        t.treadPhase += moved;
        if (t.tread > 0.6 * TANK_SCALE) {
          t.tread = 0;
          const c = Math.cos(t.angle), s = Math.sin(t.angle);
          for (const side of [-1.35 * TANK_SCALE, 1.35 * TANK_SCALE]) {
            this.treads.add(t.x - s * side, t.y + c * side, t.angle, 0.7 * TANK_SCALE, 0.9 * TANK_SCALE);
          }
        }
      }
      this.turnTurret(t, pad, dt, !held && !t.carried);
      if (!held && !t.sinking && pad.held.has(fire) && t.cooldown <= 0) {
        if (t.ammo > 0) this.fire(t, boost);
        else if (!t.clicked) sound.wall();   // empty
        t.clicked = true;
      }
      if (!pad.held.has(fire)) t.clicked = false;
      if (!t.sinking) this.weapons.control(t, pad, held);
    }
    if (this.mode === 'race' && this.race.state === 'racing') {
      for (const [t, type] of this.powerups.update(dt, this.time, tanks, t => t.player.boost)) this.powerUp(t, type);
    } else {
      this.powerups.update(dt, this.time, [], () => 0);
    }
    // keep tanks from overlapping each other
    for (let i = 0; i < tanks.length; i++) {
      for (let j = i + 1; j < tanks.length; j++) {
        const a = tanks[i], b = tanks[j];
        const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy);
        if (Math.abs(a.z - b.z) > 2) continue;   // one on the castle walls, one below
        if (d > 0 && d < TANK_R * 2) {
          const push = (TANK_R * 2 - d) / 2, nx = dx / d, ny = dy / d;
          const on = t => (this.mode === 'castle' ? this.castle.fieldFor(t) : this.map.tank);
          [a.x, a.y] = on(a).collideCircle(a.x - nx * push, a.y - ny * push, TANK_R);
          [b.x, b.y] = on(b).collideCircle(b.x + nx * push, b.y + ny * push, TANK_R);
        }
      }
    }
    for (const p of this.players) {
      if ((!p.tank || !p.tank.alive) && !p.out && this.mode !== 'castle') {
        p.respawn -= dt;
        if (p.respawn <= 0) this.spawn(p);
      }
    }
    if (this.mode === 'coop') {
      this.coop.holdTanks();
      this.coop.update(dt);
    }
    if (this.mode === 'castle') this.castle.update(dt);
    this.updateBullets(dt);
    this.weapons.update(dt);
    this.destruction.update(dt);
    this.marks.update(i => this.destruction.state[i].phase === 'standing');
    this.updateParticles(dt);
    this.updateCamera(dt);
    this.updateEngines(false);
  }

  // the player's own aiming first; left alone for a moment, auto-aim takes over
  turnTurret(t, pad, dt, canAct) {
    t.manual = (t.manual || 0) - dt;
    if (pad.aim != null) {
      t.turret = approachAngle(t.turret, -pad.aim, TURRET_SPEED * dt);
      t.manual = AUTO_AIM_MANUAL;
    } else if (pad.turretRot) {
      t.turret -= pad.turretRot * KB_TURRET_SPEED * dt;
      t.manual = AUTO_AIM_MANUAL;
    } else if (settings.autoAim && canAct && t.manual <= 0 && !t.player.padId.startsWith('demo')) {
      t.look = (t.look || 0) - dt;
      if (t.look <= 0) {
        t.look = AUTO_AIM_LOOK;
        t.target = this.pickTarget(t);
      }
      const o = t.target;
      if (o && (o.dead || o.alive === false || o.under)) t.target = null;
      if (t.target) {
        const [x, y] = this.weapons.spot(t), [ox, oy] = this.weapons.spot(o);
        t.turret = approachAngle(t.turret, Math.atan2(oy - y, ox - x), TURRET_SPEED * dt);
      } else if (pad.move[0] || pad.move[1]) {   // nobody around: look where the tank is going
        t.turret = approachAngle(t.turret, t.angle, TURRET_SPEED * dt);
      }
    }
  }

  // the nearest enemy on screen with a clear shot, or null (houses in between count: here they are everywhere)
  pickTarget(t) {
    const [x, y] = this.weapons.spot(t), [hw, hh] = this.halfView(this.cam.view), reach = this.mode === 'race' ? AUTO_AIM_RACE : 1e9;
    return this.targets()
      .filter(o => this.foe(t, o) && !o.under && Math.abs(o.x - this.cam.x) < hw + 3 && Math.abs(o.y - this.cam.y) < hh + 3)
      .map(o => { const [ox, oy] = this.weapons.spot(o); return [Math.hypot(ox - x, oy - y) * (o === t.target ? AUTO_AIM_KEEP : 1), o, ox, oy]; })
      .filter(n => n[0] < reach)
      .sort((a, b) => a[0] - b[0])
      .slice(0, 8)
      .find(n => this.clearShot(x, y, n[2], n[3], t.z > 0 ? HIGH_CLEAR : 0, n[1].r || 1))?.[1] || null;
  }

  // free: the first metres fly over what is lower (from the castle walls); r: how big the target is
  clearShot(x, y, ox, oy, free, r) {
    const d = Math.hypot(ox - x, oy - y);
    for (let s = Math.max(1, free); s < d - r - 0.5; s += 1) {
      if (this.map.shot.at(x + (ox - x) * s / d, y + (oy - y) * s / d) < BULLET_R) return false;
    }
    return true;
  }

  // engine sound for every tank on the road: pitch from its speed, panned by where it is on screen
  updateEngines(mute) {
    const live = this.players.map(p => p.tank).filter(t => t && t.alive && !t.sinking);
    const [hw] = this.halfView(this.cam.view);
    const dt = Math.max(1e-3, this.dt || 1 / 60);
    for (const t of live) {
      if (t.engine && t.engine.kind !== sound.engineKind()) t.silence();   // V4: another one was chosen
      if (!t.engine) t.engine = sound.engine();
      // tyre squeal: how fast it turns (smoothed, rad/s) times how fast it goes, from a sharp corner at speed up
      const spin = Math.abs(angleDiff(t.angle, t.lastAngle ?? t.angle)) / dt;
      t.lastAngle = t.angle;
      t.spin = (t.spin || 0) + (spin - (t.spin || 0)) * Math.min(1, dt * 10);
      const corner = ((t.speedNow || 0) / TANK_SPEED) * (t.spin / TURN_SPEED);
      const squeal = Math.min(1, Math.max(0, (corner - SQUEAL_FROM) / SQUEAL_RANGE));
      t.squeal = mute ? 0 : Math.max(squeal, (t.squeal || 0) - dt * 2.5);   // dies away over 0.4 s, not in stutters
      t.engine?.update((t.speedNow || 0) / TANK_SPEED, (t.x - this.cam.x) / hw, mute ? 0 : 1 / live.length, t.squeal);
    }
  }

  // boost: the catch-up multiplier, 1 to CATCHUP: quicker to fire again, and a truer aim in a race
  fire(t, boost = 1) {
    t.cooldown = FIRE_COOLDOWN / boost;
    t.ammo--;
    t.kick = 1;
    this.shots++;
    const racing = this.mode === 'race' && this.race.state === 'racing';
    const stray = racing ? SPREAD * (1 - t.player.boost) * (Math.random() + Math.random() - 1) : 0;
    const spread = t.triple > 0 ? [-TRIPLE_ANGLE, 0, TRIPLE_ANGLE] : [0];
    if (t.triple > 0) t.triple--;
    const c0 = Math.cos(t.turret), s0 = Math.sin(t.turret);
    let x = t.x + c0 * 2.4 * TANK_SCALE, y = t.y + s0 * 2.4 * TANK_SCALE;
    if (t.z > 0) [x, y] = this.castle.below(x, y, t.z + 1);
    else if (this.map.shot.at(x, y) < BULLET_R) { x = t.x; y = t.y; }   // barrel inside a wall
    for (const da of spread) {
      const a = t.turret + stray + da, c = Math.cos(a), s = Math.sin(a);
      const mesh = quad(1.8 * TANK_SCALE, 1.8 * TANK_SCALE, this.glow, { blending: THREE.AdditiveBlending, depthTest: !this.over });
      mesh.material.color.setRGB(...t.player.color.map(v => Math.min(1, v / 255 + 0.45)));
      mesh.renderOrder = L.bullet;
      this.scene.add(mesh);
      this.bullets.push({ x, y, vx: c * BULLET_SPEED, vy: s * BULLET_SPEED, life: BULLET_LIFE,
                          bounces: BULLET_BOUNCES, owner: t, bounced: false, mesh, over: t.z > 0 ? HIGH_CLEAR : 0 });
    }
    this.burst(x, y, 4, t.player.color, 6, 0.15, 1.2);
    sound.shot();
    this.pad(t.player)?.rumble(0.2, 0.4, 60);
  }

  updateBullets(dt) {
    const tanks = this.players.map(p => p.tank).filter(t => t && t.alive && !t.sinking);
    const steps = Math.ceil(BULLET_SPEED * dt / 0.3);
    for (const b of this.bullets) {
      b.life -= dt;
      if (b.life <= 0) b.dead = true;
      for (let k = 0; k < steps && !b.dead; k++) {
        b.x += b.vx * dt / steps;
        b.y += b.vy * dt / steps;
        if (b.over > 0) b.over -= BULLET_SPEED * dt / steps;   // still over the low roofs and walls below the castle
        else if (this.map.shot.at(b.x, b.y) < BULLET_R) {
          if (b.bounces-- > 0) {
            const [nx, ny] = this.map.shot.normal(b.x, b.y);
            const dot = b.vx * nx + b.vy * ny;
            if (dot < 0) { b.vx -= 2 * dot * nx; b.vy -= 2 * dot * ny; }
            [b.x, b.y] = this.map.shot.collideCircle(b.x, b.y, BULLET_R);
            b.bounced = true;
            sound.wall();
            this.destruction.hit(b.x, b.y);
          } else {
            b.dead = true;
            this.burst(b.x, b.y, 8, [255, 200, 120], 10, 0.25, 0.9);
            this.destruction.hit(b.x, b.y);
          }
        }
        if (this.horde) {   // no friendly fire: shells only hit zombies
          const z = !b.dead && this.horde.zombieAt(b.x, b.y, BULLET_R);
          if (z) {
            b.dead = true;
            this.horde.hurt(z, 1, b.owner);
          }
          continue;
        }
        for (const t of tanks) {
          if (b.dead || (t === b.owner && !b.bounced) || !t.alive) continue;
          if (Math.hypot(t.x - b.x, t.y - b.y) < TANK_R + BULLET_R) {
            b.dead = true;
            this.hitTank(t, b.owner);
          }
        }
      }
      b.mesh.position.set(b.x, b.y, Z.bullet);
    }
    for (const b of this.bullets.filter(b => b.dead)) this.scene.remove(b.mesh);
    this.bullets = this.bullets.filter(b => !b.dead);
  }

  powerUp(t, type) {
    if (type === 'turbo') t.turbo = TURBO_TIME;
    else if (type === 'shield') t.shield = SHIELD_TIME;
    else if (type === 'triple') t.triple = TRIPLE_SHOTS;
    else if (type === 'repair') t.hp = t.maxHp;
    else if (type === 'ammo') t.ammo = AMMO_MAX;
    if (type === 'triple' || type === 'ammo') t.ammo = Math.max(t.ammo, TRIPLE_SHOTS);
    t.player.label = { text: POWERUPS[type].label, time: this.time };
    this.burst(t.x, t.y, 18, [255, 210, 80], 10, 0.4, 1.6);
    sound.join();
    this.pad(t.player)?.rumble(0.3, 0.5, 120);
  }

  // what special weapons can hurt (weapons.js): live tanks; zombies in co-op
  targets() {
    const tanks = this.players.map(p => p.tank).filter(t => t && t.alive && !t.sinking);
    return this.horde ? [...tanks, ...this.horde.zombies.filter(z => !z.dead)] : tanks;
  }

  // may a weapon fired by tank `by` hurt target o: in co-op only zombies
  foe(by, o) {
    return o !== by && (!this.horde || !(o instanceof Tank));
  }

  damage(o, dmg, by) {
    if (o instanceof Tank) this.hitTank(o, by, dmg);
    else this.horde.hurt(o, dmg, by);
  }

  hitTank(t, by, dmg = 1) {
    if (!t.alive) return;   // already destroyed by another part of the same blast
    this.burst(t.x, t.y, 10, [255, 220, 150], 12, 0.3, 1.2);
    if (t.invuln > 0 || t.shield > 0) return;
    t.hp = Math.max(0, t.hp - dmg);
    t.flash = 0.1;
    t.invuln = HIT_INVULN;
    this.pad(t.player)?.rumble(0.6, 0.8, 200);
    sound.hit();
    if (t.hp > 0) return;
    this.killTank(t, by);
  }

  // destroyed (or crushed against a wall by the co-op camera)
  killTank(t, by = null) {
    t.alive = false;
    t.remove(this.scene);
    if (this.horde) {   // out until the game ends (or the next wave, in castle defence)
      t.player.desk = null;
      t.player.out = true;
      t.player.respawn = Infinity;
    } else if (this.mode === 'race') {   // no points for kills in a race, only lost time
      t.player.respawn = RACE_RESPAWN_TIME;
    } else {
      t.player.respawn = RESPAWN_TIME;
      t.player.diedAt = [t.x, t.y];   // V4: comes back here (spawn)
      if (by && by.player !== t.player) by.player.score++;
      else t.player.score = Math.max(0, t.player.score - 1);
    }
    this.explode(t);
  }

  fallIn(t) {
    t.sinking = SINK_TIME;
    t.silence();
    this.splashes = (this.splashes || 0) + 1;
    this.burst(t.x, t.y, 30, [150, 200, 255], 9, 0.6, 2.2);
    this.burst(t.x, t.y, 14, [235, 245, 255], 4, 0.9, 3);
    sound.splash();
    this.pad(t.player)?.rumble(0.5, 0.3, 300);
  }

  // going under; then back on the same bank, where it drove in, facing away from the water (in a race: on the track)
  sink(t, dt) {
    t.sinking -= dt;
    if (t.sinking > 0) return;
    t.alive = false;
    t.remove(this.scene);
    const [x, y] = t.safe, [nx, ny] = this.map.water.normal(x, y);
    t.player.respawnAt = [x, y, Math.atan2(ny, nx)];
    if (this.mode === 'coop') {   // the river costs a hit point there, and the last one puts the tank out
      if (t.hp <= 1) {
        t.player.out = true;
        t.player.respawn = Infinity;
        return;
      }
      t.player.keepHp = t.hp - 1;
    }
    t.player.respawn = SPLASH_RESPAWN;
  }

  explode(t) {
    sound.boom();
    this.burst(t.x, t.y, 40, [255, 160, 60], 22, 0.7, 3.5);
    this.burst(t.x, t.y, 20, [255, 240, 200], 9, 0.35, 5);
    this.scorches.add(t.x, t.y, rand(0, 6.3), 9, 9);
    const wreck = new TankModel(this.scene, t.player.color, TANK_SCALE, true);
    wreck.pose(t.x, t.y, t.angle, t.turret + rand(-1, 1));
    wreck.root.scale.z *= WRECK_FLAT;
    wreck.root.position.z = t.z;
    this.wrecks.push(wreck);
    if (this.wrecks.length > MAX_WRECKS) this.wrecks.shift().remove();
  }

  // additive sparks: n particles of a colour, speed in m/s, life in s, size in m
  burst(x, y, n, color, speed, life, size) {
    for (let i = 0; i < n && this.fxFree.length; i++) {
      const a = rand(0, Math.PI * 2), v = speed * rand(0.2, 1);
      this.particles.push({ i: this.fxFree.pop(), x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v,
                            life: life * rand(0.6, 1.2), max: life * 1.2, size: size * rand(0.6, 1.3),
                            color: color.map(c => c / 255) });
    }
  }

  updateParticles(dt) {
    const col = this.fx.mesh.instanceColor;
    for (const p of this.particles) {
      p.life -= dt;
      const k = Math.max(0, p.life / p.max);
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 1 - 3 * dt;
      p.vy *= 1 - 3 * dt;
      if (p.life <= 0) {
        this.fx.mesh.setMatrixAt(p.i, this.fx.zero);
        this.fxFree.push(p.i);
        continue;
      }
      const s = p.size * (0.5 + k);
      this.fx.set(p.i, p.x, p.y, 0, s, s);
      col.setXYZ(p.i, p.color[0] * k, p.color[1] * k, p.color[2] * k);
    }
    col.needsUpdate = true;
    this.fx.mesh.instanceMatrix.needsUpdate = true;
    this.particles = this.particles.filter(p => p.life > 0);
  }

  // ------------------------------------------------------------------ camera

  // the rectangle tanks must stay in, or null while the camera can still zoom out
  viewBounds() {
    if (this.mode === 'castle') {
      const [x0, y0, x1, y1] = this.castle.bounds(), m = TANK_R + 2;
      return [x0 + m, y0 + m, x1 - m, y1 - m];
    }
    if (this.cam.view < VIEW_MAX - 0.5) return null;
    const [hw, hh] = this.halfView(this.cam.view);
    const m = TANK_R + 2;
    return [this.cam.x - hw + m, this.cam.y - hh + m, this.cam.x + hw - m, this.cam.y + hh - m];
  }

  halfView(view) {
    return this.aspect >= 1 ? [view * this.aspect / 2, view / 2] : [view / 2, view / this.aspect / 2];
  }

  updateCamera(dt) {
    const tanks = this.players.map(p => p.tank).filter(t => t && t.alive);
    let tx, ty, view;
    if (this.mode === 'coop') {   // the camera leads along the route; tanks have to keep up
      [tx, ty] = this.coop.centre();
      view = COOP_VIEW;
    } else if (this.mode === 'castle') {   // stands still over the castle
      [tx, ty] = this.castle.centre();
      view = CASTLE_VIEW;
    } else if (tanks.length) {
      const xs = tanks.map(t => t.x), ys = tanks.map(t => t.y);
      const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
      tx = (x0 + x1) / 2;
      ty = (y0 + y1) / 2;
      const needW = x1 - x0 + VIEW_MARGIN * 2, needH = y1 - y0 + VIEW_MARGIN * 2;
      // view is the shorter screen side
      view = this.aspect >= 1 ? Math.max(needW / this.aspect, needH) : Math.max(needW, needH * this.aspect);
      view = Math.min(VIEW_MAX, Math.max(VIEW_MIN, view));
    } else if (this.mode === 'race') {   // nobody playing yet: fly along the selected track
      const tr = this.race.track;
      this.cam.t = (this.cam.t + dt * 25 / tr.step) % tr.n;
      [tx, ty] = tr.pts[Math.floor(this.cam.t)];
      view = VIEW_MIN * 1.6;
    } else {   // attract mode: drift slowly around where the battle will start
      this.cam.t += dt * 0.05;
      const at = this.starts.at;
      tx = at[0] + Math.cos(this.cam.t) * 60;
      ty = at[1] + Math.sin(this.cam.t * 1.3) * 40;
      view = VIEW_MIN * 1.8;
    }
    const k = 1 - Math.exp(-dt * 4);
    // co-op: exactly on the route (already smoothed), since the screen edge there is a wall for the tanks
    const far = this.map.city && Math.hypot(tx - this.cam.x, ty - this.cam.y) > 500;   // V4: there at once, not flying over it all
    const follow = this.mode === 'coop' || far ? 1 : k;
    if (this.mode === 'castle') this.cam.view = view;
    this.cam.x += (tx - this.cam.x) * follow;
    this.cam.y += (ty - this.cam.y) * follow;
    this.cam.view += (view - this.cam.view) * (view > this.cam.view ? 1 - Math.exp(-dt * 8) : k * 0.5);
    this.cam.shake = Math.max(0, (this.cam.shake || 0) - dt);
    this.applyCamera();
  }

  applyCamera() {
    // never show beyond the edge of the map
    const [hw, hh] = this.halfView(this.cam.view), { lox, loy, hix, hiy } = this.map;
    this.cam.x = hw * 2 >= hix - lox ? (lox + hix) / 2 : Math.min(Math.max(this.cam.x, lox + hw), hix - hw);
    this.cam.y = hh * 2 >= hiy - loy ? (loy + hiy) / 2 : Math.min(Math.max(this.cam.y, loy + hh), hiy - hh);
    const c = this.camera;
    c.aspect = this.aspect;
    c.position.set(this.cam.x, this.cam.y, hh / Math.tan(THREE.MathUtils.degToRad(FOV / 2)));
    if (this.cam.shake > 0) {   // a building coming down (destruction.js)
      const m = SHAKE * this.cam.shake / SHAKE_TIME;
      c.position.x += rand(-m, m);
      c.position.y += rand(-m, m);
    }
    c.updateProjectionMatrix();
    ink.value = Math.min(0.2, Math.max(0.07, 1.1 * this.cam.view / Math.min(innerWidth, innerHeight)));   // the outlines, metres
  }

  // ------------------------------------------------------------------ frame

  frame(now) {
    const gap = now - this.last;
    // the first frame's timestamp can be a little before start() finished: never a negative step
    const dt = Math.min(0.05, Math.max(0, gap / 1000));
    this.last = now;
    const t0 = performance.now();
    this.update(dt);
    for (const p of this.players) if (p.tank && p.tank.alive) p.tank.sync();
    if (this.map.city) this.map.city.update(this.cam.x, this.cam.y, ...this.halfView(this.cam.view), dt);
    const t1 = performance.now();
    this.renderer.render(this.scene, this.camera);
    const t2 = performance.now();
    // profile for ?fps: worst frame gap, update and render CPU time over the last second
    const pr = this.prof || (this.prof = { gap: 0, upd: 0, ren: 0 });
    pr.gap = Math.max(pr.gap, gap);
    pr.upd = Math.max(pr.upd, t1 - t0);
    pr.ren = Math.max(pr.ren, t2 - t1);
    this.frames++;
    this.fpsTime += dt;
    if (this.fpsTime >= 1) {
      this.fps = this.frames / this.fpsTime;
      this.profile = this.prof;
      this.prof = null;
      this.frames = 0;
      this.fpsTime = 0;
      if (this.fakePads.length) {   // demo bots: report whether any tank ended up inside a wall
        const tanks = this.players.map(p => p.tank).filter(t => t && t.alive);
        const clear = Math.min(...tanks.map(t => this.map.tank.at(t.x, t.y)));
        console.log(`[demo] fps=${this.fps.toFixed(0)} tanks=${tanks.length} bullets=${this.bullets.length} ` +
                    `particles=${this.particles.length} minClear=${clear.toFixed(2)} ` +
                    `scores=${this.players.map(p => p.score).join(',')}`);
      }
    }
    this.hud.update(this);
  }
}
