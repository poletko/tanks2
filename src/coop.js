// Co-op: the tanks team up against zombies. The camera leads them slowly along a route through the streets (a race
// track's loop, again and again) at a close zoom, so there is room to take a side street. Zombies trickle in one at a
// time, ahead of the camera and behind it. The screen edge holds tanks in; a tank the edge pushes into a wall (left
// behind in a dead end) is crushed. A tank that is destroyed or crushed is out until the game ends; the game ends
// when every tank is out. Until then the first two of them have an airstrike and a bus (fallen.js). Shells and weapons don't hurt other tanks here.
import * as THREE from '../vendor/three.module.js';
import { sound } from './audio.js';
import { walkTo } from './detour.js';
import { Z, buildingHeight } from './world.js';
import { BunnyRig, SheepRig, DinoRig, WormRig, AlienRig, HermitRig, SantaRig, moundTexture, Trail, TRAIL_STEP, spiderTexture, SPIDER_SIZE, SpiderRig, BODY_UP,
         Gore } from './monsters.js';
import { Remains } from './remains.js';
import { BEASTS, aloft, busy, crew, updateBalls } from './beasts.js';
import { Fallen } from './fallen.js';
import { startTaunt, updateTaunt, poseTaunt, endTaunt } from './taunts.js';

export const COOP_VIEW = 105;     // shorter screen side in metres: close enough to see tanks, far enough for side streets
export const COOP_HP = 5;
const SPEED_START = 5.5;          // camera speed along the route, m/s (tanks drive 24)
const SPEED_MAX = 10;
const SPEED_GROW = 0.015;         // m/s gained per second
const SMOOTH = 40;                // metres of route averaged (weighted) for the camera, so it glides round corners
const SPAWN_RATE = 1 / 6;         // monsters a second for one player at the start ...
const SPAWN_GROW = 1 / 1300;      // ... and how much that grows every second, without end
const CREW = 0.55;                // each further player still in the game brings this much more of them
const SPAWN_AHEAD = 0.6;          // share of zombies coming from the front
const CROWD = 8, CROWD_GROW = 1 / 11, CROWD_MAX = 60;   // at most this many at once for one player, more every second; and ever
const ZOMBIE_R = 0.9;
const ZOMBIE_SIZE = 3.3;
const ZOMBIE_SPEED = 6;           // m/s; some are faster
const ZOMBIE_HP = 2;
const ZOMBIE_BITE = 1.0;          // seconds between bites
const SLOW_TIME = 1.2;            // a hit slows a zombie to half speed
const CRUSH = 1.0;                // metres a tank may be pushed past the screen edge before it counts as crushed
const LAYER = 6;
// the other monsters (monsters.js), mixed in as the game goes on (pickKind)
export const POINTS = { zombie: 1, bunny: 1, sheep: 2, worm: 3, hermit: 3, spider: 4, alien: 5, santa: 5, dino: 6, mosquito: 2, beetle: 3, snake: 4, yeti: 5 };
const BUNNY_R = 0.85, BUNNY_SPEED = 12, BUNNY_HOP = 1.3;   // hop: metres up
const BUNNY_BLAST = 4.5, BUNNY_DAMAGE = 2;
const SHEEP_R = 1.9, SHEEP_HP = 3, SHEEP_FEAR = 6.5, SHEEP_FUSE = 0.5;   // a tank within FEAR sets it off
const SHEEP_BLAST = 7, SHEEP_DAMAGE = 2, SHEEP_GAP = 7;   // it stands where walls are at most GAP from mid-street
const DINO_R = 2.0, DINO_HP = 16, DINO_SPEED = 5.5, DINO_DAMAGE = 2, DINO_BITE = 1.4, DINO_JAWS = 1.5;
const DINO_SEE = 38, DINO_ROAR = 0.9, DINO_CHARGE = 1.8, DINO_RUN = 18, DINO_STUN = 1.8, DINO_REST = 4;   // its charge
const DINO_WALL = 3;              // hits a building takes when it runs into one
const WORM_R = 1.8, WORM_HP = 8, WORM_SPEED = 11, WORM_FEEL = 70;   // it feels tanks moving faster than 3 m/s
const WORM_HIT = 3.4, WORM_DAMAGE = 2, WORM_UP = 2.6, WORM_COOL = 2.5, MOUND_SIZE = 4.6;
const WORM_SOFT = 2;              // out of the ground, hits hurt it this many times as much
const SPIDER_R = 2.6, SPIDER_HP = 14, SPIDER_SPEED = 7, SPIDER_BITE = 1.3, SPIDER_DAMAGE = 2;
const ALIEN_R = 2.8, ALIEN_HP = 12, ALIEN_SPEED = 6.5, ALIEN_HOVER = 4.2;   // it floats this high over whatever is under it
const ALIEN_REACH = 10, ALIEN_HOLD = 6, ALIEN_PULL = 3;   // grabs a tank this close, reels it in to HOLD at PULL m/s
const HERMIT_R = 1.4, HERMIT_HP = 6, HERMIT_SPEED = 3.8, HERMIT_KEEP = 16;   // it stops this far from a tank it can see
const HERMIT_RANGE = 38, HERMIT_EVERY = 2.8, HERMIT_CHARGE = 0.6, HERMIT_DAMAGE = 1;
const HERMIT_LAG = 2;             // seconds: it fires at where the tank was this long ago
const BEAM_FADE = 0.35;
const BEAM = new THREE.CylinderGeometry(1, 1, 1, 8, 1, true);   // along y, centred
const SANTA_R = 2.1, SANTA_HP = 10, SANTA_SPEED = 7.5, SANTA_LIFT = 0.9, SANTA_WIND = 0.45;   // seconds lifting, winding up
const SANTA_REACH = 32, SANTA_FLY = 24, SANTA_DAMAGE = 2, SANTA_WALL = 3, SANTA_LET = 3, SANTA_COOL = 3;   // WALL: hits to the house
const ALIEN_GRAB = 5, ALIEN_SQUEEZE = 1.3, ALIEN_DAMAGE = 1, ALIEN_LET = 3, ALIEN_COOL = 3;   // LET: hits that free the tank

const rand = (a, b) => a + Math.random() * (b - a);

// what's left of a zombie: a dark red blotch
export function splatTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  for (let i = 0; i < 9; i++) {
    const a = Math.random() * 6.3, r = i ? 8 + Math.random() * 16 : 0, s = i ? 4 + Math.random() * 6 : 14;
    g.fillStyle = `rgba(${90 + Math.random() * 40}, 10, 12, 0.85)`;
    g.beginPath();
    g.arc(32 + Math.cos(a) * r, 32 + Math.sin(a) * r, s, 0, Math.PI * 2);
    g.fill();
  }
  return new THREE.CanvasTexture(c);
}

// Zombies seen from above, facing +x, drawn at 128 px: shoes stepping out behind, a torn shirt over hunched
// shoulders, arms reaching forward with clawed hands, a balding grey-green head with a few hair tufts, and soft
// shading with a dark outline so they read against the orthophoto. Several kinds (shirt, skin, hair, build), each
// with WALK_FRAMES frames of a shuffling walk.
const WALK_FRAMES = 4;
const KINDS = [
  { shirt: '#6d3a86', skin: '#9bc77a', hair: '#2b241c', build: 1.0 },
  { shirt: '#a3412c', skin: '#a6c98b', hair: '#5a3a1e', build: 1.0 },
  { shirt: '#3b5f99', skin: '#8fbf86', hair: null, build: 1.15 },          // big and bald
  { shirt: '#c4b48a', skin: '#b3c98f', hair: '#c9a24a', build: 0.9, long: true },   // long hair
  { shirt: '#2e7d6d', skin: '#94b97c', hair: '#1c1c1c', build: 0.95 },
  { shirt: '#8a8f96', skin: '#a9c48a', hair: '#7a7a7a', build: 1.05, tie: true },   // in an office shirt and tie
];

