// Tromostovje tanks: top-down local multiplayer on the real Ljubljana old town.
// Tuning follows Tank Arena at 10 Arena pixels per metre (a tank is 4 m across).
import * as THREE from '../vendor/three.module.js';
import { fetchRetry, loadImage } from './load.js';
import { loadMap, reachable, applyAreas, solveAreas, commitAreas, polygonBounds, GRID_RES } from './map.js';
import { Input } from './input.js';
import { TankModel } from './tankmodel.js';
import { startCheer, cheerPose } from './taunts.js';
import { makeTankTextures, makeGlowTexture, makeOutlineTexture, makeScorchTexture, OUTLINE_SIZE } from './sprites.js';
import { sound } from './audio.js';
import { buildWorld, buildingHeight, updateFieldTexture, Z } from './world.js';
import { Editor } from './editor.js';
import { loadTracks, Race, TrackMarks, Gates, LAPS, FINISH_WAIT, COUNTDOWN, MISS_WARN, MISS_LIMIT } from './race.js';
import { PowerUps, POWERUPS, Loot, LOOT } from './powerups.js';
import { Jumps, HEIGHT as RAMP_HEIGHT } from './jumps.js';
import { Stunts, CHAIN, TURBO_SPEED } from './stunts.js';
import { MAP } from './maps.js';
import { loadCity } from './city.js';
import { Photos } from './photos.js';
import { Snow } from './snow.js';
import { Destruction, SHAKE, SHAKE_TIME } from './destruction.js';
import { footing } from './rubble.js';
import { Bank } from './bank.js';
import { Quiz, SHOP, CASTLE_SHOP } from './quiz.js';
import { loadQuestions } from './questions.js';
import { Weapons, HIGH_CLEAR } from './weapons.js';
import { iconTexture } from './icons.js';
import { Coop, COOP_VIEW, COOP_HP, splatTexture } from './coop.js';
import { Castle } from './castle.js';
import { TownWall } from './townwall.js';
import { Garage } from './garage.js';
import { Armoury } from './armoury.js';
import { Preview, Workshop } from './workshop.js';
import { STANDARD, alike, mixOf, partOf, statsOf } from './parts.js';
import { Deeds } from './achievements.js';
import { avatarTexture } from './avatars.js';
import { autoAim, autoZap, autoMend } from './gadgets.js';
import { settings } from './settings.js';
import { PLAYER_COLORS, shownName } from './names.js';

const TANK_SCALE = 0.7;       // tanks are 30% smaller than Tank Arena's 4 m
const DRAW_SCALE = TANK_SCALE * 1.12;   // drawn this much larger than what bumps into walls and is hit (TANK_R): the user's wish
const AIR_GROW = 0.07;         // a flying tank is drawn this much larger per metre above the ramp: the camera is too far up to show it (the user's wish)
const DRAW_SIZE = 4 * DRAW_SCALE;   // body sprite side, metres
const TANK_R = 1.5 * TANK_SCALE;
const TANK_SPEED = 24.375;    // m/s (Tank Arena's 15, +25%, +30%)
const TURN_SPEED = 7.0;       // rad/s
const PICK_UP = 0.3;          // seconds a standard tank takes to full speed (parts.js: accel) ...
const BRAKE = 0.1;            // ... and any tank from it
const RACE_PACE = 1.5;        // in a race tanks drive (and turn, so corners stay as tight) this much faster; the user asked for it
const SQUEAL_FROM = 0.3;      // tyres squeal above this share of top speed x share of top turn rate ...
const SQUEAL_RANGE = 0.3;     // ... at full volume this much above it
const TURRET_SPEED = 14.0;
const KB_TURRET_SPEED = 3.5;
const BULLET_SPEED = 48;
const CARRY = 0.8;            // the share of its own speed a tank gives what it fires (`Game.carry`): in a race shells were slower than a tank with turbo
const BULLET_R = 0.4;
const BULLET_LIFE = 4.0;
const BULLET_BOUNCES = 1;
const FIRE_COOLDOWN = 0.35;
export const AMMO_MAX = 10;   // shells a tank carries
const AMMO_TIME = 1.5;        // seconds to get one back
// Racing, whoever is behind the leader catches up: up to CATCHUP x the speed, turning and reloading, and a
// truer gun (the leader's shells stray up to SPREAD radians), scaling from CATCHUP_FROM to CATCHUP_FULL
// metres behind. That keeps the pack together.
export const CATCHUP = 1.4;   // the user asked for less than the 2 it was
const CATCHUP_FROM = 15;
const CATCHUP_FULL = 200;
const SPREAD = 0.1;
// the guns won with achievements (parts.js says what each does)
const FAN = 0.1;              // radians between a shotgun's shells
const SEEK_RANGE = 40, SEEK_CONE = 1.1;   // an enemy this near and this far off a shell's way draws it
const DIRTY = 0.5;            // the share of its turning a tank keeps while it is dirty (beasts.js) ...
const DIRT_STRAY = 0.2;       // ... and how far off its shells may go then, radians
const CHILLED = 0.55;         // the share of its speed a tank keeps while it is cold
const TURBO_TIME = 3.0;       // power-ups
const MAX_SPEED = 2.2;        // speed multiplier never over this, catch-up and turbo together (a chain of turbo pads goes further, stunts.js)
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
const SPAWN_CENTER = MAP.spawn;   // Tromostovje or Tartinijev trg, in map metres
const SPAWN_RADIUS = MAP.spawnRadius;
const SPAWN_EDGE = 12;        // metres a tank coming back keeps from the screen edge
const AVATAR_REST = 4.9;      // metres from the tank to its avatar, which hangs on a rubber band: how hard that pulls, how soon it
const BAND = { pull: 70, calm: 5, reach: 6 };   // stops swinging, and how far from its place it can be left behind
const AVATAR_SIZE = 3.6;      // metres, the animal over a tank with an aerial (avatars.js)
const ICON_SIZE = 2.6;        // metres, the selected special item's icon beside a tank (icons.js)
const SHADOW_OFFSET = [-0.35 * DRAW_SCALE, 0.7 * DRAW_SCALE];   // away from the sun (world.js)
const GHOST_Z = 2.2 * DRAW_SCALE;   // above the tank, so only a building over it counts as in front
const WRECK_FLAT = 0.4;       // wrecks are squashed, so tanks can drive over them
const MAX_WRECKS = 24;
const MAX_RENDER_PIXELS = 2.4e6;   // drawing buffer cap, a bit over 1080p
const FOV = 40;                // vertical field of view: how strongly walls lean out toward the screen edges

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

  set(i, x, y, angle, sx, sy, z = this.height) {
    this.q.setFromAxisAngle(this.z, angle);
    this.m.compose(new THREE.Vector3(x, y, z), this.q, new THREE.Vector3(sx, sy, 1));
    this.mesh.setMatrixAt(i, this.m);
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  add(x, y, angle, sx, sy) {
    if (this.onAdd) this.onAdd(x, y, sx);
    this.set(this.next, x, y, angle, sx, sy);
    this.next = (this.next + 1) % this.count;
  }
}

const MODES = ['battle', 'race', 'coop', 'castle'];