function zombieTextures() {
  return KINDS.map(k => Array.from({ length: WALK_FRAMES }, (_, f) => {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const g = c.getContext('2d');
    g.translate(52, 64);   // the arms reach further forward than the back goes
    g.scale(k.build * 1.4, k.build * 1.4);
    const step = Math.sin(f / WALK_FRAMES * Math.PI * 2);   // -1..1
    const line = '#14190f';
    g.lineJoin = g.lineCap = 'round';
    const blob = (fill, draw, w = 4) => {
      g.beginPath();
      draw();
      g.fillStyle = fill;
      g.fill();
      g.lineWidth = w;
      g.strokeStyle = line;
      g.stroke();
    };
    // shoes, stepping
    for (const side of [-1, 1]) {
      const fx = -18 + side * step * 9;
      blob('#2a2420', () => g.ellipse(fx, side * 11, 9, 6, 0, 0, Math.PI * 2), 3);
    }
    // arms reaching forward, swaying with the steps; outline first, then sleeve, then skin
    for (const side of [-1, 1]) {
      const reach = 40 - side * step * 6, y0 = side * 22, y1 = side * 15 + side * step * 2;
      for (const [w, col] of [[17, line], [12, k.shirt]]) {
        g.strokeStyle = col;
        g.lineWidth = w;
        g.beginPath();
        g.moveTo(-6, y0);
        g.lineTo(reach * 0.45, y0 * 0.85);
        g.stroke();
      }
      for (const [w, col] of [[13, line], [9, k.skin]]) {
        g.strokeStyle = col;
        g.lineWidth = w;
        g.beginPath();
        g.moveTo(reach * 0.4, y0 * 0.85);
        g.lineTo(reach, y1);
        g.stroke();
      }
      g.strokeStyle = line;   // clawed fingers
      g.lineWidth = 2.5;
      for (const d of [-4, 0, 4]) {
        g.beginPath();
        g.moveTo(reach + 3, y1 + d * 0.8);
        g.lineTo(reach + 10, y1 + d * 1.3);
        g.stroke();
      }
    }
    // hunched shoulders and back, with shading from the upper left (the sun on the orthophoto)
    blob(k.shirt, () => g.ellipse(-8, 0, 21, 30, 0, 0, Math.PI * 2), 4.5);
    const shade = g.createRadialGradient(-14, -10, 4, -8, 0, 32);
    shade.addColorStop(0, 'rgba(255,255,255,0.22)');
    shade.addColorStop(1, 'rgba(0,0,0,0.35)');
    g.fillStyle = shade;
    g.beginPath();
    g.ellipse(-8, 0, 21, 30, 0, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = 'rgba(0,0,0,0.45)';   // rips, with skin showing
    for (const [x, y, w, h] of [[-20, -18, 7, 9], [-14, 14, 9, 6], [-2, -24, 5, 6]]) {
      g.beginPath();
      g.ellipse(x, y, w / 2, h / 2, 0.4, 0, Math.PI * 2);
      g.fill();
    }
    g.fillStyle = k.skin;
    g.beginPath();
    g.ellipse(-20, -18, 2, 3, 0.4, 0, Math.PI * 2);
    g.fill();
    if (k.tie) {
      g.fillStyle = '#7a1414';
      g.beginPath();
      g.moveTo(4, -3); g.lineTo(14, 0); g.lineTo(4, 3);
      g.fill();
    }
    if (k.long) {   // long hair over the shoulders
      blob(k.hair, () => g.ellipse(-8, 0, 14, 17, 0, 0, Math.PI * 2), 3);
    }
    // head, slightly forward and bobbing
    const hx = 4 + step * 1.5;
    blob(k.skin, () => g.arc(hx, 0, 14, 0, Math.PI * 2), 4);
    const hs = g.createRadialGradient(hx - 5, -5, 2, hx, 0, 15);
    hs.addColorStop(0, 'rgba(255,255,255,0.3)');
    hs.addColorStop(1, 'rgba(0,0,0,0.25)');
    g.fillStyle = hs;
    g.beginPath();
    g.arc(hx, 0, 14, 0, Math.PI * 2);
    g.fill();
    if (k.hair) {   // tufts of hair at the back of the head
      g.fillStyle = k.hair;
      for (const [x, y, r] of [[-7, -6, 6], [-8, 5, 5], [-3, 9, 4], [-2, -10, 4]]) {
        g.beginPath();
        g.arc(hx + x, y, r, 0, Math.PI * 2);
        g.fill();
      }
    }
    g.fillStyle = '#5e7a4a';   // a wound on the scalp
    g.beginPath();
    g.ellipse(hx + 2, -6, 3, 2, 0.5, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#ff3b2a';   // glowing eyes looking ahead
    for (const ey of [-5, 5]) {
      g.beginPath();
      g.arc(hx + 10, ey, 2.4, 0, Math.PI * 2);
      g.fill();
    }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return t;
  }));
}

export class Coop {
  // share: another Coop whose textures, blood and trails this one uses too (castle.js)
  constructor(game, share = null) {
    this.game = game;
    this.state = 'lobby';     // 'lobby' | 'play' | 'over'
    this.zombies = [];
    this.outPads = new Set();   // controllers of players out of this game who left (they rejoin out)
    if (share) {
      for (const k of ['textures', 'moundLook', 'spiderLook', 'gore', 'trail', 'remains']) this[k] = share[k];
    } else {
      this.textures = zombieTextures();
      this.moundLook = moundTexture();
      this.spiderLook = spiderTexture();
      this.gore = new Gore(game.scene, LAYER + 1);
      this.trail = new Trail(game.scene, 3.2);   // over scorch marks, under tanks
      this.remains = new Remains(game.scene, () => game.glow, LAYER);
      this.extras = new Fallen(this);
    }
    this.reset();
  }

  get route() { return this.game.race.track; }

  reset() {
    for (const z of this.zombies) this.drop(z);
    this.zombies = [];
    this.extras?.clear();
    this.gore.clear();
    this.remains.clear();
    this.trail.clear();
    this.d = 0;               // metres along the route
    this.speed = SPEED_START;
    this.clock = 0;
    this.spawnTimer = 3;
    this.kills = 0;
    this.spawned = 0;
    this.crushed = 0;
    this.outPads = new Set();
    this.met = new Set();     // kinds of monster that have come already
    for (const b of this.beams || []) this.game.scene.remove(b.mesh);
    this.beams = [];          // hermits' laser beams fading out
    for (const f of this.flights || []) Object.assign(f.t, { carried: null, lift: 0, tumble: 0 });
    for (const b of this.balls || []) b.rig.remove();
    this.balls = [];          // dung beetles' balls rolling (beasts.js)
    this.flights = [];        // tanks a bad Santa threw (or dropped), in the air
  }

  // a point on the route, d metres along it (wrapping around the loop), interpolated between the samples
  at(d) {
    const r = this.route, L = r.n * r.step, u = (((d % L) + L) % L) / r.step;
    const i = Math.floor(u) % r.n, k = u - Math.floor(u), a = r.pts[i], b = r.pts[(i + 1) % r.n];
    return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
  }

  // camera centre: the route around d averaged with a tent weight over SMOOTH metres either side; it moves
  // continuously with d (no steps from sample to sample) and cuts corners gently
  centre(d = this.d) {
    let x = 0, y = 0, n = 0;
    for (let k = -SMOOTH; k <= SMOOTH; k += 1) {
      const w = SMOOTH + 1 - Math.abs(k), p = this.at(d + k);
      x += p[0] * w;
      y += p[1] * w;
      n += w;
    }
    return [x / n, y / n];
  }

  // back to the start of the route: everyone in again, on the grid behind the start line
  enter() {
    this.reset();
    this.state = 'lobby';
    const g = this.game;
    [g.cam.x, g.cam.y] = this.centre();   // at once: where the last game ended, the edge of the screen would crush them
    g.strewLoot();
    g.players.forEach((p, k) => {
      if (p.tank) p.tank.remove(g.scene);
      p.out = false;
      p.respawn = 0;
      p.score = 0;
      p.tank = g.newTank(p, ...g.race.gridSpot(k, (x, y) => g.map.tank.at(x, y)), COOP_HP);
    });
  }

  start() {
    if (!this.game.players.length) return;
    this.enter();
    this.state = 'play';
    sound.join();
  }

  // a joining player: next to the others, in the middle of the screen
  spawnSpot(k) {
    const g = this.game;
    if (this.state === 'lobby') return g.race.gridSpot(k, (x, y) => g.map.tank.at(x, y));
    const [cx, cy] = this.centre();
    for (let r = 0; r < 60; r += 2) {
      for (let a = 0; a < 6.3; a += 0.4) {
        const x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r;
        if (g.map.tank.at(x, y) > 2 && g.map.water.at(x, y) > 2 && g.reachable(x, y)) return [x, y, 0];
      }
    }
    return [cx, cy, 0];
  }

  // the screen in metres (the camera stops at the map's edge, so this can differ from centre(); and it zooms in
  // to COOP_VIEW over a moment after switching modes)
  bounds() {
    const g = this.game, [hw, hh] = g.halfView(Math.max(COOP_VIEW, g.cam.view));
    return [g.cam.x - hw, g.cam.y - hh, g.cam.x + hw, g.cam.y + hh];
  }

  update(dt) {
    const g = this.game;
    if (this.state === 'lobby') return;
    this.updateZombies(dt);
    if (this.state !== 'play') return;
    this.clock += dt;
    this.speed = Math.min(SPEED_MAX, this.speed + SPEED_GROW * dt);
    this.d += this.speed * dt;
    g.deeds.along(this.d);
    this.extras?.update(dt);
    this.spawnTimer -= dt;
    if (this.spawnTimer <= 0) {
      const { every, crowd } = this.pace();
      this.spawnTimer = every;
      if (this.zombies.filter(z => !z.dead).length < crowd) this.spawn();
    }
    if (g.players.length && g.players.every(p => p.out)) {
      this.state = 'over';
      this.extras?.clear();
      sound.collapse();
    }
  }

  // the screen edge holds tanks in; one it pushes into a wall is crushed (call after tanks move)
  holdTanks() {
    const g = this.game, [x0, y0, x1, y1] = this.bounds(), m = g.tankR + 0.5;
    for (const p of g.players) {
      const t = p.tank;
      if (!t || !t.alive || t.sinking || t.carried) continue;
      const cx = Math.min(Math.max(t.x, x0 + m), x1 - m), cy = Math.min(Math.max(t.y, y0 + m), y1 - m);
      if (cx === t.x && cy === t.y) continue;
      const [nx, ny] = g.map.tank.collideCircle(cx, cy, g.tankR);
      if (t.bound) this.release(t.bound);   // the snake round it lets go, so it can get away from the edge
      // the wall pushed it back out past the edge: left behind in a dead end
      const out = Math.max(x0 + m - nx, nx - (x1 - m), y0 + m - ny, ny - (y1 - m));
      if (this.state === 'play' && (out > CRUSH || g.map.tank.at(nx, ny) < g.tankR - 0.3)) {
        this.crushed++;
        p.label = { text: 'UJET!', time: g.time };
        g.killTank(t);
      } else {
        t.x = nx;
        t.y = ny;
        if (g.map.water.at(nx, ny) < -0.2) g.fallIn(t);   // pushed off the bank
      }
    }
  }

  // seconds from one monster to the next, and how many there may be at once: more and more as the game goes on, and
  // the more players are still in it
  pace(t = this.clock, players = this.game.players.filter(p => !p.out).length) {
    const crew = 1 + CREW * (Math.max(1, players) - 1);
    return { every: 1 / ((SPAWN_RATE + SPAWN_GROW * t) * crew), crowd: Math.min(CROWD_MAX, Math.round((CROWD + CROWD_GROW * t) * crew)) };
  }

  // what comes next: zombies, then kamikaze bunnies from 15 s, a sheep from 25 s, a worm from 40 s,
  // a dung beetle from 50 s, a hermit from 60 s, a mosquito from 70 s (only while there are two tanks), a spider from 80 s, a bad Santa from
  // 95 s, a snake from 100 s, a dinosaur from 110 s, a yeti from 125 s and an alien from 140 s
  // skip: a kind there is no place for just now
  pickKind(skip = null) {
    const t = this.clock, count = k => this.zombies.filter(z => z.kind === k && !z.dead).length;
    const company = crew(this.game) > 1;
    // the first of each kind comes on time, so everyone gets to meet it
    for (const [k, from] of [['bunny', 15], ['sheep', 25], ['worm', 40], ['beetle', 50], ['hermit', 60], ['mosquito', 70], ['spider', 80], ['santa', 95],
                             ['snake', 100], ['dino', 110], ['yeti', 125], ['alien', 140]]) {
      if (k !== skip && (k !== 'mosquito' || company) && t > from && !this.met.has(k)) {
        this.met.add(k);
        return k;
      }
    }
    const w = [['zombie', 1]];
    if (t > 15) w.push(['bunny', Math.min(0.35, 0.1 + t / 600)]);
    if (skip !== 'sheep' && t > 25 && count('sheep') < 2) w.push(['sheep', 0.12]);
    if (t > 40 && count('worm') < (t > 240 ? 2 : 1)) w.push(['worm', 0.12]);
    if (t > 60 && count('hermit') < (t > 200 ? 2 : 1) + (t > 400 ? 1 : 0)) w.push(['hermit', 0.09]);
    if (t > 80 && count('spider') < (t > 300 ? 2 : 1)) w.push(['spider', 0.08]);
    if (t > 95 && count('santa') < (t > 330 ? 2 : 1)) w.push(['santa', 0.07]);
    if (t > 110 && count('dino') < (t > 300 ? 2 : 1)) w.push(['dino', 0.08]);
    if (t > 140 && count('alien') < (t > 360 ? 2 : 1)) w.push(['alien', 0.07]);
    if (t > 50 && count('beetle') < (t > 300 ? 2 : 1)) w.push(['beetle', 0.08]);
    if (company && t > 70 && count('mosquito') < (t > 240 ? 2 : 1)) w.push(['mosquito', 0.08]);
    if (t > 100 && count('snake') < (t > 330 ? 2 : 1)) w.push(['snake', 0.07]);
    if (t > 125 && count('yeti') < (t > 360 ? 2 : 1)) w.push(['yeti', 0.07]);
    let r = Math.random() * w.reduce((a, [, v]) => a + v, 0);
    for (const [k, v] of w) if ((r -= v) < 0) return k;
    return 'zombie';
  }

  // one monster just off screen, ahead of the camera or behind it, on open ground near the route
  spawn() {
    const g = this.game, [hw, hh] = g.halfView(COOP_VIEW), reach = Math.hypot(hw, hh) + 6;
    const [bx0, by0, bx1, by1] = this.bounds();
    const ahead = Math.random() < SPAWN_AHEAD;
    let kind = this.pickKind();
    if (kind === 'sheep') {
      if (this.spawnSheep(reach)) return true;
      kind = this.pickKind('sheep');   // only wide streets or fields ahead: another monster in its place, not none
    }
    const walks = kind === 'zombie' || kind === 'bunny' || kind === 'dino' || kind === 'hermit' || kind === 'santa'
      || kind === 'beetle' || kind === 'snake' || kind === 'yeti';
    const room = kind === 'dino' || kind === 'santa' || kind === 'yeti' ? DINO_R + 0.5 : 1.5;
    for (const side of ahead ? [1, -1] : [-1, 1]) {
      for (let tries = 0; tries < 30; tries++) {
        const [rx, ry] = this.at(this.d + side * (reach + rand(0, 25)));
        const a = rand(0, 6.3), r = rand(0, 14), x = rx + Math.cos(a) * r, y = ry + Math.sin(a) * r;
        const offscreen = x < bx0 - 2 || x > bx1 + 2 || y < by0 - 2 || y > by1 + 2;
        if (!offscreen || g.map.water.at(x, y) < 2) continue;
        if (walks && (g.map.tank.at(x, y) < room || !g.reachable(x, y))) continue;
        this.addMonster(kind, x, y);
        return true;
      }
    }
    return false;
  }

  // a sheep across the narrowest stretch of the route coming up, off screen
  spawnSheep(reach) {
    const g = this.game, [x0, y0, x1, y1] = this.bounds(), m = 4;
    let spot = null, best = SHEEP_GAP;
    for (let d = this.d + reach * 0.6; d < this.d + reach + 80; d += 2) {
      const [x, y] = this.at(d), gap = g.map.tank.at(x, y);
      if (x > x0 - m && x < x1 + m && y > y0 - m && y < y1 + m) continue;
      if (gap < 2.5 || gap >= best || g.map.water.at(x, y) < 4) continue;
      if (this.zombies.some(z => z.kind === 'sheep' && Math.hypot(z.x - x, z.y - y) < 40)) continue;
      best = gap;
      spot = [x, y, d];
    }
    if (!spot) {
      this.met.delete('sheep');   // only wide streets ahead: again later
      return false;
    }
    const [x, y, d] = spot, [ax, ay] = this.at(d - 2), [bx, by] = this.at(d + 2);
    const z = this.addMonster('sheep', x, y);
    z.angle = Math.atan2(by - ay, bx - ax) + (Math.random() < 0.5 ? 1 : -1) * Math.PI / 2;
    return true;
  }

  addZombie(x, y) {
    return this.addMonster('zombie', x, y);
  }

  sprite(map, size, z = Z.body) {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(size, size),
                                new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false }));
    mesh.renderOrder = LAYER;
    mesh.position.z = z;
    this.game.scene.add(mesh);
    return mesh;
  }

  shadow(size) {
    const s = this.sprite(this.game.glow, size, Z.shadow);
    s.material.color.setRGB(0, 0, 0);
    s.material.opacity = 0.45;
    return s;
  }

  addMonster(kind, x, y) {
    if (kind === 'zombie') return this.addWalker(x, y);
    const g = this.game;
    let z;
    if (BEASTS[kind]) {
      z = BEASTS[kind].make(this, x, y);
    } else if (kind === 'bunny') {
      z = { kind, x, y, r: BUNNY_R, angle: 0, hp: 1, speed: BUNNY_SPEED * rand(0.9, 1.1), bite: 0, slow: 0, flash: 0,
            walk: Math.random(), rig: new BunnyRig(g.scene), shadow: this.shadow(3.2) };
    } else if (kind === 'sheep') {
      z = { kind, x, y, r: SHEEP_R, angle: 0, face: 0, hp: SHEEP_HP, slow: 0, flash: 0, bite: 0, fuse: 0,
            rig: new SheepRig(g.scene), shadow: this.shadow(1) };
    } else if (kind === 'dino') {
      z = { kind, x, y, r: DINO_R, angle: 0, facing: 0, hp: DINO_HP, speed: DINO_SPEED, slow: 0, flash: 0, bite: 0, walk: 0,
            state: 'stalk', timer: 0, rest: 2, gape: 0, low: 0, head: null,
            rig: new DinoRig(g.scene), shadow: this.shadow(1) };
      sound.roar();
    } else if (kind === 'worm') {
      z = { kind, x, y, r: WORM_R, angle: 0, hp: WORM_HP, flash: 0, slow: 0, state: 'under', under: true, cool: 1,
            goal: null, felt: false, upTime: 0, dirt: 0, trailAt: [x, y], room: 0, head: null, rig: new WormRig(g.scene),
            mesh: this.sprite(this.moundLook, MOUND_SIZE, Z.scorch + 0.01), shadow: this.shadow(1) };
    } else if (kind === 'hermit') {
      z = { kind, x, y, r: HERMIT_R, angle: 0, hp: HERMIT_HP, speed: HERMIT_SPEED, bite: 0, slow: 0, flash: 0, walk: 0,
            cool: rand(1, 2), charge: 0, spot: null, eye: [x, y, 3.5], rig: new HermitRig(g.scene),
            shadow: this.shadow(1), glow: this.glowSprite(2.2, Z.fx), mark: this.glowSprite(3, Z.scorch + 0.02) };
      sound.groan();
    } else if (kind === 'santa') {
      z = { kind, x, y, r: SANTA_R, angle: 0, hp: SANTA_HP, speed: SANTA_SPEED, bite: 0, slow: 0, flash: 0, walk: 0,
            state: 'chase', timer: 0, prey: null, goal: null, arms: 0, taken: 0, cool: 1,
            hands: [x, y, 2], rig: new SantaRig(g.scene), shadow: this.shadow(1) };
      sound.hoho();
    } else if (kind === 'alien') {
      z = { kind, x, y, r: ALIEN_R, angle: 0, hp: ALIEN_HP, flash: 0, slow: 0, bite: 0, z: ALIEN_HOVER, ground: 0,
            pulse: 0, prey: null, hold: null, timer: 0, squeeze: 0, taken: 0, cool: 1,
            rig: new AlienRig(g.scene), shadow: this.shadow(1) };
      sound.warble();
    } else {
      z = { kind, x, y, r: SPIDER_R, angle: 0, hp: SPIDER_HP, flash: 0, slow: 0, bite: 0, vx: 0, vy: 0,
            z: BODY_UP, mesh: this.sprite(this.spiderLook, SPIDER_SIZE, BODY_UP),
            shadow: this.shadow(SPIDER_SIZE * 1.1), rig: new SpiderRig(g.scene, LAYER) };
      sound.groan();
    }
    this.zombies.push(z);
    this.spawned++;
    return z;
  }

  // a red glow (a hermit's eyes, the spot it aims at)
  glowSprite(size, z) {
    const s = this.sprite(this.game.glow, size, z);
    s.material.blending = THREE.AdditiveBlending;
    s.material.color.setRGB(1, 0.1, 0.06);
    return s;
  }

  // a monster's meshes off the scene
  drop(z) {
    const scene = this.game.scene;
    endTaunt(this.game, z);
    for (const k of ['mesh', 'shadow', 'glow', 'mark', 'crown', 'ghost']) if (z[k]) scene.remove(z[k]);
    if (z.kind === 'santa') this.dropTank(z);   // gone (shot, left behind): what he held falls
    BEASTS[z.kind]?.release(this, z);
    z.dung?.remove();
    if (z.rig) z.rig.remove();
  }

  // height of the ground at (x, y): a standing building's roof, a fallen one's rubble, else 0
  groundAt(x, y) {
    const g = this.game, i = g.destruction.buildingAt(x, y, 0, true);
    return i < 0 ? g.destruction.heightAt(x, y) : buildingHeight(g.map.buildings[i], i, g.corrections.heights);
  }

  addWalker(x, y) {
    const look = this.textures[Math.floor(Math.random() * this.textures.length)];
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(ZOMBIE_SIZE, ZOMBIE_SIZE),
                                new THREE.MeshBasicMaterial({ map: look[0], transparent: true, depthWrite: false }));
    mesh.renderOrder = LAYER;
    mesh.position.set(x, y, Z.body);
    this.game.scene.add(mesh);
    const fast = Math.random() < 0.2;
    const z = { kind: 'zombie', x, y, r: ZOMBIE_R, angle: 0, hp: ZOMBIE_HP, speed: ZOMBIE_SPEED * (fast ? 1.45 : rand(0.85, 1.1)),
                bite: 0, slow: 0, flash: 0, walk: Math.random(), look, mesh };
    this.zombies.push(z);
    this.spawned++;
    if (Math.random() < 0.3) sound.groan();
    return z;
  }

  updateZombies(dt) {
    const g = this.game, tanks = g.targets().filter(o => o.player);
    for (const t of tanks) {   // where each tank has been, for the hermits' aim
      const past = t.past || (t.past = []);
      past.push([g.time, t.x, t.y, t.z || 0]);
      while (past.length > 2 && past[1][0] < g.time - HERMIT_LAG - 0.5) past.shift();
    }
    this.updateBeams(dt);
    this.updateFlights(dt);
    for (const z of this.zombies) {
      if (z.dead) continue;
      z.bite -= dt;
      z.slow -= dt;
      z.flash -= dt;
      if (z.rider) continue;   // a player's (possess.js)
      if (this.tooFar(z)) {   // left far behind: gone
        z.dead = true;
        continue;
      }
      if ((z.held || z.air) && aloft(this, z, dt)) continue;   // in a yeti's hands, or thrown
      if (z.stop > 0) {   // held by a trap or frozen (traps.js, castle defence)
        z.stop -= dt;
        continue;
      }
      if (this.celebrate(z, dt)) continue;
      if (z.kind === 'worm') { this.updateWorm(z, dt, tanks); continue; }
      if (z.kind === 'sheep') { this.updateSheep(z, dt, tanks); continue; }
      if (z.kind === 'mosquito') { BEASTS.mosquito.update(this, z, dt, null, 0, tanks); continue; }
      const [target, best] = this.quarry(z, tanks);
      if (!target || z.dead) continue;
      if (BEASTS[z.kind]) { BEASTS[z.kind].update(this, z, dt, target, best, tanks); continue; }
      if (z.kind === 'spider') { this.updateSpider(z, dt, target, best); continue; }
      if (z.kind === 'alien') { this.updateAlien(z, dt, target, best); continue; }
      if (z.kind === 'dino') { this.updateDino(z, dt, target, best); continue; }
      if (z.kind === 'hermit' && this.updateHermit(z, dt, target, best)) continue;
      if (z.kind === 'santa') { this.updateSanta(z, dt, target, best); continue; }
      if (z.kind === 'bunny' && best < z.r + target.r + 0.5) {   // there: boom
        this.explodeBunny(z, null);
        continue;
      }
      if (best < z.r + target.r + 0.25) {   // biting
        if (z.bite <= 0) {
          z.bite = ZOMBIE_BITE;
          this.biteTarget(z, target);
          sound.splatSmall();
        }
        continue;
      }
      this.walk(z, dt, target);
    }
    updateBalls(this, dt);
    // keep walkers from piling into one spot
    const zs = this.zombies.filter(z => !z.dead && !z.held && !z.air && (z.kind === 'zombie' || z.kind === 'bunny' || z.kind === 'hermit'));
    for (let i = 0; i < zs.length; i++) {
      for (let j = i + 1; j < zs.length; j++) {
        const a = zs[i], b = zs[j], dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy);
        if (d > 0 && d < a.r + b.r) {
          const push = (a.r + b.r - d) / 2, ux = dx / d, uy = dy / d;
          this.nudge(a, a.x - ux * push, a.y - uy * push);
          this.nudge(b, b.x + ux * push, b.y + uy * push);
        }
      }
    }
    for (const s of this.zombies) {   // and out of the sheep's and the dinosaur's way
      if (!['sheep', 'dino', 'santa', 'beetle', 'yeti'].includes(s.kind) || s.dead) continue;
      for (const z of zs) {
        const d = Math.hypot(z.x - s.x, z.y - s.y), min = s.r + z.r;
        if (d > 0 && d < min) this.nudge(z, s.x + (z.x - s.x) / d * min, s.y + (z.y - s.y) / d * min);
      }
    }
    for (const z of this.zombies.filter(z => z.dead)) this.drop(z);
    this.zombies = this.zombies.filter(z => !z.dead);
    for (const z of this.zombies) this.draw(z);
    this.trail.update(dt);
    this.remains.update(dt, (x, y) => this.groundAt(x, y));
    this.gore.update(dt, (x, y, size) => {
      if (Math.random() < 0.12) g.splats.add(x, y, rand(0, 6.3), size * 2.2, size * 2.2);
    });
  }

  // showing off (taunts.js): after destroying a tank, and with the game over all of them, again and again. Returns true
  // while z does nothing else
  celebrate(z, dt) {
    if (z.taunt > 0) {
      updateTaunt(this.game, z, dt, (x, y) => this.groundAt(x, y));
      return true;
    }
    if (this.state !== 'over' || z.under) return false;
    if (z.prey || z.fuse || z.host) this.release(z);
    z.pause = (z.pause ?? rand(0, 1.5)) - dt;
    if (z.pause <= 0) {
      z.pause = rand(0.2, 1.2);
      startTaunt(this.game, z, Math.random() < 0.2);   // not all shouting at once
    }
    return true;
  }

  // monster z has destroyed a tank (Game.killTank)
  taunt(z) {
    if (z.dead || z.taunt > 0) return;
    this.release(z);
    startTaunt(this.game, z);
  }

  release(z) {
    if (z.kind === 'santa') this.dropTank(z);
    if (z.kind === 'alien') this.letGo(z);
    BEASTS[z.kind]?.release(this, z);
    z.fuse = 0;
  }

  tooFar(z) {
    const [cx, cy] = this.centre(), [hw, hh] = this.game.halfView(COOP_VIEW);
    return Math.hypot(z.x - cx, z.y - cy) > Math.hypot(hw, hh) * 2.2;
  }

  // what monster z goes for, and how far it is: the nearest tank
  quarry(z, tanks) {
    let target = null, best = 1e9;
    for (const t of tanks) {
      const d = Math.hypot(t.x - z.x, t.y - z.y);
      if (d < best) { best = d; target = t; }
    }
    return [target, best];
  }

  biteTarget(z, target, n = 1) {
    this.game.hitTank(target, z, n);
  }

  // a dung beetle's ball at a castle's wall or tower (castle.js): true when it ends there
  ballHits() { return false; }

  // a dinosaur ran into a wall at (x, y)
  ram(x, y, n) {
    for (let k = 0; k < n; k++) this.game.destruction.hit(x, y);
  }

  // pushed by another monster to (x, y): out of walls, but never through one
  nudge(z, x, y) {
    const f = this.game.map.tank, [px, py] = f.collideCircle(x, y, z.r), d = Math.hypot(px - z.x, py - z.y);
    for (let k = 0; k <= d; k += 0.4) if (f.at(z.x + (px - z.x) * k / (d || 1), z.y + (py - z.y) * k / (d || 1)) < 0) return;
    if (f.at(px, py) > 0) [z.x, z.y] = [px, py];
    z.jostled = 0.5;   // seconds (detour.js)
  }

  // towards the target along the streets, and round what is in the way (detour.js)
  walk(z, dt, target) {
    const moved = walkTo(this.game.map, z, target, z.speed * (z.slow > 0 ? 0.5 : 1) * dt, dt);
    z.walk += moved * (z.kind === 'bunny' ? 0.35 : 1.6);
  }

  updateSheep(z, dt, tanks) {
    const g = this.game;
    let near = null, best = 45;
    for (const t of tanks) {
      let d = Math.hypot(t.x - z.x, t.y - z.y);
      const min = z.r + t.r;
      if (d > 0 && d < min) {   // solid: no driving through
        [t.x, t.y] = g.map.tank.collideCircle(z.x + (t.x - z.x) / d * min, z.y + (t.y - z.y) / d * min, t.r);
        d = min;
      }
      if (d < best) { best = d; near = t; }
    }
    if (near) {
      const a = Math.atan2(near.y - z.y, near.x - z.x) - z.angle;
      const want = Math.max(-1.1, Math.min(1.1, Math.atan2(Math.sin(a), Math.cos(a))));
      z.face += (want - z.face) * Math.min(1, dt * 4);
    }
    if (!z.fuse && best < SHEEP_FEAR) {
      z.fuse = 1e-3;
      sound.baa();
    }
    if (z.fuse) {
      z.fuse += dt / SHEEP_FUSE;
      if (z.fuse >= 1) this.explodeSheep(z, null);
    }
  }

  // it stalks the nearest tank; with a clear run at it, it stops to roar and then charges, hardly able to turn, so
  // it can be dodged: into a wall, which damages the house and leaves it dazed
  updateDino(z, dt, target, dist) {
    const g = this.game, turn = (want, rate) => {
      const d = Math.atan2(Math.sin(want - z.facing), Math.cos(want - z.facing));
      z.facing += Math.max(-rate * dt, Math.min(rate * dt, d));
      return Math.abs(d);
    };
    const to = Math.atan2(target.y - z.y, target.x - z.x);
    z.timer -= dt;
    z.rest -= dt;
    let gape = 0, low = 0;
    if (z.state === 'roar') {
      gape = 1;
      turn(to, 3);
      if (z.timer <= 0) {
        z.state = 'charge';
        z.timer = DINO_CHARGE;
      }
    } else if (z.state === 'charge') {
      gape = 0.6;
      low = 1;
      turn(to, 0.7);
      const c = Math.cos(z.facing), s = Math.sin(z.facing), v = DINO_RUN * dt, steps = Math.max(1, Math.ceil(v / 0.4));
      let wall = false;
      for (let k = 0; k < steps && !wall; k++) {
        const nx = z.x + c * v / steps, ny = z.y + s * v / steps;
        if (g.map.water.at(nx, ny) < z.r) { z.timer = 0; break; }   // pulls up at the river
        const [x, y] = g.map.tank.collideCircle(nx, ny, z.r);
        wall = (x - nx) * c + (y - ny) * s < -0.7 * v / steps;      // head on, not just brushing along it
        z.x = x;
        z.y = y;
      }
      z.walk += v * 0.9;
      if (wall) {
        z.state = 'stun';
        z.timer = DINO_STUN;
        const hx = z.x + c * (z.r + 0.3), hy = z.y + s * (z.r + 0.3);
        this.ram(hx, hy, DINO_WALL);
        g.burst(hx, hy, 24, [190, 170, 140], 10, 0.7, 2.4);
        g.cam.shake = Math.max(g.cam.shake || 0, 0.35);
        sound.collapse();
      } else if (z.timer <= 0) {
        z.state = 'stalk';
        z.rest = DINO_REST;
      }
    } else if (z.state === 'stun') {
      if (z.timer <= 0) {
        z.state = 'stalk';
        z.rest = DINO_REST;
      }
    } else {
      const off = Math.abs(Math.atan2(Math.sin(to - z.facing), Math.cos(to - z.facing)));
      if (z.rest <= 0 && dist < DINO_SEE && dist > 8 && off < 0.6 && this.clearRun(z, target)) {
        z.state = 'roar';
        z.timer = DINO_ROAR;
        g.cam.shake = Math.max(g.cam.shake || 0, 0.3);
        sound.roar();
      } else if (dist > z.r + target.r + 0.6) {
        this.walk(z, dt, target);
        turn(z.angle, 3);
      } else {
        turn(to, 3);
      }
    }
    // the bite: whatever the jaws or the chest reach
    if (z.state !== 'stun' && z.bite <= 0) {
      const hx = z.x + Math.cos(z.facing) * 4.6, hy = z.y + Math.sin(z.facing) * 4.6;
      for (const t of g.targets()) {
        if (!t.player || (Math.hypot(t.x - hx, t.y - hy) > DINO_JAWS + t.r && Math.hypot(t.x - z.x, t.y - z.y) > z.r + t.r + 0.7)) continue;
        z.bite = DINO_BITE;
        g.hitTank(t, z, DINO_DAMAGE);
        sound.splat();
        break;
      }
    }
    if (z.bite > DINO_BITE - 0.35) gape = Math.max(gape, (z.bite - DINO_BITE + 0.35) / 0.35);   // snapping shut
    z.gape += (gape - z.gape) * Math.min(1, dt * 12);
    z.low += (low - z.low) * Math.min(1, dt * 6);
  }

  // is there room for the dinosaur all the way to the target
  clearRun(z, t) {
    const f = this.game.map, d = Math.hypot(t.x - z.x, t.y - z.y);
    for (let k = 2; k < d - 2; k += 1.5) {
      const x = z.x + (t.x - z.x) * k / d, y = z.y + (t.y - z.y) * k / d;
      if (f.tank.at(x, y) < z.r * 0.8 || f.water.at(x, y) < z.r) return false;
    }
    return true;
  }

  // under the ground it heads for where it last felt a tank moving, and bursts up there
  updateWorm(z, dt, tanks) {
    const g = this.game;
    if (z.state === 'up') {
      z.upTime -= dt;
      let prey = null, reach = 30;   // turning to the nearest tank
      for (const t of tanks) {
        const d = Math.hypot(t.x - z.x, t.y - z.y);
        if (d < reach) { reach = d; prey = t; }
      }
      if (prey) {
        const a = Math.atan2(prey.y - z.y, prey.x - z.x) - z.angle, da = Math.atan2(Math.sin(a), Math.cos(a));
        z.angle += Math.max(-1.6 * dt, Math.min(1.6 * dt, da));
      }
      if (z.upTime <= 0) {
        z.state = 'under';
        z.under = true;
        z.head = null;
        z.cool = WORM_COOL;
        z.goal = null;
        z.felt = false;
        g.burst(z.x, z.y, 14, [110, 84, 56], 6, 0.5, 1.6);
      }
      return;
    }
    z.cool -= dt;
    let near = null, best = WORM_FEEL;
    for (const t of tanks) {
      const d = Math.hypot(t.x - z.x, t.y - z.y);
      if ((t.speedNow || 0) > 3 && d < best) { best = d; near = t; }
    }
    if (near) z.goal = [near.x, near.y];
    const [gx, gy] = z.goal || this.centre(this.d + 20);   // nothing felt: drift along with the camera
    const dx = gx - z.x, dy = gy - z.y, d = Math.hypot(dx, dy);
    const v = (z.goal ? WORM_SPEED : WORM_SPEED * 0.4) * dt;
    if (d > 0.01) {
      const step = Math.min(d, v);
      z.x += dx / d * step;
      z.y += dy / d * step;
      z.angle = Math.atan2(dy, dx);
    }
    if (z.goal && d < 12 && !z.felt) {   // closing in: a rumble
      z.felt = true;
      sound.rumble();
    }
    const wet = g.map.water.at(z.x, z.y) < 0;
    z.dirt -= dt;
    if (z.dirt <= 0 && d > 0.01) {   // earth thrown up, bubbles in the river
      z.dirt = 0.12;
      g.burst(z.x, z.y, 2, wet ? [170, 205, 235] : [96, 72, 48], 3, 0.5, 1.3);
    }
    const [lx, ly] = z.trailAt, gone = Math.hypot(z.x - lx, z.y - ly);
    z.ground = this.groundAt(z.x, z.y);
    if (gone >= TRAIL_STEP) {   // the trail it leaves, over roofs too
      if (!wet) this.trail.add((z.x + lx) / 2, (z.y + ly) / 2, z.ground + Z.scorch + 0.005, Math.atan2(z.y - ly, z.x - lx));
      z.trailAt = [z.x, z.y];
    }
    if (z.goal && d < 1.2 && z.cool <= 0 && g.map.water.at(z.x, z.y) > 1) this.erupt(z);
  }

  erupt(z) {
    const g = this.game;
    z.state = 'up';
    z.under = false;
    z.upTime = WORM_UP;
    z.room = Math.max(0.5, g.map.tank.at(z.x, z.y) - 1);   // so it doesn't lean into a wall
    for (const t of g.targets()) {
      if (t.player && Math.hypot(t.x - z.x, t.y - z.y) < WORM_HIT + t.r) g.hitTank(t, z, WORM_DAMAGE);
    }
    g.burst(z.x, z.y, 40, [110, 84, 56], 14, 0.8, 2.4);
    g.burst(z.x, z.y, 14, [70, 52, 34], 8, 1.0, 3.2);
    g.scorches.add(z.x, z.y, rand(0, 6.3), 7, 7);
    g.cam.shake = Math.max(g.cam.shake || 0, 0.4);
    sound.erupt();
  }

  // straight over walls and roofs at the nearest tank, on its legs
  updateSpider(z, dt, target, dist) {
    const g = this.game;
    const a = Math.atan2(target.y - z.y, target.x - z.x);
    let da = Math.atan2(Math.sin(a - z.angle), Math.cos(a - z.angle));
    z.angle += Math.max(-2.5 * dt, Math.min(2.5 * dt, da));
    const ox = z.x, oy = z.y;
    if (dist > z.r + target.r + 0.4) {
      const v = SPIDER_SPEED * (z.slow > 0 ? 0.5 : 1) * dt;
      let nx = z.x + Math.cos(z.angle) * v, ny = z.y + Math.sin(z.angle) * v;
      if (g.map.water.at(nx, ny) < z.r) [nx, ny] = g.map.water.collideCircle(nx, ny, z.r);   // it won't swim
      z.x = nx;
      z.y = ny;
    } else if (z.bite <= 0) {
      z.bite = SPIDER_BITE;
      if (target.tower) this.biteTarget(z, target, SPIDER_DAMAGE);   // castle defence's towers (traps.js)
      else g.hitTank(target, z, SPIDER_DAMAGE);
      sound.splat();
    }
    this.climb(z, dt, ox, oy);
  }

  // a spider that was at (ox, oy): its legs, and its height
  climb(z, dt, ox, oy) {
    z.vx = (z.x - ox) / Math.max(dt, 1e-3);
    z.vy = (z.y - oy) / Math.max(dt, 1e-3);
    // up over what is under the body and under its feet
    const floor = Math.max(this.groundAt(z.x, z.y), z.rig.feetHeight() - 1);
    z.ground = floor;
    z.z += (floor + BODY_UP - z.z) * Math.min(1, dt * 5);
    z.rig.update(z, dt, (x, y) => this.groundAt(x, y));
  }

  // it floats straight at the nearest tank, over houses and the river; close enough, it grabs it with a tentacle,
  // reels it in and squeezes, until it has held it ALIEN_GRAB seconds or taken ALIEN_LET hits meanwhile
  updateAlien(z, dt, target, dist) {
    const g = this.game, t = z.prey;
    z.cool -= dt;
    let moving = false, face = target;
    if (t) {
      z.timer -= dt;
      if (!t.alive || t.sinking || z.timer <= 0 || z.taken >= ALIEN_LET) {
        this.letGo(z);
      } else {
        let [hx, hy] = z.hold;   // where it holds the tank, drawn in towards it
        const dx = z.x - hx, dy = z.y - hy, d = Math.hypot(dx, dy);
        if (d > ALIEN_HOLD) {
          const step = Math.min(d - ALIEN_HOLD, ALIEN_PULL * dt);
          [hx, hy] = g.map.tank.collideCircle(hx + dx / d * step, hy + dy / d * step, g.tankR);
          if (g.map.water.at(hx, hy) < 0.5) [hx, hy] = z.hold;   // not into the river
        }
        z.hold = [hx, hy];
        t.x = hx;
        t.y = hy;
        t.speedNow = 0;
        z.squeeze -= dt;
        if (z.squeeze <= 0) {
          z.squeeze = ALIEN_SQUEEZE;
          g.hitTank(t, z, ALIEN_DAMAGE);
          sound.splatSmall();
        }
        face = t;
      }
    } else if (dist > ALIEN_HOLD) {
      const v = ALIEN_SPEED * (z.slow > 0 ? 0.5 : 1) * dt;
      z.x += Math.cos(z.angle) * v;
      z.y += Math.sin(z.angle) * v;
      moving = true;
    }
    if (!z.prey && z.cool <= 0 && dist < ALIEN_REACH && target.alive && !target.sinking && !busy(this, target)) {
      z.prey = target;
      z.hold = [target.x, target.y];
      z.timer = ALIEN_GRAB;
      z.squeeze = 0.5;
      z.taken = 0;
      sound.slurp();
    }
    const a = Math.atan2(face.y - z.y, face.x - z.x), da = Math.atan2(Math.sin(a - z.angle), Math.cos(a - z.angle));
    z.angle += Math.max(-2 * dt, Math.min(2 * dt, da));
    this.hover(z, dt, moving);
  }

  hover(z, dt, moving) {
    // up over the roofs under it and just ahead
    let floor = 0;
    for (const [ox, oy] of [[0, 0], [3, 0], [-3, 0], [0, 3], [0, -3]]) floor = Math.max(floor, this.groundAt(z.x + ox, z.y + oy));
    z.ground = this.groundAt(z.x, z.y);
    z.z += (floor + ALIEN_HOVER - z.z) * Math.min(1, dt * 2.5);
    z.pulse += dt * (moving ? 4 : 2);
  }

  // it walks at the nearest tank until it sees it from HERMIT_KEEP, then stands and stares; every HERMIT_EVERY
  // seconds its eyes blaze up and it fires at where that tank was HERMIT_LAG seconds before, so a tank that keeps
  // moving is safe and one that stands still is hit. Returns false to bite like a zombie (a tank right next to it)
  updateHermit(z, dt, target, dist) {
    const g = this.game, face = (x, y, rate) => {
      const d = Math.atan2(y - z.y, x - z.x) - z.angle;
      z.angle += Math.max(-rate * dt, Math.min(rate * dt, Math.atan2(Math.sin(d), Math.cos(d))));
    };
    z.cool -= dt;
    if (z.charge > 0) {   // staring at the spot, eyes blazing
      face(z.spot[0], z.spot[1], 6);
      z.charge -= dt;
      if (z.charge <= 0) this.fireHermit(z);
      return true;
    }
    if (dist < z.r + target.r + 0.25) return false;
    const [prey, far] = this.laserTarget(z, target, dist);   // up on the castle walls: shot at over everything
    const sees = prey && far < this.hermitRange && (prey.z > 0 || this.clearShot(z.x, z.y, prey.x, prey.y));
    if (z.cool <= 0 && sees) {
      // picked HERMIT_CHARGE early, so when it fires the spot is where the tank was HERMIT_LAG seconds ago
      const spot = this.past(prey, HERMIT_LAG - HERMIT_CHARGE);
      if (spot[2] > 0 || this.clearShot(z.x, z.y, spot[0], spot[1])) {
        z.spot = spot;
        z.charge = HERMIT_CHARGE;
        z.cool = HERMIT_EVERY * rand(0.85, 1.15);
        sound.charge();
        return true;
      }
    }
    if (sees && far < HERMIT_KEEP) face(prey.x, prey.y, 4);
    else this.walk(z, dt, target);
    return true;
  }

  get hermitRange() { return HERMIT_RANGE; }

  // the tank a hermit shoots at, and how far it is: what it goes for (castle.js: any tank in reach)
  laserTarget(z, target, dist) {
    return target.player ? [target, dist] : [null, Infinity];
  }

  // where tank t was `ago` seconds ago (as far back as is known): [x, y, height]
  past(t, ago) {
    const p = t.past, when = this.game.time - ago;
    if (!p || !p.length) return [t.x, t.y, t.z || 0];
    let k = 0;
    while (k + 1 < p.length && p[k + 1][0] <= when) k++;
    return [p[k][1], p[k][2], p[k][3] || 0];
  }

  // nothing that stops a shell between the two points
  clearShot(x0, y0, x1, y1) {
    const f = this.game.map.shot, d = Math.hypot(x1 - x0, y1 - y0);
    for (let k = 1; k < d; k += 0.7) if (f.at(x0 + (x1 - x0) * k / d, y0 + (y1 - y0) * k / d) < 0.2) return false;
    return true;
  }

  // the laser: from its eyes down to the spot (or the wall in the way), hurting every tank it crosses; at a tank up
  // on the castle walls, over everything to the spot, hurting tanks up there
  fireHermit(z) {
    const g = this.game, [ax, ay, az] = z.spot, d = Math.hypot(ax - z.x, ay - z.y) || 1;
    const c = (ax - z.x) / d, s = (ay - z.y) / d, up = az > 0;
    let len = up ? d : 0;
    while (len < d && g.map.shot.at(z.x + c * len, z.y + s * len) > 0.2) len = Math.min(d, len + 0.4);
    const ex = z.x + c * len, ey = z.y + s * len;
    for (const t of g.targets()) {
      if (!t.player || !t.alive || Math.abs((t.z || 0) - az) > 2) continue;
      const dx = t.x - z.x, dy = t.y - z.y, along = dx * c + dy * s;
      if (along > 1 && along < len + t.r && Math.abs(dx * s - dy * c) < t.r + 0.3) g.hitTank(t, z, HERMIT_DAMAGE);
    }
    if (len < d - 0.01) g.destruction.hit(ex, ey);
    g.burst(ex, ey, 14, [255, 70, 50], 9, 0.35, 1.3);
    if (!up) g.scorches.add(ex, ey, rand(0, 6.3), 2.4, 2.4);
    this.beam(z.eye, [ex, ey, up ? az + 0.8 : Z.scorch]);
    z.spot = null;
    sound.laser();
  }

  // a red beam with a white-hot core between two points in 3D
  beam([x0, y0, z0], [x1, y1, z1]) {
    const from = new THREE.Vector3(x0, y0, z0), dir = new THREE.Vector3(x1, y1, z1).sub(from), len = dir.length();
    for (const [w, col] of [[0.32, [1, 0.12, 0.08]], [0.1, [1, 0.85, 0.8]]]) {
      const mesh = new THREE.Mesh(BEAM, new THREE.MeshBasicMaterial({ color: new THREE.Color(...col), transparent: true,
        depthWrite: false, blending: THREE.AdditiveBlending }));
      mesh.position.copy(from).addScaledVector(dir, 0.5);
      mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
      mesh.scale.set(w, len, w);
      mesh.renderOrder = LAYER + 2;
      this.game.scene.add(mesh);
      this.beams.push({ mesh, life: BEAM_FADE });
    }
  }

  updateBeams(dt) {
    for (const b of this.beams) {
      b.life -= dt;
      b.mesh.material.opacity = Math.max(0, b.life / BEAM_FADE);
      if (b.life <= 0) {
        this.game.scene.remove(b.mesh);
        b.mesh.material.dispose();
      }
    }
    this.beams = this.beams.filter(b => b.life > 0);
  }

  // he waddles at the nearest tank; reaching it, he lifts it over his head, turns to the nearest house and throws
  // it there: the tank takes SANTA_DAMAGE, the house SANTA_WALL hits. SANTA_LET hits meanwhile make him drop it
  updateSanta(z, dt, target, dist) {
    const g = this.game, t = z.prey, ease = (want, rate) => { z.arms += (want - z.arms) * Math.min(1, dt * rate); };
    const face = (x, y, rate) => {
      const d = Math.atan2(y - z.y, x - z.x) - z.angle;
      z.angle += Math.max(-rate * dt, Math.min(rate * dt, Math.atan2(Math.sin(d), Math.cos(d))));
    };
    z.cool -= dt;
    z.timer -= dt;
    if (z.state === 'chase') {
      ease(0, 6);
      if (dist < z.r + target.r + 0.5 && z.cool <= 0 && target.alive && !target.sinking && !busy(this, target)) {
        z.prey = target;
        z.state = 'lift';
        z.timer = SANTA_LIFT;
        z.taken = 0;
        target.carried = z;
        target.lift = 0;
        sound.hoho();
      } else if (dist > z.r + target.r + 0.3) {
        this.walk(z, dt, target);
      } else {
        face(target.x, target.y, 4);
      }
      return;
    }
    if (!t || !t.alive || t.sinking) return this.dropTank(z);
    if (z.state === 'lift') {
      ease(1, 5);
      if (z.timer <= 0) {
        z.state = 'wind';
        z.timer = SANTA_WIND;
        z.goal = this.throwSpot(z);
      }
    } else {   // winding up to throw, facing the house
      ease(1.3, 8);
      face(z.goal.x, z.goal.y, 6);
      if (z.timer <= 0) {
        const [hx, hy, hz] = z.hands, d = Math.hypot(z.goal.x - hx, z.goal.y - hy);
        this.flights.push({ t, from: [hx, hy, hz + 0.3], to: [z.goal.x, z.goal.y], wall: z.goal.wall, u: 0,
                            dur: Math.max(0.3, d / SANTA_FLY), arc: 2 + d * 0.12, damage: SANTA_DAMAGE, by: z });
        t.carried = 'flying';
        z.prey = null;
        z.state = 'chase';
        z.cool = SANTA_COOL;
        z.arms = 0;
        sound.whoosh();
        return;
      }
    }
    // the tank in his hands, drawn up as he lifts it
    const [hx, hy, hz] = z.hands, k = Math.min(1, dt * 12);
    t.x += (hx - t.x) * k;
    t.y += (hy - t.y) * k;
    t.lift = (t.lift || 0) + (hz + 0.3 - (t.lift || 0)) * k;
    t.speedNow = 0;
  }

  // where to throw: the nearest standing house he can see, else a few metres off on open ground. Returns the spot
  // the tank lands on ({x, y}, in front of the wall) and the point of the wall it hits ({wall: [x, y]} or null)
  throwSpot(z) {
    const g = this.game, f = g.map.shot;
    let best = null;
    for (let a = 0; a < Math.PI * 2; a += 0.15) {
      const c = Math.cos(a), s = Math.sin(a);
      for (let d = 3; d < SANTA_REACH; d += 0.7) {
        const x = z.x + c * d, y = z.y + s * d;
        if (f.at(x, y) > 0.2) continue;
        const back = d - g.tankR - 0.4;
        if (back > 4 && (!best || d < best.d) && g.destruction.buildingAt(x, y, 0, true) >= 0) {
          best = { d, x: z.x + c * back, y: z.y + s * back, wall: [x, y] };
        }
        break;
      }
    }
    if (best) return best;
    for (let tries = 0; tries < 40; tries++) {
      const a = rand(0, Math.PI * 2), d = rand(8, 16), x = z.x + Math.cos(a) * d, y = z.y + Math.sin(a) * d;
      if (g.map.tank.at(x, y) > g.tankR + 0.3 && g.map.water.at(x, y) > 2) return { x, y, wall: null };
    }
    return { x: z.x + Math.cos(z.angle) * 3, y: z.y + Math.sin(z.angle) * 3, wall: null };
  }

  // he lets go: the tank drops where it is
  dropTank(z) {
    const t = z.prey;
    z.prey = null;
    z.state = 'chase';
    z.cool = SANTA_COOL;
    if (!t || t.carried !== z) return;
    t.carried = 'flying';
    this.flights.push({ t, from: [t.x, t.y, t.lift || 0], to: [t.x, t.y], wall: null, u: 0, dur: 0.35, arc: 0, damage: 0 });
  }

  // thrown tanks: along an arc, tumbling, into the wall (or onto the ground)
  updateFlights(dt) {
    const g = this.game;
    for (const f of this.flights) {
      const t = f.t;
      f.u = Math.min(1, f.u + dt / f.dur);
      if (!t.alive || t.sinking) f.u = 1;
      const [x0, y0, z0] = f.from, [x1, y1] = f.to, u = f.u;
      t.x = x0 + (x1 - x0) * u;
      t.y = y0 + (y1 - y0) * u;
      t.lift = z0 * (1 - u) + f.arc * Math.sin(Math.PI * u);
      t.tumble = f.arc ? u * Math.PI * 2 : 0;
      t.speedNow = 0;
      if (u < 1) continue;
      Object.assign(t, { carried: null, lift: 0, tumble: 0 });
      if (!t.alive || t.sinking) continue;
      [t.x, t.y] = g.map.tank.collideCircle(t.x, t.y, g.tankR);
      if (f.wall) {
        for (let k = 0; k < SANTA_WALL; k++) g.destruction.hit(...f.wall);
        g.burst(...f.wall, 30, [190, 170, 140], 12, 0.8, 2.6);
        g.cam.shake = Math.max(g.cam.shake || 0, 0.4);
        sound.collapse();
      } else if (f.arc) {
        g.burst(t.x, t.y, 16, [150, 130, 100], 8, 0.5, 1.8);
        sound.boom();
      }
      if (f.damage) g.hitTank(t, f.by || null, f.wall ? f.damage : f.damage - 1);
      if (g.map.water.at(t.x, t.y) < -0.2) g.fallIn(t);
    }
    this.flights = this.flights.filter(f => f.u < 1);
  }

  letGo(z) {
    z.prey = null;
    z.hold = null;
    z.cool = ALIEN_COOL;
  }

  draw(z) {
    this.drawPlain(z);
    // up on a heap of rubble; the others see to it themselves (groundAt)
    const heap = ['spider', 'alien', 'worm', 'mosquito', 'snake'].includes(z.kind) ? 0 : this.game.destruction.heightAt(z.x, z.y);
    if (heap) {
      for (const o of [z.rig?.root, z.mesh, z.shadow, z.glow]) if (o) o.position.z += heap;
      for (const p of [z.eye, z.hands, z.head]) if (p) p[2] += heap;
    }
    if (z.taunt > 0) poseTaunt(this.game, z);
  }

  drawPlain(z) {
    const white = z.flash > 0 ? 3 : 1;
    if (z.mesh) z.mesh.material.color.setRGB(white, white, white);
    if (BEASTS[z.kind]) BEASTS[z.kind].draw(this, z);
    else if (z.kind === 'zombie') {
      z.mesh.position.set(z.x, z.y, Z.body + (z.lift || 0));
      z.mesh.rotation.z = z.angle;
      z.mesh.material.map = z.look[Math.floor(z.walk) % WALK_FRAMES];
    } else if (z.kind === 'bunny') {
      const hop = Math.abs(Math.sin(z.walk * Math.PI));
      z.rig.update(z.x, z.y, z.angle, z.walk, hop, hop * BUNNY_HOP, z.flash > 0);
      z.shadow.position.set(z.x - 0.3 - hop * 0.4, z.y + 0.45 + hop * 0.8, Z.shadow);
      z.shadow.scale.setScalar(1.35 - 0.25 * hop);
    } else if (z.kind === 'dino') {
      z.head = z.rig.update(z.x, z.y, z.facing, z.walk, this.clock,
                            { gape: z.gape, low: z.low, dizzy: z.state === 'stun', flash: z.flash > 0 });
      z.shadow.position.set(z.x - 0.9, z.y + 1.8, Z.shadow);
      z.shadow.rotation.z = z.facing;
      z.shadow.scale.set(12, 4.5, 1);
    } else if (z.kind === 'sheep') {
      z.rig.update(z.x, z.y, z.angle, z.face, this.clock, Math.min(1, z.fuse), z.flash > 0);
      z.shadow.position.set(z.x - 0.5, z.y + 1.0, Z.shadow);
      z.shadow.rotation.z = z.angle;
      z.shadow.scale.set(6.5, 4.6, 1);
    } else if (z.kind === 'hermit') {
      const k = z.charge > 0 ? 1 - z.charge / HERMIT_CHARGE : 0;
      z.eye = z.rig.update(z.x, z.y, z.angle, z.walk * 1.5, this.clock, k, z.flash > 0);
      const c = Math.cos(z.angle), s = Math.sin(z.angle);   // just ahead of the face, small until it charges
      z.glow.position.set(z.eye[0] + c * 0.15, z.eye[1] + s * 0.15, z.eye[2] + 0.4);
      z.glow.scale.setScalar(0.28 + 0.04 * Math.sin(this.clock * 5) + 1.4 * k);
      z.shadow.position.set(z.x - 1.3, z.y + 2.5, Z.shadow);
      z.shadow.rotation.z = Math.atan2(2.5, -1.3);
      z.shadow.scale.set(7.2, 2.6, 1);
      z.mark.visible = !!z.spot;
      if (z.spot) {
        z.mark.position.set(z.spot[0], z.spot[1], z.spot[2] + Z.scorch + 0.02);
        z.mark.scale.setScalar(0.6 + 0.6 * k + 0.15 * Math.sin(this.clock * 30));
      }
    } else if (z.kind === 'santa') {
      z.hands = z.rig.update(z.x, z.y, z.angle, z.walk * 1.2, this.clock, z.arms, z.flash > 0);
      z.shadow.position.set(z.x - 1.75, z.y + 3.5, Z.shadow);
      z.shadow.rotation.z = Math.atan2(3.5, -1.75);
      z.shadow.scale.set(11, 5.3, 1);
    } else if (z.kind === 'alien') {
      z.rig.update(z.x, z.y, z.z, z.angle, this.clock, z.pulse, z.prey ? [z.prey.x, z.prey.y] : null, z.flash > 0);
      const lift = z.z - (z.ground || 0);   // its shadow, away from the sun and softer the higher it floats
      z.shadow.position.set(z.x - lift * 0.3, z.y + lift * 0.6, (z.ground || 0) + Z.shadow);
      z.shadow.scale.setScalar(13 + lift * 0.4);
    } else if (z.kind === 'worm') {
      const up = z.state === 'up';
      z.mesh.visible = !up;
      z.mesh.position.set(z.x, z.y, (z.ground || 0) + Z.scorch + 0.01);
      z.mesh.rotation.z = z.angle;
      z.mesh.scale.setScalar(1 + 0.08 * Math.sin(this.clock * 12));
      z.shadow.visible = up;
      if (!up) {
        z.rig.hide();
        return;
      }
      z.head = z.rig.update(z.x, z.y, z.angle, WORM_UP - z.upTime, z.upTime, z.room, z.flash > 0);
      // its shadow on the ground, from the hole to under the head, away from the sun
      const [hx, hy, hz] = z.head, sx = hx - hz * 0.3 - z.x, sy = hy + hz * 0.6 - z.y;
      z.shadow.position.set(z.x + sx / 2, z.y + sy / 2, Z.shadow);
      z.shadow.rotation.z = Math.atan2(sy, sx);
      z.shadow.scale.set(Math.hypot(sx, sy) + 5, 5, 1);
    } else {
      z.mesh.position.set(z.x, z.y, z.z);
      z.mesh.rotation.z = z.angle;
      z.shadow.position.set(z.x, z.y, (z.ground || 0) + Z.shadow);
    }
  }

  // a bunny goes off: hurts tanks and monsters around, and a fountain of blood
  explodeBunny(z, by) {
    const g = this.game;
    z.dead = true;
    this.kills++;
    if (by && by.player) by.player.score += POINTS.bunny;
    this.game.deeds.monster(z, by);
    this.blast(z, BUNNY_BLAST, BUNNY_DAMAGE, by);
    this.gore.fountain(z.x, z.y);
    g.burst(z.x, z.y, 20, [255, 170, 70], 14, 0.4, 2.6);
    g.burst(z.x, z.y, 24, [170, 10, 20], 10, 0.6, 1.8);
    g.splats.add(z.x, z.y, rand(0, 6.3), 5, 5);
    g.scorches.add(z.x, z.y, rand(0, 6.3), 4, 4);
    g.cam.shake = Math.max(g.cam.shake || 0, 0.2);
    sound.boom();
    sound.splat();
  }

  // everything within reach of a monster going off is hurt: tanks and monsters
  blast(z, reach, damage, by) {
    const g = this.game, was = g.how;
    g.how = 'chain';
    for (const t of g.targets()) {
      if (t === z || Math.hypot(t.x - z.x, t.y - z.y) >= reach + t.r) continue;
      if (t.player) g.hitTank(t, null, damage);
      else this.hurt(t, damage, by);
    }
    g.how = was;
  }

  // blood and wool everywhere
  explodeSheep(z, by) {
    const g = this.game;
    z.dead = true;
    this.kills++;
    if (by && by.player) by.player.score += POINTS.sheep;
    this.game.deeds.monster(z, by);
    this.blast(z, SHEEP_BLAST, SHEEP_DAMAGE, by);
    this.gore.wool(z.x, z.y);
    this.gore.fountain(z.x, z.y, 320, 1.15);
    g.burst(z.x, z.y, 24, [255, 170, 70], 16, 0.4, 3);
    g.burst(z.x, z.y, 30, [170, 10, 20], 13, 0.7, 2.2);
    for (let i = 0; i < 4; i++) g.splats.add(z.x + rand(-2, 2), z.y + rand(-2, 2), rand(0, 6.3), 6, 6);
    g.cam.shake = Math.max(g.cam.shake || 0, 0.35);
    sound.boom();
    sound.splat();
  }

  // a shell or weapon hit; by: the tank that fired (gets the kill)
  hurt(z, dmg, by) {
    if (z.dead || z.rider || (z.host && by?.player === z.host.player)) return;   // a mosquito: only a teammate can get it off
    const g = this.game;
    z.hp -= z.kind === 'worm' && !z.under ? dmg * WORM_SOFT : dmg;
    z.flash = 0.08;
    z.slow = SLOW_TIME;
    if (z.kind === 'alien' && z.prey) {
      if (by?.player && z.taken < ALIEN_LET && z.taken + dmg >= ALIEN_LET) g.deeds.did(by.player, 'rescue');
      z.taken += dmg;
    }
    if (z.kind === 'santa' && z.prey && (z.taken += dmg) >= SANTA_LET) {
      if (by?.player) g.deeds.did(by.player, 'rescue');
      this.dropTank(z);
    }   // shot enough: lets go
    const goo = z.kind === 'spider' ? [70, 110, 40] : z.kind === 'alien' ? [110, 250, 220] : z.kind === 'yeti' ? [220, 235, 250] : z.kind === 'snake' ? [120, 170, 50] : [150, 30, 30];
    g.burst(z.x, z.y, 6, goo, 8, 0.3, 1);
    if (z.hp > 0) return;
    if (z.kind === 'bunny') return this.explodeBunny(z, by);
    if (z.kind === 'sheep') return this.explodeSheep(z, by);
    z.dead = true;
    this.kills++;
    if (by && by.player) by.player.score += POINTS[z.kind];
    g.deeds.monster(z, by);
    if (BEASTS[z.kind]) return BEASTS[z.kind].die(this, z);
    if (z.kind === 'spider') {   // falls apart: its body and every leg bone lie about
      g.burst(z.x, z.y, 40, [90, 140, 50], 14, 0.7, 2.4);
      g.splats.add(z.x, z.y, rand(0, 6.3), 7, 7);
      this.gore.fountain(z.x, z.y, 120, 0.6);
      this.remains.shatter([...z.rig.meshes, z.mesh], z.x, z.y,
        { flat: [z.mesh], materials: [z.rig.meshes[0].material, z.mesh.material], force: 0.8 });
      z.rig = z.mesh = null;
      sound.crunch();
      return;
    }
    if (z.kind === 'alien') {
      g.burst(z.x, z.y, 50, [110, 250, 220], 15, 0.8, 2.6);
      g.burst(z.x, z.y, 30, [140, 60, 180], 11, 0.7, 2.2);
      for (let i = 0; i < 3; i++) g.splats.add(z.x + rand(-3, 3), z.y + rand(-3, 3), rand(0, 6.3), 7, 7);
      this.gore.fountain(z.x, z.y, 200, 0.9);
      g.cam.shake = Math.max(g.cam.shake || 0, 0.3);
      sound.warble();
      sound.collapse();
      return;
    }
    if (z.kind === 'santa') {   // up in smoke; his suit stays behind
      this.remains.vanish(z.rig, z.x, z.y, z.angle, z.rig.root.scale.x);
      z.rig = null;
      sound.poof();
      return;
    }
    if (z.kind === 'hermit') {   // into light, rising to the sky
      g.burst(z.x, z.y, 30, [255, 230, 160], 10, 0.7, 1.8);
      this.remains.ascend(z.rig, z.x, z.y, g.camera.position.z);
      z.rig = null;
      sound.ascend();
      return;
    }
    if (z.kind === 'dino') {
      g.burst(z.x, z.y, 50, [150, 40, 30], 16, 0.8, 3);
      for (let i = 0; i < 4; i++) g.splats.add(z.x + rand(-3, 3), z.y + rand(-3, 3), rand(0, 6.3), 7, 7);
      this.gore.fountain(z.x, z.y, 350, 1);
      g.cam.shake = Math.max(g.cam.shake || 0, 0.4);
      this.remains.shatterRig(z.rig, z.x, z.y);   // falls apart: legs, tail, head and jaw lie about
      z.rig = null;
      sound.fallApart();
      return;
    }
    if (z.kind === 'worm') {
      g.burst(z.x, z.y, 40, [140, 60, 50], 14, 0.7, 2.6);
      g.splats.add(z.x, z.y, rand(0, 6.3), 6, 6);
      this.gore.fountain(z.x, z.y, 140, 0.7);
      sound.collapse();
      return;
    }
    g.burst(z.x, z.y, 18, [140, 20, 20], 10, 0.5, 1.6);
    g.burst(z.x, z.y, 8, [120, 160, 90], 6, 0.4, 1.2);
    g.splats.add(z.x, z.y, rand(0, 6.3), 3.4, 3.4);
    sound.splat();
  }

  // a shell at (x, y): the monster it hits, if any (a worm that is up and a dinosaur also by the head)
  // not: those it has been through already; by: the tank that fired it
  zombieAt(x, y, r, not = null, by = null) {
    return this.zombies.find(z => !z.dead && !z.rider && !not?.has(z) && !(by && z.host === by) && (Math.hypot(z.x - x, z.y - y) < z.r + r
      || (z.head && Math.hypot(z.head[0] - x, z.head[1] - y) < z.r + r)
      || (z.line && !z.prey && z.line.some(p => Math.hypot(p[0] - x, p[1] - y) < 0.5 + r))));   // a snake all along
  }

  leave() {
    this.reset();
    this.state = 'lobby';
  }
}