const UP = new THREE.Vector3(0, 0, 1), TILT = new THREE.Quaternion();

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
    this.baseHp = hp;     // what the mode gives; its vehicle adds to it or takes away (parts.js)
    this.hp = this.maxHp = this.fitHp(player.stats);
    this.cooldown = 0;
    this.ammo = AMMO_MAX;
    this.reload = 0;
    this.turbo = 0;
    this.chill = 0;       // seconds it is still cold from a snow gun's shell
    this.dirt = 0;        // seconds it is still covered in dung (beasts.js)
    this.bound = null;    // the snake wound round it: it can't move
    this.shield = 0;
    this.triple = 0;
    this.invuln = HIT_INVULN;
    this.flash = 0;
    this.cheer = 0;       // seconds of celebrating left (taunts.js)
    this.tread = 0;
    this.treadPhase = 0;
    this.go = 0;          // how fast it goes, as a share of its full speed
    this.way = this.angle;   // where it is moving: on wheels a little behind where it points
    this.grace = 0;       // seconds nobody can hurt it (hall.js)
    this.stats = player.stats;   // what its parts do (parts.js)
    this.alive = true;
    this.r = TANK_R;      // for weapons.js, which treats tanks and zombies alike
    this.aim = null;      // mortar range while its button is held (weapons.js)
    this.game = game;
    const tex = player.tex;
    this.shadow = quad(DRAW_SIZE, DRAW_SIZE, tex.shadow, { opacity: 0.35 });
    this.model = new TankModel(game.scene, player.color, DRAW_SCALE, false, player.fit);
    this.kick = 0;        // the barrel's recoil, 1 just after a shot
    // seen through buildings (passages, or walls leaning over it near the screen edge) as a faint silhouette
    // with a red line around it
    this.ghost = quad(DRAW_SIZE, DRAW_SIZE, tex.bodyWhite, { depthFunc: THREE.GreaterDepth, opacity: 0.45 });
    this.ghost.material.color.setRGB(...player.color.map(v => v / 255));
    this.ghost.renderOrder = L.ghost;
    this.outline = quad(DRAW_SIZE * OUTLINE_SIZE, DRAW_SIZE * OUTLINE_SIZE, game.outline, { depthFunc: THREE.GreaterDepth });
    this.outline.renderOrder = L.ghost;
    this.ghost.add(this.outline);
    // glow under a tank with a shield (cyan) or turbo (orange)
    this.aura = quad(DRAW_SIZE * 2.2, DRAW_SIZE * 2.2, game.glow, { blending: THREE.AdditiveBlending });
    this.aura.renderOrder = L.shadow;
    // the special item selected (weapons.js), beside the tank
    this.icon = quad(ICON_SIZE, ICON_SIZE, null);
    this.icon.renderOrder = L.fx;
    // the owner's animal over a tank with an aerial, in front of everything
    this.avatar = quad(AVATAR_SIZE, AVATAR_SIZE, avatarTexture(player.name, player.color), { depthTest: false });
    this.avatar.renderOrder = L.fx + 1;
    this.band = quad(1, 1, null, { depthTest: false, color: 0x1b1b1f, opacity: 0.8 });
    this.band.renderOrder = L.fx + 0.9;
    this.shadow.renderOrder = L.shadow;
    game.scene.add(this.shadow, this.ghost, this.aura, this.icon, this.avatar, this.band);
    this.sync();
  }

  fitHp(stats) { return Math.max(1, this.baseHp + stats.hp); }

  // the player's parts or colour have changed (Game.dress)
  refit() {
    const { player, game } = this, max = this.fitHp(player.stats);
    this.hp = Math.max(1, Math.floor(this.hp / this.maxHp * max));   // as badly hurt as it was
    this.maxHp = max;
    this.stats = player.stats;
    this.model.remove();
    this.model = new TankModel(game.scene, player.color, DRAW_SCALE, false, player.fit);
    this.ghost.material.color.setRGB(...player.color.map(v => v / 255));
    this.avatar.material.map = avatarTexture(player.name, player.color);
    this.sync();
  }

  sync() {
    const blink = this.invuln > 0 && Math.floor(this.invuln * 12) % 2 === 0 && !this.sinking;
    this.model.root.visible = !blink;
    // going under, nose first
    const k = this.sinking > 0 ? this.sinking / SINK_TIME : 1;
    // on a heap of rubble (rubble.js) it rides up and tilts
    const [heap, up] = this.z || this.fly || this.carried ? [0, UP] : footing((x, y) => this.game.destruction.heightAt(x, y), this.x, this.y, this.angle);
    const z = this.z + heap;
    TILT.setFromUnitVectors(UP, up);
    const [spun, hop] = cheerPose(this.cheer);   // just destroyed another tank (taunts.js), drawn only
    this.model.pose(this.x, this.y, this.angle, this.turret + spun,
                    { dirt: this.dirt, k, kick: this.kick, rolled: this.treadPhase / DRAW_SCALE, flash: this.flash > 0 });
    // lift: held up or thrown by a bad Santa (coop.js), drawn only; tumble: turning over through the air
    // (not `spin`: that is how fast the tank turns, for the tyre squeal)
    const lift = (this.lift || 0) + hop;
    this.model.root.position.z += z + lift;
    if (heap) this.model.root.quaternion.premultiply(TILT);
    const base = this.baseScale ||= this.model.root.scale.x;
    this.model.root.scale.setScalar(base * (this.fly ? 1 + AIR_GROW * Math.max(0, lift - RAMP_HEIGHT) : 1));
    if (this.tumble) this.model.root.rotateX(this.tumble);
    this.shadow.visible = k === 1;
    this.ghost.visible = k === 1 && !this.bound;   // (a snake lying over it isn't a roof)
    this.ghost.position.set(this.x, this.y, z + lift + GHOST_Z);
    this.ghost.rotation.z = this.angle;
    this.shadow.position.set(this.x + SHADOW_OFFSET[0] - lift * 0.3, this.y + SHADOW_OFFSET[1] + lift * 0.6, z + Z.shadow);
    this.shadow.rotation.set(0, 0, this.angle);
    if (heap) this.shadow.quaternion.premultiply(TILT);
    const glow = this.shield > 0 ? [0.3, 0.8, 1] : this.turbo > 0 ? [1, 0.55, 0.15] : this.grace > 0 ? [0.8, 0.8, 0.8] : null;
    this.aura.visible = !!glow && k === 1 && (this.shield > 1 || this.turbo > 0 || this.grace > 0 || Math.floor(this.shield * 8) % 2 === 0);
    if (glow) this.aura.material.color.setRGB(...glow.map(v => v * 0.8));
    this.aura.position.set(this.x, this.y, z + Z.shadow);
    this.avatar.visible = this.band.visible = this.player.fit.aerial === 'avatar' && k === 1;
    if (this.avatar.visible) this.swing(z + lift + Z.fx + 1);
    const item = this.game.weapons.selected(this.player);
    this.icon.visible = !!item && k === 1;
    if (item) {
      const map = iconTexture(item);
      if (this.icon.material.map !== map) {
        this.icon.material.map = map;
        this.icon.material.needsUpdate = true;
      }
      this.icon.position.set(this.x + DRAW_SIZE * 0.75, this.y + DRAW_SIZE * 0.75, z + Z.fx);
    }
  }

  // the avatar on its rubber band: it lags behind, overshoots when the tank stops, and swings to rest above it
  swing(z) {
    const time = this.game.time, ay = this.y + AVATAR_REST + Math.sin(time * 3) * 0.2;
    let s = this.bob;
    if (!s || Math.hypot(this.x - s.tx, this.y - s.ty) > 12) s = this.bob = { x: this.x, y: ay, vx: 0, vy: 0, time };   // new, or put elsewhere
    const dt = Math.min(0.1, Math.max(0, time - s.time)), n = Math.ceil(dt * 120);
    for (let i = 0; i < n; i++) {   // small steps, so it swings the same at any frame rate
      const h = dt / n;
      s.vx += ((this.x - s.x) * BAND.pull - s.vx * BAND.calm) * h;
      s.vy += ((ay - s.y) * BAND.pull - s.vy * BAND.calm) * h;
      s.x += s.vx * h;
      s.y += s.vy * h;
    }
    const ox = s.x - this.x, oy = s.y - ay, far = Math.hypot(ox, oy);
    if (far > BAND.reach) {
      s.x = this.x + ox / far * BAND.reach;
      s.y = ay + oy / far * BAND.reach;
    }
    Object.assign(s, { time, tx: this.x, ty: this.y });
    this.avatar.position.set(s.x, s.y, z);
    this.avatar.rotation.z = Math.max(-0.5, Math.min(0.5, (s.x - this.x) * -0.12));   // leaning with the pull
    const dx = s.x - this.x, dy = s.y - this.y, len = Math.hypot(dx, dy);
    this.band.position.set(this.x + dx / 2, this.y + dy / 2, z);
    this.band.rotation.z = Math.atan2(dy, dx);
    this.band.scale.set(len, Math.max(0.12, Math.min(0.32, 1.3 / Math.max(1, len))), 1);   // thinner the further it is stretched
  }

  silence() {
    this.engine?.stop();
    this.engine = null;
  }

  remove(scene) {
    this.silence();
    this.model.remove();
    scene.remove(this.shadow, this.ghost, this.aura, this.icon, this.avatar, this.band);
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

  get shown() { return shownName(this.name); }   // on screen; `name` is what everything of theirs is kept under

  setSlot(slot) {
    this.slot = slot;
    const [color, name] = PLAYER_COLORS[slot];
    this.own = this.color = color;   // color: what is on the tank now, own or bought (Game.dress)
    this.name = name;
    this.tex = makeTankTextures(color);   // silhouettes, the same whatever the colour
    this.fit = STANDARD;    // the parts on it (parts.js)
    this.stats = statsOf(STANDARD);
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
    this.fieldsVersion = 0;   // counts changes of the fields
    this.shots = 0;       // shells fired, for the browser test
    this.time = 0;        // simulated seconds
    this.fakePads = [];   // demo bots for testing (?demo=N)
    this.cam = { x: SPAWN_CENTER[0], y: SPAWN_CENTER[1], view: VIEW_MIN * 1.6, t: 0 };
    this.mode = 'battle';   // or 'race', 'coop', 'castle'
    this.battle = 'lobby';  // or 'play': players join, leave and change names before the start only, as in the other modes
    this.tankR = TANK_R;
    this.bank = new Bank();
    this.deeds = new Deeds(this);
    this.how = null;        // the special weapon doing damage just now ('raketa', ...; 'chain': a monster's explosion)
    this.bank.onAnswer = (name, right) => this.deeds.answer(name, right);
    this.bank.onBuy = (name, what) => this.deeds.add(this.players.find(p => p.name === name), what === 'part' ? 'parts' : 'bought');
    this.quiz = null;       // the math break (quiz.js), while it is on
    this.quizClock = 0;     // seconds played since the last one
    this.dt = 0;
    this.paused = null;   // while the help, the settings or the list of maps is open: closes it
  }

  async start() {
    this.map = MAP.data ? await loadMap(MAP.data) : { attribution: MAP.attribution };
    if (MAP.city) this.map = await loadCity(MAP.city, this.map, MAP.photo);
    else if (MAP.photo) this.map.photos = new Photos(MAP.photo, await loadImage(MAP.photo.base + 'plan.webp'), 0, this.map.size);
    // the editor's corrections (tools/server.py saves them): areas opened or blocked, building heights
    this.corrections = !MAP.data ? {} : await fetchRetry(MAP.data + 'corrections.json').then(r => (r.ok ? r.json() : {}), () => ({}));
    this.corrections.areas = this.corrections.areas || [];
    this.corrections.heights = this.corrections.heights || {};
    for (const a of this.corrections.areas) applyAreas(this.map.tank, this.corrections.areas, polygonBounds(a.pts));
    this.updateReach();

    // MSAA smooths the edges of roofs, walls and the 3D models; about 6 ms a frame at a full 4K on integrated graphics (UHD), less
    // at MAX_RENDER_PIXELS. ?aa=0 is without it
    const renderer = this.renderer = new THREE.WebGLRenderer({ antialias: !location.search.includes('aa=0') });
    renderer.setClearColor(0x1a1c18);
    this.container.appendChild(renderer.domElement);
    this.scene = new THREE.Scene();
    // looking straight down, with perspective so buildings lean out toward the screen edges
    this.camera = new THREE.PerspectiveCamera(FOV, 1, 5, 3000);
    this.world = await buildWorld(this.scene, this.map, renderer, this.corrections.heights);
    this.editor = new Editor(this);
    this.destruction = new Destruction(this);
    this.weapons = new Weapons(this);
    this.coop = new Coop(this);
    this.castle = new (MAP.defence === 'wall' ? TownWall : Castle)(this, this.coop);
    this.jumps = new Jumps(this, MAP.jumps);
    await this.bank.link();   // what the dev server keeps of the players' things

    this.outline = makeOutlineTexture();   // round a tank behind a building
    const glow = makeGlowTexture();
    this.treads = new Pool(this.scene, 6000, null, L.treads, Z.treads, THREE.NormalBlending, 0.12);
    this.treads.mesh.material.color.set(0x15120e);
    this.scorches = new Pool(this.scene, 80, makeScorchTexture(), L.scorch, Z.scorch, THREE.NormalBlending);
    this.splats = new Pool(this.scene, 120, splatTexture(), L.splat, Z.scorch, THREE.NormalBlending);
    this.fx = new Pool(this.scene, 500, glow, L.fx, Z.fx, THREE.AdditiveBlending);
    this.fx.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(500 * 3), 3);
    this.fxFree = [...Array(500).keys()];
    this.glow = glow;
    this.snow = new Snow(this);
    this.garage = new Garage(this);
    this.armoury = new Armoury(this);
    this.halls = [this.garage, this.armoury].filter(h => h.ok);   // what tanks can drive into (hall.js)
    this.preview = new Preview();
    this.stunts = new Stunts(this, TANK_SPEED * RACE_PACE, L.marks);
    this.scorches.onAdd = (x, y, size) => this.snow.clear(x, y, size * 0.45);   // a blast blows the snow away

    const params = new URLSearchParams(location.search);
    this.race = new Race(await loadTracks(this.map), +params.get('laps') || LAPS);
    await loadQuestions(PLAYER_COLORS.map(([, name]) => name));   // each player's own (vprasanja/)
    // track markings go on the roof where a track runs through a building
    this.marks = new TrackMarks(this.scene, L.marks, (x, y) => {
      const i = this.destruction.buildingAt(x, y, 0);
      return i < 0 ? null : [i, buildingHeight(this.map.buildings[i], i, this.corrections.heights)];
    });
    this.gates = new Gates(this.scene, L.marks, glow);
    this.powerups = new PowerUps(this.scene, L.wreck, Z.wreck);
    this.loot = new Loot(this.scene, L.wreck, Z.wreck);
    this.powerups.ground = this.loot.ground = (x, y) => this.destruction.heightAt(x, y);
    this.strewLoot();
    addEventListener('keydown', e => this.onKey(e));
    if (params.has('race') && this.race.tracks.length) {
      this.setMode('race');
      this.selectTrack(+params.get('race') - 1);
    } else if (params.has('coop') && this.race.tracks.length) {
      this.setMode('coop');
      this.selectTrack(+params.get('coop') - 1);
    } else if (params.has('castle')) {
      this.setMode('castle');
    }
    const demo = +params.get('demo') || 0;
    for (let i = 0; i < demo; i++) this.addDemoPlayer();
    if (demo && this.mode === 'race') this.startRace();
    if (demo && this.mode === 'battle') this.startBattle();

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

  // the name this controller played as last time if it is free, else the first free one
  freeSlot(padId) {
    const used = new Set(this.players.map(p => p.slot));
    const last = PLAYER_COLORS.findIndex(([, name]) => name === this.bank.padName(padId));
    if (last >= 0 && !used.has(last)) return last;
    return PLAYER_COLORS.findIndex((_, i) => !used.has(i));
  }

  // in a lobby (inLobby) X or R3 (F or C, / or End; at the castle only R3, C, End) switches to the next name (and colour). One
  // that another player has is swapped with them (with six players only two are free), and they get it back when p goes on from it.
  // Whoever is busy at their panel keeps theirs
  rename(p) {
    const n = PLAYER_COLORS.length, s = p.swap;   // s: the last swap, { with, gave, took }
    const back = s && this.players.includes(s.with) && !s.with.desk && s.with.slot === s.gave && p.slot === s.took ? s.with : null;
    for (let k = 1; k < n; k++) {
      const slot = (p.slot + k) % n, holder = this.players.find(q => q !== p && q !== back && q.slot === slot);
      if (holder?.desk) continue;
      const home = back ? s.gave : p.slot;
      back?.setSlot(p.slot);
      holder?.setSlot(home);
      p.setSlot(slot);
      p.swap = holder ? { with: holder, gave: home, took: slot } : null;
      for (const q of new Set([p, back, holder])) if (q) this.renamed(q);
      sound.join();
      return;
    }
  }

  // everything that goes with a player's new name
  renamed(p) {
    this.dress(p);
    p.item = null;
    if (!p.padId.startsWith('demo')) this.bank.setPadName(p.padId, p.name);
    const t = p.tank;
    if (this.mode === 'castle') {   // a tank of the new colour where the players start
      this.castle.place(p, this.players.indexOf(p));
    } else if (t) {
      t.remove(this.scene);
      p.tank = new Tank(this, p, t.x, t.y, t.angle, t.baseHp);
    }
  }

  // too like a colour another player has on, or one of the players' own, playing or not
  clash(p, color) {
    return [...PLAYER_COLORS.map(([c]) => c).filter(c => String(c) !== String(p.own)),
            ...this.players.filter(q => q !== p).map(q => q.color)].some(c => alike(c, color));
  }

  // the player's parts and colour as the bank has them, on their tank too (bots drive the standard one). A mixed colour
  // too like someone else's isn't worn: then it is their own
  dress(p) {
    const fit = p.padId.startsWith('demo') ? STANDARD : this.bank.fitOf(p.name), mix = mixOf(fit);
    p.fit = fit;
    p.stats = statsOf(fit);
    p.color = mix && !this.clash(p, mix) ? mix : p.own;
    if (p.tank?.alive && p.tank.player === p && this.players.includes(p)) p.tank.refit();
  }

  join(padId) {
    const slot = this.freeSlot(padId);
    if (slot < 0) return;
    const p = new Player(padId, slot);
    p.deskTime = this.time;   // the button that joined does nothing else
    this.dress(p);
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
      this.spawn(p);
    }
    sound.join();
  }

  leave(p) {
    if (p.tank) p.tank.remove(this.scene);
    this.players = this.players.filter(q => q !== p);
    if (this.mode === 'coop' && this.coop.state === 'play') {
      if (p.out) this.coop.outPads.add(p.padId);   // leaving and joining again doesn't bring a player back
      if (!this.players.length) this.coop.enter();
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

  // somewhere on screen (around the middle of the map only if there is no room there), away from other tanks
  spawnPoint() {
    const others = this.players.filter(p => p.tank && p.tank.alive).map(p => p.tank);
    const [hw, hh] = this.halfView(this.cam.view);
    const home = MAP.city && others.length ? [this.cam.x, this.cam.y] : SPAWN_CENTER;   // on the big map the others may be a long way off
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
      if (this.indoors(x, y)) continue;
      if (!this.reachable(x, y) || this.map.tank.at(x, y) < TANK_R + 1.5) continue;
      const d = Math.min(1e9, ...others.map(t => Math.hypot(t.x - x, t.y - y)));
      if (d > 30) return [x, y];
      if (d > bestD) { bestD = d; best = [x, y]; }
    }
    return best || SPAWN_CENTER;
  }

  spawn(p) {
    let spot = p.respawnAt;   // back on the bank after the river
    p.respawnAt = null;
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

  // in the mechanic's or the weapon shop: the hall it is, or undefined
  indoors(x, y) { return this.halls?.find(h => h.inside({ x, y })); }

  // is (x, y) on ground tanks can get to from the city centre
  reachable(x, y) {
    const n = this.map.tank.n, c = Math.floor((x - this.map.x0) / GRID_RES), r = Math.floor((y - this.map.y0) / GRID_RES);
    return c >= 0 && r >= 0 && c < n && r < n && !!this.reach[r * n + c];
  }

  // ------------------------------------------------------------------ modes and races

  onKey(e) {
    if (this.editor?.active) return;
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
    if ((this.shopOpen() || this.players.some(p => p.desk instanceof Workshop)) && this.deskKey(e)) return;   // the mechanic works in the lobby too
    if (e.code === 'Tab') {
      e.preventDefault();
      this.nextMode();   // not while a race or co-op game is on
    } else if (e.code === 'KeyP') {
      this.pickMap();
    } else if (e.code === 'KeyN') {
      if (!e.repeat) this.snow.toggle();
    } else {
      const digit = /^(Digit|Numpad)(\d)$/.exec(e.code);
      if (digit) this.selectTrack((+digit[2] + 9) % 10);
      else if (e.code === 'PageDown') this.selectTrack(this.race.index + 1);
      else if (e.code === 'PageUp') this.selectTrack(this.race.index - 1);
      else if (e.code === 'Enter' || e.code === 'NumpadEnter') this.startOrAbort();   // the keyboard's Start
    }
  }

  // M opens the left keyboard player's questions and shop, L the right one's (either, if there is only
  // one); while a panel is open digits and Enter answer in it, and in its shop a digit buys and Enter asks another
  // question. Returns true when the key was for a panel
  deskKey(e) {
    const kb = this.players.filter(p => ['kb1', 'kb2'].includes(this.pad(p)?.kind));
    if (e.code === 'KeyM' || e.code === 'KeyL') {
      const p = kb.length === 1 ? kb[0] : kb.find(p => this.pad(p).kind === (e.code === 'KeyM' ? 'kb1' : 'kb2'));
      if (p && !e.repeat) this.toggleDesk(p);
      return true;
    }
    const open = kb.find(p => p.desk), padOf = p => this.livePad(p), digit = /^(Digit|Numpad)(\d)$/.exec(e.code);
    if (!open) return false;
    if (open.desk instanceof Workshop) {
      const k = digit ? +digit[2] : { Enter: 'enter', NumpadEnter: 'enter', Backspace: 'backspace' }[e.code];
      if (e.code === 'Escape') { if (open.desk.back()) open.desk = null; }
      else if (k == null) return false;
      else if (!e.repeat || (digit && open.desk.mixing)) open.desk.key(k, padOf);
      e.preventDefault();
      return true;
    }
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

  // buttons any controller may press, joined or not: Y mode, LB/RB track, Start starts or stops a game (the only way
  // to stop one), Back the player's own shop
  handleMenu(pad) {
    const pr = pad.pressed;
    if (pr.has('y')) this.nextMode();
    if (pr.has('map')) this.pickMap();
    if (pr.has('lb')) this.selectTrack(this.race.index - 1);   // none in battle
    if (pr.has('rb')) this.selectTrack(this.race.index + 1);
    if (pr.has('start') && pad.kind !== 'kb1' && pad.kind !== 'kb2') this.startOrAbort();   // keyboards: Enter in onKey
    if (pr.has('back')) {
      const p = this.players.find(q => q.padId === pad.id);
      if (p) this.toggleDesk(p);
    }
  }

  // between games: the same in every mode, players come, go and change names (X, R3; F, C; /, End) and LB / RB pick the
  // track; special weapons rest then (Weapons.control)
  inLobby() {
    if (this.mode === 'battle') return this.battle === 'lobby';
    if (this.mode === 'race') return this.race.state === 'lobby' || this.race.state === 'done';
    if (this.mode === 'coop') return this.coop.state !== 'play';
    return !this.castle.playing;
  }

  // false only in the battle's lobby, where nobody fires or picks up boxes
  battleOn() { return this.mode !== 'battle' || this.battle === 'play'; }

  // a game going on (a race's countdown included): only Start (Enter) stops it
  running() {
    if (this.mode === 'battle') return this.battle === 'play';
    if (this.mode === 'race') return this.race.state === 'countdown' || this.race.state === 'racing';
    if (this.mode === 'castle') return this.castle.playing;
    return this.mode === 'coop' && this.coop.state === 'play';
  }

  startOrAbort() {
    const c = this.castle;
    if (this.mode === 'castle') {   // preparing: on with the wave; during one it stops the game (not by a late press)
      if (c.state === 'prepare') c.startWave();
      else if (!c.playing) {
        c.start();
        this.deeds.begin();
      }
      else if (c.waveTime > 3) c.enter();
      return;
    }
    if (this.mode === 'battle') {
      if (this.running()) this.stopBattle(); else this.startBattle();
    } else if (this.running()) this.abortRace();
    else if (this.mode === 'race') this.startRace();
    else this.startCoop();
  }

  // the shop is open during a battle and during castle defence only, for each player on their own
  shopOpen() { return this.mode === 'battle' ? this.battle === 'play' : this.mode === 'castle' && this.castle.playing; }

  // open or close player p's own questions and shop at the edge of the screen (main.js draws it). Nobody stops for it,
  // its owner neither: a controller works it with the D-pad, A and B while the sticks and triggers drive and fire; a
  // keyboard player with digits, Enter, Backspace and Esc (deskKey) while driving as usual
  toggleDesk(p) {
    if (p.padId.startsWith('demo')) return;
    if (p.desk) {
      p.desk = null;
      return;
    }
    const hall = p.tank?.alive && p.tank.bay >= 0 && this.indoors(p.tank.x, p.tank.y);
    if (hall) {   // at the mechanic's or in the weapon shop: the menu there again
      hall.serve(p);
      return;
    }
    if (!this.shopOpen()) {   // no shop now: between games their achievements (trophies.js)
      if (this.inLobby()) this.hud.trophies?.toggle(true, p.name);
      return;
    }
    // traps in castle defence only; a battle's weapons are in the weapon shop where there is one: only questions here (the user's wish)
    const tiles = this.mode === 'castle' ? CASTLE_SHOP : this.armoury.ok ? null : SHOP;
    if (!p.ownQuiz || p.ownQuiz.slots[0].player !== p) {
      p.ownQuiz = new Quiz([p], this.bank, { good: sound.good, bad: sound.bad, tick: sound.tick, buy: sound.buy }, tiles);
    }
    const slot = p.ownQuiz.slots[0];
    if (slot.shop !== tiles) Object.assign(slot, { shop: tiles, tile: 0 });
    if (!tiles && slot.mode !== 'question') this.askOn(slot);
    p.desk = p.ownQuiz;
    sound.tick();
  }

  // a panel of questions only: the next one, on and on until it is closed
  askOn(slot) {
    Object.assign(slot, { mode: 'question', msg: null, done: 0 });
    slot.newQuestion();
  }

  updateDesks(dt) {
    for (const p of this.players) {
      if (!p.desk) continue;
      const pad = this.livePad(p), slot = p.desk.slots?.[0];   // none at the mechanic's (workshop.js)
      if (!pad || !(p.desk instanceof Workshop || this.shopOpen())) { p.desk = null; continue; }   // the mechanic works in the lobby too
      p.deskTime = this.time;   // its buttons are used up for this frame (handleJoins)
      if (pad.pressed.has('b')) {
        if (slot || p.desk.back()) p.desk = null;
        continue;
      }
      // what of the controller is the panel's: the D-pad and A (a keyboard's go through deskKey)
      const pr = new Set(), map = { dup: 'up', ddown: 'down', dleft: 'left', dright: 'right', a: 'a' };
      if (pad.kind === 'pad') for (const [k, v] of Object.entries(map)) if (pad.pressed.has(k)) pr.add(v);
      if (!slot) {
        p.desk.update(dt, pad, pr);
        continue;
      }
      p.desk.update(dt, () => ({ kind: pad.kind, pressed: pr }));
      if (!slot.shop && slot.mode === 'finished') this.askOn(slot);
      else if (slot.mode === 'finished') {   // NAPREJ: back to the tank; the shop stays open for next time
        slot.mode = 'shop';
        slot.tile = 0;
        p.desk = null;
      }
    }
  }

  // Y or Tab: battle -> race -> co-op -> castle -> battle, between games
  nextMode() {
    if (this.running()) return;
    const i = MODES.indexOf(this.mode);
    for (let k = 1; k <= MODES.length; k++) {
      const m = MODES[(i + k) % MODES.length];
      if (m === 'battle' || (m === 'castle' ? this.castle.ok : this.race.tracks.length)) return this.setMode(m);
    }
  }

  // battle: in the lobby tanks drive around but don't fire; the start brings new tanks, no points and a whole city
  startBattle() {
    if (this.mode !== 'battle' || this.battle === 'play' || !this.players.length) return;
    this.battle = 'play';
    this.weapons.clear();
    this.destruction.restoreAll();
    this.strewLoot();
    for (const p of this.players) p.score = 0;
    this.deeds.begin();
    this.toCentre();
    sound.join();
  }

  // battle: everyone in new tanks around the middle of the map (Tromostovje, Tartinijev trg), wherever the camera was
  // (up at the castle, along a race): spawnPoint looks for room on screen
  toCentre() {
    Object.assign(this.cam, { x: SPAWN_CENTER[0], y: SPAWN_CENTER[1], view: VIEW_MIN });
    for (const p of this.players) {
      p.respawnAt = null;
      if (p.tank) p.tank.remove(this.scene);
      p.tank = null;
    }
    for (const p of this.players) this.spawn(p);
  }

  // back to the lobby; the points stay up until the next start
  stopBattle() {
    this.battle = 'lobby';
    this.weapons.clear();
    for (const b of this.bullets) this.scene.remove(b.mesh);
    this.bullets = [];
  }

  // co-op: a game in the lobby or after the end starts (again) from the start of the route
  startCoop() {
    if (this.mode !== 'coop' || this.coop.state === 'play' || !this.players.length) return;
    this.weapons.clear();
    this.coop.start();
    this.deeds.begin();
  }

  setMode(mode) {
    if (mode === this.mode || (mode === 'castle' ? !this.castle.ok : mode !== 'battle' && !this.race.tracks.length)) return;
    const was = this.mode;
    this.mode = mode;
    this.battle = 'lobby';
    for (const h of this.halls) h.setOpen(false);
    this.weapons.clear();
    for (const b of this.bullets) this.scene.remove(b.mesh);
    this.bullets = [];
    for (const p of this.players) p.boost = 0;
    this.destruction.restoreAll();   // every mode starts with the city whole
    this.race.state = 'lobby';
    this.showTrack(mode === 'race' ? this.race.track : null);
    if (mode !== 'coop') this.strewLoot();   // co-op's enter does it
    this.jumps.show(mode === 'battle' || mode === 'race');   // co-op's camera wouldn't wait on the other bank
    if (mode === 'race') this.toGrid();
    if (was === 'coop' || was === 'castle') {   // everyone in again, with normal tanks
      this[was].leave();
      for (const p of this.players) {
        p.out = false;
        if (p.tank) p.tank.remove(this.scene);
        p.tank = null;
      }
      if (mode === 'race') this.toGrid();
    }
    if (mode === 'battle') this.toCentre();
    if (mode === 'coop') this.coop.enter();
    if (mode === 'castle') this.castle.enter();
    if (this.fakePads.length) this.startBattle();   // bots don't wait
    sound.join();
  }

  // boxes around town in battle, on a map that has them (maps.js), and along the route in co-op
  strewLoot() {
    if (this.mode === 'coop') {
      return this.loot.along(this.coop.route, (x, y) => this.map.tank.at(x, y) > TANK_R + 0.35 && this.map.water.at(x, y) > 2.5 && this.reachable(x, y));
    }
    if (this.mode !== 'battle' || !MAP.loot) return this.loot.show(null);
    this.loot.scatter(MAP.loot.boxes, () => {
      for (let k = 0; k < 60; k++) {
        const a = rand(0, Math.PI * 2), r = Math.sqrt(Math.random()) * MAP.loot.radius;
        const x = SPAWN_CENTER[0] + Math.cos(a) * r, y = SPAWN_CENTER[1] + Math.sin(a) * r;
        if (this.reachable(x, y) && this.map.tank.at(x, y) > TANK_R + 0.35 && this.map.water.at(x, y) > 2.5) return [x, y];
      }
      return null;
    });
  }

  // the list of maps (mapmenu.js): L3 or P in a lobby or before anyone has joined, or its button (main.js) while no game is running
  pickMap(sure = false) {
    if (this.running() || this.quiz || (!sure && this.players.length && !this.inLobby())) return;
    this.hud.maps?.toggle(true, sure ? 0 : 1);
  }

  selectTrack(i) {
    const r = this.race, n = r.tracks.length;
    if (this.mode === 'coop' && n && this.coop.state !== 'play') {   // the co-op route
      r.index = ((i % n) + n) % n;
      this.coop.enter();
      return;
    }
    if (this.mode !== 'race' || !n || (r.state !== 'lobby' && r.state !== 'done')) return;
    r.index = ((i % n) + n) % n;
    r.state = 'lobby';
    this.showTrack(r.track);
    this.toGrid();
  }

  showTrack(track) {
    this.marks.show(track);
    this.gates.show(track);
    this.stunts.show(this.mode === 'race' || this.editor.active ? track : null);   // not on the co-op route
    this.powerups.show(track, (x, y) => (this.stunts.near(x, y) ? 0 : this.map.tank.at(x, y)));
  }

  // everyone back behind the start line
  toGrid() {
    for (const b of this.bullets) this.scene.remove(b.mesh);
    this.bullets = [];
    this.weapons.clear();
    this.powerups.reset();
    this.stunts.reset();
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
    this.deeds.begin();
    sound.join();
  }

  abortRace() {
    if (this.mode === 'coop' && this.coop.state !== 'lobby') {
      this.weapons.clear();
      this.coop.enter();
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
        // every 2 m of the way since the last step: at the end of a chain of turbo pads a tank covers up to 9 m in one
        const k = p.tank, [ox, oy] = k?.raceAt || [0, 0], far = k ? Math.hypot(k.x - ox, k.y - oy) : 0;
        const parts = k?.raceAt && far < 12 ? Math.max(1, Math.ceil(far / 2)) : 1;
        let done = false;
        if (k && k.alive && !k.sinking) {
          for (let i = parts - 1; i >= 0 && !done; i--) done = r.progress(p, k.x - (k.x - ox) * i / parts, k.y - (k.y - oy) * i / parts);
          k.raceAt = [k.x, k.y];
        }
        if (p.race.next !== before || done) this.gatePassed(p, r.track.checkpoints[before]);
        // a gate missed: back to it, or the tank blows up and comes back before it (Race.pastGate)
        const t = p.tank, past = t && t.alive && !t.sinking ? r.pastGate(p, t.x, t.y) : 0;
        if (past > MISS_LIMIT) {
          this.killTank(t);   // (which spoils a clean race too)
          p.label = { text: 'ZGREŠENA VRATA!', time: this.time };
          this.missed = (this.missed || 0) + 1;
        } else if (past > MISS_WARN && (!p.label || this.time - p.label.time > 2.5)) {
          p.label = { text: 'NAZAJ NA VRATA!', time: this.time };
          sound.bad();
        }
        if (done) {
          p.race.place = this.players.filter(q => q.race.finished != null).length;
          if (p.race.place === 1) {
            p.score++;
            r.finishTimer = FINISH_WAIT;
          }
          this.deeds.finished(p);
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

  // everyone at a controller or keyboard (not demo bots) answers questions for coins; the shop is not here (toggleDesk)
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
    // players come, go and change names in a lobby only
    for (const pad of this.input.pads.values()) {
      const p = this.players.find(q => q.padId === pad.id);
      if (p && (p.desk || p.deskTime === this.time) && !pad.pressed.has('back')) {   // busy with their questions (updateDesks)
        if (this.inLobby() && pad.pressed.has('start')) this.startOrAbort();   // at the mechanic's: Start still starts
        continue;
      }
      this.handleMenu(pad);
      if (!this.inLobby()) continue;
      if (!p && pad.pressed.has('a')) this.join(pad.id);
      else if (p && pad.pressed.has('b')) this.leave(p);
      // X is idle here, but at the castle it lays mines until the very end: there only R3, C and End (the user's wish)
      else if (p && (pad.pressed.has('rename') || (pad.pressed.has('special') && this.mode !== 'castle'))) this.rename(p);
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
    this.reach = this.map.reach ||   // the big map has it worked out beforehand
      reachable(this.map.tank, this.map.water, SPAWN_CENTER[0], SPAWN_CENTER[1], TANK_R + 0.3);
  }

  // re-run the corrections over a changed area (metres) and refresh what depends on the field
  // (correction areas first, then rubble from destruction.js; shells see only the rubble). reach: false skips the
  // full-map flood fill, for changes that only open space (they never make a spawn spot invalid)
  refreshArea(bounds, { reach = true } = {}) {
    const [ground, air] = this.fieldAreas(this.destruction.areas());
    const range = applyAreas(this.map.tank, ground, bounds);
    applyAreas(this.map.shot, air, bounds);
    this.fieldsChanged(range);
    if (reach) this.updateReach();
  }

  // what changes the tank field and the shell field, in order
  fieldAreas(rubble) {
    return [[...this.corrections.areas, ...rubble, ...this.castle.ground(), ...(this.halls || []).flatMap(h => h.ground())],
            [...rubble, ...this.castle.areas()]];
  }

  fieldsChanged(range) {
    this.fieldsVersion++;   // what destruction.js has half worked out is out of date
    updateFieldTexture(this.renderer, this.world.fieldTex, this.map, range);
  }

  // refreshArea bit by bit: a generator whose result goes to commitFields, as long as fieldsVersion is still the same
  * solveFields(bounds, rubble) {
    const [ground, air] = this.fieldAreas(rubble);
    return [yield* solveAreas(this.map.tank, ground, bounds), yield* solveAreas(this.map.shot, air, bounds)];
  }

  commitFields([ground, air]) {
    commitAreas(this.map.shot, air);
    this.fieldsChanged(commitAreas(this.map.tank, ground));
  }

  update(dt) {
    if (this.editor.active) {   // the game holds still while editing
      this.editor.update(dt);
      this.updateEngines(true);
      return;
    }
    if (this.paused) {   // the help or the settings are open (help.js, settings.js): a controller's B closes them
      this.input.poll();
      this.updateEngines(true);
      for (const p of this.input.pads.values()) {
        if (!this.paused || p.kind !== 'pad') continue;
        if (this.paused.pad) this.paused.pad(p);   // the list of maps (mapmenu.js)
        else if (p.pressed.has('b')) this.paused();
      }
      return;
    }
    this.time += dt;
    this.dt = dt;
    this.snow.update(dt);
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
    this.updateDesks(dt);   // before handleJoins: B closes a panel, not the game
    this.handleJoins();
    this.updateRace(dt);
    const tanks = this.players.map(p => p.tank).filter(t => t && t.alive && !t.sinking);
    const bounds = this.viewBounds();
    // before the start of a race everyone waits on the grid
    const waiting = this.mode === 'race' && this.race.state !== 'racing';
    const pace = this.mode === 'race' ? RACE_PACE : 1, top = TANK_SPEED * pace;
    for (const t of this.players.map(p => p.tank)) {
      if (t && t.alive && t.sinking) this.sink(t, dt);
    }
    for (const t of tanks) {
      const held = waiting || !!t.flight;   // flying their plane (plane.js): the tank stands still
      // their own panel open: a controller drives with the left stick and fires with RT / RB, as the D-pad
      // and A work the panel (updateDesks); a keyboard player answers with digits and Enter (deskKey)
      const pad = this.pad(t.player), desk = !!t.player.desk && pad?.kind === 'pad', fire = desk ? 'shoot' : 'fire';
      const field = this.mode === 'castle' ? this.castle.fieldFor(t) : this.map.tank;
      const boost = 1 + (CATCHUP - 1) * t.player.boost;   // 1 to CATCHUP
      t.cooldown -= dt;
      t.flash -= dt;
      t.cheer -= dt;
      t.kick = Math.max(0, t.kick - dt * 6);
      t.invuln -= dt;
      t.turbo -= dt;
      t.chill -= dt;
      t.dirt -= dt;
      const rush = this.stunts.rush(t, dt);
      t.shield -= dt;
      t.grace -= dt;
      const { stats } = t, housed = !!t.housed;   // housed: at the mechanic's or in the weapon shop (hall.js), where nobody fires
      if (t.ammo < AMMO_MAX) {
        t.reload += dt * boost;
        if (t.reload >= AMMO_TIME * stats.refill) {
          t.ammo++;
          t.reload = 0;
        }
      } else {
        t.reload = 0;
      }
      t.speedNow = 0;
      if (!pad) { t.go = 0; continue; }
      const [mx, my] = held || t.carried || t.bound || t.fly ? [0, 0] : desk ? pad.stick : pad.move;   // carried: in a bad Santa's hands (coop.js); bound: a snake round it
      let push = 0;   // the share of full speed the driver wants
      if (mx || my) {
        const target = Math.atan2(-my, mx);   // pads are y-down, the map is y-up
        t.angle = approachAngle(t.angle, target, TURN_SPEED * stats.turn * (t.dirt > 0 ? DIRTY : 1) * pace * boost * dt);
        push = Math.min(1, Math.hypot(mx, my)) * Math.max(0, Math.cos(angleDiff(t.angle, target)));
      }
      if (held || t.carried || t.bound) t.go = 0;
      else if (!t.fly) t.go = push > t.go ? Math.min(push, t.go + dt * stats.accel / PICK_UP) : Math.max(push, t.go - dt / BRAKE);
      if (!stats.slide || t.go < 0.05 || t.fly) t.way = t.angle;
      else t.way += angleDiff(t.way, t.angle) * (1 - Math.exp(-dt / stats.slide));
      if (t.go > 0 && !t.fly) {
        const own = top * stats.speed * (t.chill > 0 ? CHILLED : 1);
        const speed = Math.min(top * CHAIN[CHAIN.length - 1],
                               own * Math.min(Math.max(MAX_SPEED, rush), boost * Math.max(rush, t.turbo > 0 ? TURBO_SPEED : 1)));
        const fwd = speed * t.go;
        const ox = t.x, oy = t.y;
        // in steps of at most 0.4 m, so a fast tank can't pass through a corner or jump the river bank
        const dist = fwd * dt, steps = Math.max(1, Math.ceil(dist / 0.4));
        const sx = Math.cos(t.way) * dist / steps, sy = Math.sin(t.way) * dist / steps;
        for (let k = 0; k < steps; k++) {
          [t.x, t.y] = field.collideCircle(t.x + sx, t.y + sy, TANK_R);
          if (bounds && this.mode !== 'coop') {   // camera fully zoomed out: keep everyone on screen
            t.x = Math.min(Math.max(t.x, bounds[0]), bounds[2]);
            t.y = Math.min(Math.max(t.y, bounds[1]), bounds[3]);
          }
          this.stunts.roll(t);
          // (jumps are for every tank alike: a slower one's full speed counts as full)
          if (this.jumps.launch(t, Math.min(Math.max(fwd, fwd / stats.speed), top * TURBO_SPEED), TANK_SPEED) || this.stunts.launch(t, fwd)) break;
          // the river: firmly on land remembers the spot, the centre over the water means falling in
          const wet = this.map.water.at(t.x, t.y);
          if (wet > TANK_R + 0.6) t.safe = [t.x, t.y];
          else if (wet < -0.2) {
            this.fallIn(t);
            break;
          }
        }
        if (fwd > own * 1.15 && Math.random() < dt * 30) {   // exhaust when going faster than normal
          const c = Math.cos(t.angle), s = Math.sin(t.angle);
          this.burst(t.x - c * 1.6, t.y - s * 1.6, 1, t.turbo > 0 ? [255, 150, 50] : [120, 190, 255], 3, 0.35, 1.4);
        }
        const moved = Math.hypot(t.x - ox, t.y - oy);
        t.speedNow = moved / dt;
        t.tread += moved;
        t.treadPhase += moved;
        this.deeds.drove(t, moved);
        if (t.tread > 0.6 * TANK_SCALE) {
          const long = Math.max(0.9 * TANK_SCALE, t.tread + 0.3);   // the marks in the snow join up at any speed
          t.tread = 0;
          const c = Math.cos(t.angle), s = Math.sin(t.angle);
          for (const side of [-1.35 * DRAW_SCALE, 1.35 * DRAW_SCALE]) {
            this.treads.add(t.x - s * side, t.y + c * side, t.angle, 0.7 * TANK_SCALE, 0.9 * TANK_SCALE);
            if (!t.z && !housed) this.snow.track(t.x - s * side, t.y + c * side, t.angle, long, 0.95 * TANK_SCALE);
          }
        }
      }
      if (t.flight) ;   // the stick is the plane's
      else if (pad.aim != null) t.turret = approachAngle(t.turret, -pad.aim, TURRET_SPEED * dt);
      else if (pad.turretRot) t.turret -= pad.turretRot * KB_TURRET_SPEED * dt;
      if (stats.aim && !held && !housed) autoAim(this, t, dt, pad.aim != null || !!pad.turretRot, BULLET_SPEED * stats.shell + this.carry(t, t.turret));
      if (stats.zap && !held && !housed && !t.sinking && t.alive && this.running()) autoZap(this, t, dt);
      if (stats.mend && t.alive && !t.sinking) autoMend(this, t, dt);
      if (!held && !housed && this.battleOn() && !t.sinking && pad.held.has(fire) && t.cooldown <= 0) {
        if (t.ammo > 0) this.fire(t, boost);
        else if (!t.clicked) sound.wall();   // empty
        t.clicked = true;
      }
      if (!pad.held.has(fire)) t.clicked = false;
      if (!this.battleOn() && pad.pressed.has(fire) && t.player.deskTime !== this.time) this.tooSoon = this.time;   // main.js says why nothing happens
      if (housed && t.aim != null) this.weapons.release(t, true);
      if (!t.sinking && !housed) this.weapons.control(t, pad, held);
    }
    this.jumps.update(dt);
    this.stunts.update(dt);
    const takers = !this.battleOn() || (this.mode === 'coop' && this.coop.state !== 'play') ? [] : tanks.filter(t => !t.fly && !t.sinking);
    for (const [t, type] of this.loot.update(dt, this.time, takers)) this.openBox(t, type);
    if (this.mode === 'race' && this.race.state === 'racing') {
      for (const [t, type] of this.powerups.update(dt, this.time, tanks.filter(t => !t.fly), t => t.player.boost)) this.openBox(t, type);
    } else {
      this.powerups.update(dt, this.time, [], () => 0);
    }
    // keep tanks from overlapping each other
    for (let i = 0; i < tanks.length; i++) {
      for (let j = i + 1; j < tanks.length; j++) {
        const a = tanks[i], b = tanks[j];
        const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy);
        if (Math.abs(a.z - b.z) > 2 || a.fly || b.fly) continue;   // one on the castle walls or in the air, one below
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
    for (const h of this.halls) h.update(dt);
    this.updateBullets(dt);
    this.weapons.update(dt);
    this.destruction.update(dt);
    this.marks.update(i => this.destruction.state[i].phase, (x, y) => this.destruction.heightAt(x, y));
    this.updateParticles(dt);
    this.updateCamera(dt);
    this.updateEngines(false);
    this.deeds.update(dt);
  }

  // engine sound for every tank on the road: pitch from its speed, panned by where it is on screen
  updateEngines(mute) {
    const live = this.players.map(p => p.tank).filter(t => t && t.alive && !t.sinking);
    const [hw] = this.halfView(this.cam.view);
    const dt = Math.max(1e-3, this.dt || 1 / 60);
    for (const t of live) {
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
  // m/s that tank t's own driving adds to what it fires at angle a: only along the shot, so it still goes where the barrel
  // points, and never less than nothing, so firing back or sideways is as ever
  carry(t, a) {
    const v = t.fly ? t.fly.v || t.fly.speed : t.speedNow || 0;
    return CARRY * v * Math.max(0, Math.cos(a - t.way));
  }

  fire(t, boost = 1) {
    t.cooldown = FIRE_COOLDOWN * t.stats.cool / boost;
    t.ammo--;
    t.kick = 1;
    t.cheer = 0;   // the turret back where it really points
    this.shots++;
    const racing = this.mode === 'race' && this.race.state === 'racing';
    const smear = t.dirt > 0 ? DIRT_STRAY * (Math.random() * 2 - 1) : 0;
    const stray = smear + (racing ? SPREAD * (1 - t.player.boost) * (Math.random() + Math.random() - 1) : 0);
    const { stats } = t, triple = t.triple > 0, tint = partOf('gun', t.player.fit.gun)?.tint || t.player.color;
    if (triple) t.triple--;
    this.deeds.did(t.player, 'shots');
    // the angles of all it fires at once, off the turret's
    const fan = stats.pellets || triple ? Math.max(triple ? 3 : 1, stats.pellets + (triple ? 2 : 0)) : 1, gap = stats.pellets ? FAN : TRIPLE_ANGLE;
    const ways = Array.from({ length: fan }, (_, i) => (i - (fan - 1) / 2) * gap);
    if (stats.back) ways.push(Math.PI);
    const own = BULLET_SPEED * stats.shell, life = BULLET_LIFE * stats.range / stats.shell;
    const counted = { left: ways.length, done: false };   // one shot, for the achievements
    const snake = t.bound;
    if (snake) this.deeds.shell({ owner: t, counted, struck: new Set([snake]) });
    for (const da of ways) {
      if (t.bound) {   // whatever it fires goes into the snake round it
        this.burst(t.x + Math.cos(t.turret + da) * 2, t.y + Math.sin(t.turret + da) * 2, 8, tint, 8, 0.3, 1.4);
        this.horde.hurt(t.bound, 1, t);
        if (snake.dead) snake.prey = t.bound = null;
        continue;
      }
      const from = t.turret + (da === Math.PI ? da : 0), c0 = Math.cos(from), s0 = Math.sin(from);
      let x = t.x + c0 * 2.4 * TANK_SCALE, y = t.y + s0 * 2.4 * TANK_SCALE;
      if (t.z > 0) [x, y] = this.castle.below(x, y, t.z + 1);
      else if (this.map.shot.at(x, y) < BULLET_R) { x = t.x; y = t.y; }   // barrel inside a wall
      const a = t.turret + stray + da + stats.stray * (Math.random() * 2 - 1), c = Math.cos(a), s = Math.sin(a), fast = own + this.carry(t, a);
      const size = (stats.splash ? 2.8 : stats.pellets ? 1.3 : 1.8) * TANK_SCALE;
      const mesh = quad(size, size, this.glow, { blending: THREE.AdditiveBlending, depthTest: !this.over });
      mesh.material.color.setRGB(...tint.map(v => Math.min(1, v / 255 + (tint === t.player.color ? 0.45 : 0.1))));
      mesh.renderOrder = L.bullet;
      this.scene.add(mesh);
      this.bullets.push({ x, y, vx: c * fast, vy: s * fast, life, bounces: stats.splash ? 0 : stats.bounces || BULLET_BOUNCES,
                          owner: t, bounced: false, mesh, over: t.z > 0 ? HIGH_CLEAR : 0, stats, tint, counted, struck: null });
      this.burst(x, y, 4, tint, 6, 0.15, 1.2);
    }
    sound.shot();
    this.pad(t.player)?.rumble(0.2, 0.4, 60);
  }

  updateBullets(dt) {
    const tanks = this.players.map(p => p.tank).filter(t => t && t.alive && !t.sinking);
    for (const b of this.bullets) {
      const { stats } = b;
      if (stats.seek) this.seek(b, dt);
      const fast = Math.hypot(b.vx, b.vy), steps = Math.ceil(fast * dt / 0.3);
      b.life -= dt;
      if (b.life <= 0) b.dead = true;
      if ((stats.pierce || stats.splash || stats.chill) && Math.random() < dt * 40) this.burst(b.x, b.y, 1, b.tint, 2, 0.3, 1.3);   // its trail
      for (let k = 0; k < steps && !b.dead; k++) {
        b.x += b.vx * dt / steps;
        b.y += b.vy * dt / steps;
        if (b.over > 0) b.over -= fast * dt / steps;   // still over the low roofs and walls below the castle
        else if (this.map.shot.at(b.x, b.y) < BULLET_R) {
          if (b.bounces-- > 0) {
            const [nx, ny] = this.map.shot.normal(b.x, b.y);
            const dot = b.vx * nx + b.vy * ny;
            if (dot < 0) { b.vx -= 2 * dot * nx; b.vy -= 2 * dot * ny; }
            [b.x, b.y] = this.map.shot.collideCircle(b.x, b.y, BULLET_R);
            b.bounced = true;
            sound.wall();
          } else {
            b.dead = true;
            this.burst(b.x, b.y, 8, [255, 200, 120], 10, 0.25, 0.9);
          }
          for (let i = 0; i < (stats.wall || 1); i++) this.destruction.hit(b.x, b.y, b.owner);
        }
        if (this.horde) {   // no friendly fire: shells only hit zombies
          const z = !b.dead && this.horde.zombieAt(b.x, b.y, BULLET_R, b.struck, b.owner);
          if (z) this.strike(b, z);
          continue;
        }
        for (const t of tanks) {
          if (b.dead || (t === b.owner && !b.bounced) || !t.alive || b.struck?.has(t)) continue;
          if (Math.hypot(t.x - b.x, t.y - b.y) < TANK_R + BULLET_R) this.strike(b, t);
        }
      }
      b.mesh.position.set(b.x, b.y, Z.bullet + this.destruction.heightAt(b.x, b.y));
      if (b.dead && stats.splash) this.splash(b);
    }
    for (const b of this.bullets.filter(b => b.dead)) {
      this.scene.remove(b.mesh);
      this.deeds.shell(b);
    }
    this.bullets = this.bullets.filter(b => !b.dead);
  }

  // shell b has hit o, a tank or a monster
  strike(b, o) {
    const { stats } = b, mine = o === b.owner;
    if (!mine) (b.struck ||= new Set()).add(o);   // (one's own shell coming back is no hit)
    if (!stats.pierce || mine) b.dead = true;
    if (o instanceof Tank) this.hitTank(o, b.owner, 1, b);
    else this.horde.hurt(o, 1, b.owner);
    if (!stats.chill) return;
    this.burst(o.x, o.y, 12, b.tint, 5, 0.6, 1.8);
    if (!(o instanceof Tank)) o.slow = Math.max(o.slow || 0, stats.chill * 1.5);
    else if (!o.housed && !(o.grace > 0) && !(o.shield > 0)) o.chill = stats.chill;
  }

  // a shell that bursts: everyone near it but whoever it hit already
  splash(b) {
    this.burst(b.x, b.y, 24, [255, 160, 60], 14, 0.45, 2.6);
    this.burst(b.x, b.y, 8, [255, 240, 200], 6, 0.25, 3.4);
    this.scorches.add(b.x, b.y, rand(0, 6.3), 5, 5);
    sound.boom();
    for (const o of this.weapons.foes(b.owner)) {
      if (b.struck?.has(o) || Math.hypot(o.x - b.x, o.y - b.y) > b.stats.splash + o.r) continue;
      (b.struck ||= new Set()).add(o);
      this.damage(o, 1, b.owner);
    }
  }

  // a shell that turns after the nearest enemy ahead of it
  seek(b, dt) {
    const way = Math.atan2(b.vy, b.vx);
    let best = null, bestD = SEEK_RANGE;
    for (const o of this.weapons.foes(b.owner)) {
      if (o.housed || o.under || o.falling) continue;
      const d = Math.hypot(o.x - b.x, o.y - b.y);
      if (d < bestD && Math.abs(angleDiff(way, Math.atan2(o.y - b.y, o.x - b.x))) < SEEK_CONE) { best = o; bestD = d; }
    }
    if (!best) return;
    const a = approachAngle(way, Math.atan2(best.y - b.y, best.x - b.x), b.stats.seek * dt), v = Math.hypot(b.vx, b.vy);
    b.vx = Math.cos(a) * v;
    b.vy = Math.sin(a) * v;
  }

  // a ? box driven over
  openBox(t, type) {
    this.deeds.did(t.player, 'boxes');
    this.powerUp(t, type);
  }

  powerUp(t, type) {
    const loot = LOOT[type], own = t.player.padId.startsWith('demo') ? null : this.bank;   // bots keep none
    if (loot?.coins) own?.earn(t.player.name, loot.coins);
    else if (loot) own?.give(t.player.name, loot.item, 1);
    else if (type === 'turbo') t.turbo = TURBO_TIME;
    else if (type === 'shield') t.shield = SHIELD_TIME;
    else if (type === 'triple') t.triple = TRIPLE_SHOTS;
    else if (type === 'repair') t.hp = t.maxHp;
    else if (type === 'ammo') t.ammo = AMMO_MAX;
    if (type === 'triple' || type === 'ammo') t.ammo = Math.max(t.ammo, TRIPLE_SHOTS);
    t.player.label = { text: (loot || POWERUPS[type]).label, time: this.time };
    this.burst(t.x, t.y, 18, [255, 210, 80], 10, 0.4, 1.6);
    sound.join();
    this.pad(t.player)?.rumble(0.3, 0.5, 120);
  }

  // what special weapons can hurt (weapons.js): live tanks; zombies in co-op
  targets() {
    const tanks = this.players.map(p => p.tank).filter(t => t && t.alive && !t.sinking);
    return this.horde ? [...tanks, ...this.horde.zombies.filter(z => !z.dead)] : tanks;
  }

  // may a weapon fired by tank `by` hurt target o: in co-op only zombies, but for the mosquito on that very tank
  foe(by, o) {
    return o !== by && !o.rider && !(o.host && o.host === by) && (!this.horde || !(o instanceof Tank));
  }

  // how: the special weapon it is from, for the achievements
  damage(o, dmg, by, how = null) {
    this.how = how;
    if (o instanceof Tank) this.hitTank(o, by, dmg);
    else this.horde.hurt(o, dmg, by);
    this.how = null;
  }

  // shell: the one that hit it, if it was one
  hitTank(t, by, dmg = 1, shell = null) {
    if (!t.alive) return;   // already destroyed by another part of the same blast
    if (t.housed || t.grace > 0) return;   // at the mechanic's, or just out of there
    this.burst(t.x, t.y, 10, [255, 220, 150], 12, 0.3, 1.2);
    if (t.invuln > 0 || t.shield > 0) return;
    t.hp = Math.max(0, t.hp - dmg);
    t.flash = 0.1;
    t.invuln = HIT_INVULN;
    this.pad(t.player)?.rumble(0.6, 0.8, 200);
    sound.hit();
    if (t.hp > 0) return;
    this.killTank(t, by, shell);
  }

  // destroyed (or crushed against a wall by the co-op camera)
  killTank(t, by = null, shell = null) {
    t.alive = false;
    if (by && by.kind) this.horde.taunt(by);   // a monster
    else if (by && by.alive && by.player && by.player !== t.player) startCheer(this, by);
    t.remove(this.scene);
    t.player.desk = null;
    if (this.horde) {   // out until the game ends (or the next wave, in castle defence)
      t.player.out = true;
      t.player.respawn = Infinity;
    } else if (this.mode === 'race') {   // no points for kills in a race, only lost time
      t.player.respawn = RACE_RESPAWN_TIME;
    } else {
      t.player.respawn = RESPAWN_TIME;
      if (by && by.player !== t.player) by.player.score++;
      else t.player.score = Math.max(0, t.player.score - 1);
    }
    this.deeds.tankLost(t, by, shell);
    this.explode(t);
  }

  fallIn(t) {
    t.sinking = SINK_TIME;
    t.silence();
    this.deeds.did(t.player, 'splash');
    this.deeds.run(t.player).dirty = true;   // no clean race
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
    const wreck = new TankModel(this.scene, t.player.color, DRAW_SCALE, true, t.player.fit);
    wreck.pose(t.x, t.y, t.angle, t.turret + rand(-1, 1));
    wreck.root.scale.z *= WRECK_FLAT;
    wreck.root.position.z = t.z;
    if (!t.z) {
      const [heap, up] = footing((x, y) => this.destruction.heightAt(x, y), t.x, t.y, t.angle);
      wreck.root.position.z += heap;
      wreck.root.quaternion.premultiply(TILT.setFromUnitVectors(UP, up));
    }
    this.wrecks.push(wreck);
    if (this.wrecks.length > MAX_WRECKS) this.wrecks.shift().remove();
  }

  // additive sparks: n particles of a colour, speed in m/s, life in s, size in m
  burst(x, y, n, color, speed, life, size) {
    const z = Z.fx + this.destruction.heightAt(x, y);
    for (let i = 0; i < n && this.fxFree.length; i++) {
      const a = rand(0, Math.PI * 2), v = speed * rand(0.2, 1);
      this.particles.push({ i: this.fxFree.pop(), x, y, z, vx: Math.cos(a) * v, vy: Math.sin(a) * v,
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
      this.fx.set(p.i, p.x, p.y, 0, s, s, p.z);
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
    // where to look: at the tanks, and where one that went under is about to come back
    const eyes = this.players.map(p => (p.tank?.alive ? [p.tank.x, p.tank.y] : p.tank && p.respawnAt && p.respawn < 60 ? p.respawnAt : null)).filter(e => e);
    let tx, ty, view;
    if (this.mode === 'coop') {   // the camera leads along the route; tanks have to keep up
      [tx, ty] = this.coop.centre();
      view = COOP_VIEW;
    } else if (this.mode === 'castle') {   // stands still over the castle, follows the tanks along Piran's wall
      [tx, ty, view] = this.castle.look();
    } else if (eyes.length) {
      const xs = eyes.map(e => e[0]), ys = eyes.map(e => e[1]);
      const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
      tx = (x0 + x1) / 2;
      ty = (y0 + y1) / 2;
      const needW = x1 - x0 + VIEW_MARGIN * 2, needH = y1 - y0 + VIEW_MARGIN * 2;
      // view is the shorter screen side
      view = this.aspect >= 1 ? Math.max(needW / this.aspect, needH) : Math.max(needW, needH * this.aspect);
      view = Math.min(VIEW_MAX, Math.max(VIEW_MIN, view));
    } else if (this.players.some(p => p.tank && p.respawn < 60)) {   // all blown up: wait here for them to come back
      [tx, ty, view] = [this.cam.x, this.cam.y, this.cam.view];
    } else if (this.mode === 'race') {   // nobody playing yet: fly along the selected track
      const tr = this.race.track;
      this.cam.t = (this.cam.t + dt * 25 / tr.step) % tr.n;
      [tx, ty] = tr.pts[Math.floor(this.cam.t)];
      view = VIEW_MIN * 1.6;
    } else {   // attract mode: drift slowly around the middle of the map
      this.cam.t += dt * 0.05;
      tx = SPAWN_CENTER[0] + Math.cos(this.cam.t) * 60;
      ty = SPAWN_CENTER[1] + Math.sin(this.cam.t * 1.3) * 40;
      view = VIEW_MIN * 1.8;
    }
    // a chain of turbo pads: follow that much quicker, so the tank isn't at the edge of the screen
    const rush = this.mode === 'race' ? Math.max(1, ...this.players.map(p => (p.tank?.alive && p.tank.rush || 1) / TURBO_SPEED)) : 1;
    const k = 1 - Math.exp(-dt * 4 * rush);
    // co-op: exactly on the route (already smoothed), since the screen edge there is a wall for the tanks
    const follow = this.mode === 'coop' ? 1 : k;
    if (this.mode === 'castle' && this.castle.still) this.cam.view = view;
    this.cam.x += (tx - this.cam.x) * follow;
    this.cam.y += (ty - this.cam.y) * follow;
    this.cam.view += (view - this.cam.view) * (view > this.cam.view ? 1 - Math.exp(-dt * 8) : k * 0.5);
    this.cam.shake = Math.max(0, (this.cam.shake || 0) - dt);
    this.applyCamera();
  }

  applyCamera() {
    // never show beyond the edge of the map
    const [hw, hh] = this.halfView(this.cam.view), { x0, y0, size: S } = this.map;
    this.cam.x = hw * 2 >= S ? x0 + S / 2 : Math.min(Math.max(this.cam.x, x0 + hw), x0 + S - hw);
    this.cam.y = hh * 2 >= S ? y0 + S / 2 : Math.min(Math.max(this.cam.y, y0 + hh), y0 + S - hh);
    const c = this.camera;
    c.aspect = this.aspect;
    c.position.set(this.cam.x, this.cam.y, hh / Math.tan(THREE.MathUtils.degToRad(FOV / 2)));
    if (this.cam.shake > 0) {   // a building coming down (destruction.js)
      const m = SHAKE * this.cam.shake / SHAKE_TIME;
      c.position.x += rand(-m, m);
      c.position.y += rand(-m, m);
    }
    c.updateProjectionMatrix();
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
    this.weapons.planes.sync();
    this.coop.extras.sync();
    const t1 = performance.now();
    this.map.photos?.update(this.cam.x, this.cam.y, ...this.halfView(this.cam.view), dt);
    this.snow.draw(this.renderer, this.camera, this.halfView(this.cam.view), this.paused ? 0 : dt, this.editor.active);
    this.renderer.render(this.scene, this.camera);
    this.preview.draw(this);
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
