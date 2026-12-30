// Special weapons bought in the math break's shop (bank.js), fired with the special button (X / LT, F, /).
// LB (R, right Shift) picks the next item a player owns. Power-ups bought in the shop are used the same way.
// Every weapon hurts game.targets() that game.foe() allows (never the one who fired), through game.damage().
import * as THREE from '../vendor/three.module.js';
import { sound } from './audio.js';
import { Z } from './world.js';
import { ITEMS, ITEM_KEYS } from './bank.js';
import { Planes } from './plane.js';

export const HIGH_CLEAR = 25;  // metres what is fired from the castle walls flies over what is lower than them
const ROCKET_SPEED = 70;      // m/s (shells fly 48)
const ROCKET_LIFE = 2.5;
const BLAST_R = 6;            // rocket, mine and mortar blasts: radius in metres
const BLAST_DAMAGE = 2;
const BLAST_HITS = 3;         // hits a blast does to a building (destruction.js)
const MINE_ARM = 1.0;         // seconds before a dropped mine goes off when touched
const MINE_TOUCH = 2.4;       // metres from a target's edge
const MINE_FUSE = 10;         // seconds until a mine nobody touched goes off by itself
const MINE_MAX = 16, MINE_MAX_CASTLE = 80;
const MORTAR_MIN = 15;        // the target walks out from here while the button is held ...
const MORTAR_MAX = 80;        // ... up to here
const MORTAR_AIM_SPEED = 35;  // m/s
const MORTAR_FLIGHT = 1.1;
const TESLA_RANGE = 28;       // first target within this, then on to anyone this close to the last one hit
const TESLA_CHAIN = 9;
const TESLA_DAMAGE = 1;
const LASER_RANGE = 150;
const LASER_WIDTH = 1.2;      // how close to the beam counts as hit
const LASER_DAMAGE = 2;
const LASER_FADE = 0.35;
const FLAME_TIME = 2.5;       // seconds one use of the flamethrower burns; it follows the turret
const FLAME_RANGE = 16;
const FLAME_SPREAD = 0.24;    // half angle of the cone, radians
const FLAME_DAMAGE = 1;
const FLAME_TICK = 0.35;      // seconds between hits on a monster in the fire ...
const FLAME_TANK_TICK = 1.05; // ... and on a tank (it can't be hurt again for a second anyway) ...
const FLAME_TANK_MAX = 2;     // ... which one use hurts at most this much
const FLAME_WALL_TICK = 0.8;  // seconds between hits on a building
const FLAME_SPEED = 26;       // m/s
const FLAMES_MAX = 600;
const HOP_MIN = 8, HOP_MAX = 60;   // the teleporter: the ring walks out from and to here ...
const HOP_REST = 20;          // ... and seconds until the next jump
const HOP_ROOM = 1.3;         // metres free around where it lands (a tank is 1.05)
const HOP_RING = 2.6;
const POWER_UPS = ['turbo', 'shield', 'triple', 'repair'];
const LAYER = { mine: 4, mortar: 9, beam: 10 };

function ringTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  g.strokeStyle = '#fff';
  g.lineWidth = 7;
  g.setLineDash([16, 10]);
  g.beginPath();
  g.arc(64, 64, 58, 0, Math.PI * 2);
  g.stroke();
  g.setLineDash([]);
  g.lineWidth = 4;
  for (const [x0, y0, x1, y1] of [[64, 40, 64, 88], [40, 64, 88, 64]]) {
    g.beginPath();
    g.moveTo(x0, y0);
    g.lineTo(x1, y1);
    g.stroke();
  }
  return new THREE.CanvasTexture(c);
}

function mineTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  for (let i = 0; i < 8; i++) {   // spikes
    const a = i * Math.PI / 4;
    g.fillStyle = '#2b2b2b';
    g.beginPath();
    g.arc(32 + Math.cos(a) * 24, 32 + Math.sin(a) * 24, 5, 0, Math.PI * 2);
    g.fill();
  }
  g.fillStyle = '#3c3c38';
  g.beginPath();
  g.arc(32, 32, 22, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = '#151515';
  g.lineWidth = 3;
  g.stroke();
  return new THREE.CanvasTexture(c);
}

let over = false;   // castle defence: what is fired shows over the castle (Game.drawOver)

function flat(w, h, map, opts = {}) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h),
                           new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, depthTest: !over, ...opts }));
  return m;
}

// a soft, ragged puff
function puffTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  for (let i = 0; i < 9; i++) {
    const a = i / 8 * Math.PI * 2, d = i ? 11 : 0, r = i ? 11 + Math.random() * 7 : 22;
    const x = 32 + Math.cos(a) * d, y = 32 + Math.sin(a) * d, grad = g.createRadialGradient(x, y, 0, x, y, r);
    grad.addColorStop(0, 'rgba(255, 255, 255, 0.55)');
    grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
  }
  return new THREE.CanvasTexture(c);
}

// Fire: puffs thrown out of the barrel that swell, rise and cool from yellow through red to smoke. They lick along
// walls instead of going through.
class Flames {
  constructor(scene) {
    this.mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({ map: puffTexture(), transparent: true, depthWrite: false }), FLAMES_MAX);
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(FLAMES_MAX * 3), 3);
    this.mesh.renderOrder = LAYER.beam;
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    scene.add(this.mesh);
    this.puffs = [];
  }

  add(x, y, vx, vy, life, size) {
    if (this.puffs.length >= FLAMES_MAX) this.puffs.shift();
    this.puffs.push({ x, y, z: Z.bullet, vx, vy, age: 0, life, size, turn: Math.random() * 6 });
  }

  update(dt, shot) {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 0, 1);
    const at = new THREE.Vector3(), s = new THREE.Vector3();
    for (const p of this.puffs) {
      p.age += dt / p.life;
      const drag = Math.exp(-1.3 * dt);
      p.vx *= drag;
      p.vy *= drag;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += (0.6 + 3 * p.age) * dt;
      if (shot.at(p.x, p.y) < 0.4) {
        const [nx, ny] = shot.normal(p.x, p.y), into = p.vx * nx + p.vy * ny;
        if (into < 0) {
          p.vx -= into * nx;
          p.vy -= into * ny;
        }
        [p.x, p.y] = shot.collideCircle(p.x, p.y, 0.4);
      }
    }
    this.puffs = this.puffs.filter(p => p.age < 1);
    this.puffs.forEach((p, i) => {
      const k = p.age, size = p.size * (0.35 + 1.5 * k) * Math.min(1, (1 - k) * 3.5);
      m.compose(at.set(p.x, p.y, p.z), q.setFromAxisAngle(up, p.turn + k * 2), s.set(size, size * 0.8, 1));
      this.mesh.setMatrixAt(i, m);
      const c = k < 0.3 ? [1, 0.95 - k * 1.2, 0.5 - k * 1.5] : k < 0.75 ? [1 - (k - 0.3) * 0.6, 0.59 - (k - 0.3) * 1.15, 0.04]
        : [0.2, 0.15, 0.13];
      this.mesh.instanceColor.setXYZ(i, ...c);
    });
    this.mesh.count = this.puffs.length;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.instanceColor.needsUpdate = true;
  }

  clear() {
    this.puffs = [];
    this.mesh.count = 0;
  }
}

export class Weapons {
  constructor(game) {
    this.game = game;
    this.rockets = [];
    this.mines = [];
    this.shells = [];      // mortar rounds in the air
    this.beams = [];       // laser beams fading out
    this.streams = [];     // flamethrowers burning
    this.flames = new Flames(game.scene);
    this.planes = new Planes(game);
    this.ring = ringTexture();
    this.mineTex = mineTexture();
    this.used = {};        // uses per item, for the browser test
  }

  drawOver(on) {
    over = on;
    this.flames.mesh.material.depthTest = !on;
  }

  // how many of an item a player has: bought ones, and the free ones of a castle defence (castle.js)
  // (the plane and the teleporter only while fitted on the turret, never in a race; the plane once a game or wave)
  count(p, key) {
    if (key === 'letalo') return this.game.mode !== 'race' && !p.flown && p.fit?.extra === key ? 1 : 0;
    if (key === 'teleport') return this.game.mode !== 'race' && p.fit?.extra === key ? 1 : 0;
    return this.game.bank.count(p.name, key) + (p.free?.[key] || 0);
  }
  // seconds until the teleporter is charged again
  rest(p) { return Math.max(0, (p.hopAt || 0) - this.game.time); }
  // castle defence's traps only there
  owned(p) { return ITEM_KEYS.filter(k => this.count(p, k) > 0 && (!ITEMS[k].castle || this.game.mode === 'castle')); }
  take(p, key) {
    if (!(p.free?.[key] > 0)) return this.game.bank.take(p.name, key);
    p.free[key]--;
    return true;
  }

  // the item a player has selected, or the first one they own
  selected(p) {
    const owned = this.owned(p);
    if (!owned.includes(p.item)) p.item = owned[0] || null;
    return p.item;
  }

  cycle(p) {
    const owned = this.owned(p);
    if (!owned.length) return;
    p.item = owned[(owned.indexOf(this.selected(p)) + 1) % owned.length];
    sound.tick();
  }

  // per tank per frame: cycle, use, and the mortar's hold-to-aim
  control(t, pad, held) {
    const p = t.player;
    if (this.game.inLobby()) return;   // they rest between games (LB picks the track there)
    if (pad.pressed.has('cycle')) this.cycle(p);
    const key = this.selected(p);
    if (t.aim != null) {   // aiming the mortar or the teleporter: the target walks out while the button is held
      t.aim = Math.min(t.hop ? HOP_MAX : MORTAR_MAX, t.aim + MORTAR_AIM_SPEED * this.game.dt);
      this.showAim(t);
      if (!pad.held.has('special') || held) this.release(t, held);
      return;
    }
    if (held || !key || !pad.pressed.has('special')) return;
    t.cheer = 0;   // done celebrating: the turret back where it points (taunts.js)
    if (key === 'plamen' && this.streams.some(s => s.owner === t)) return;   // already burning: don't waste one
    if (key === 'letalo') {
      if (!this.planes.call(t)) { sound.wall(); return; }
      p.flown = true;
      p.label = { text: ITEMS[key].label, time: this.game.time };
    } else if (key === 'teleport') {
      if (this.rest(p) > 0 || t.z > 0 || t.carried || t.bound || t.fly || !this.game.running()) { sound.wall(); return; }
      t.hop = true;
      t.aim = HOP_MIN;
      this.showAim(t);
    } else if (key === 'minomet') {
      t.aim = MORTAR_MIN;
      this.showAim(t);
    } else {
      this.use(t, key);
    }
  }

  use(t, key) {
    const p = t.player;
    if (POWER_UPS.includes(key)) {
      this.take(p, key);
      this.game.powerUp(t, key);
    } else if (key === 'raketa') this.rocket(t);
    else if (key === 'mina') this.mine(t);
    else if (key === 'laser') this.laser(t);
    else if (key === 'plamen') this.flamethrower(t);
    else if (ITEMS[key].castle) {
      if (!this.game.castle.traps.place(t, key)) {   // no room for it here
        sound.wall();
        return;
      }
    } else if (key === 'tesla') {
      if (!this.tesla(t)) {   // nothing in range: the charge isn't used
        sound.wall();
        return;
      }
    }
    if (!POWER_UPS.includes(key)) this.take(p, key);
    this.used[key] = (this.used[key] || 0) + 1;
    this.game.deeds.used(p, key);
    if (key === 'mina' && this.game.mode === 'castle') this.game.deeds.laid(p, key, false);
    p.label = { text: ITEMS[key].label, time: this.game.time };
  }

  muzzle(t) {
    const c = Math.cos(t.turret), s = Math.sin(t.turret);
    let x = t.x + c * 1.8, y = t.y + s * 1.8;
    if (t.z > 0) [x, y] = this.game.castle.below(x, y, t.z + 1);   // up on the castle walls
    else if (this.game.map.shot.at(x, y) < 0.5) { x = t.x; y = t.y; }
    return [x, y, c, s];
  }

  // where a tank counts as standing for what it fires at
  spot(t) { return t.z > 0 ? this.game.castle.below(t.x, t.y, t.z) : [t.x, t.y]; }

  // ---------------------------------------------------------------- rocket

  rocket(t) {
    const [x, y, c, s] = this.muzzle(t);
    const mesh = flat(3.2, 1.3, this.game.glow, { blending: THREE.AdditiveBlending });
    mesh.material.color.setRGB(1, 0.55, 0.2);
    mesh.rotation.z = t.turret;
    mesh.renderOrder = LAYER.beam;
    this.game.scene.add(mesh);
    const fast = ROCKET_SPEED + this.game.carry(t, t.turret);   // as shells get
    this.rockets.push({ x, y, vx: c * fast, vy: s * fast, life: ROCKET_LIFE, owner: t, mesh, over: t.z > 0 ? HIGH_CLEAR : 0 });
    sound.rocket();
    this.game.pad(t.player)?.rumble(0.4, 0.4, 120);
  }

  updateRockets(dt) {
    const g = this.game;
    for (const r of this.rockets) {
      const fast = Math.hypot(r.vx, r.vy), steps = Math.ceil(fast * dt / 0.4);
      r.life -= dt;
      for (let k = 0; k < steps && !r.dead; k++) {
        r.x += r.vx * dt / steps;
        r.y += r.vy * dt / steps;
        r.over -= fast * dt / steps;   // from the castle walls: over what is lower than them at first
        const hit = (r.over <= 0 && g.map.shot.at(r.x, r.y) < 0.4) || r.life <= 0 ||
          this.foes(r.owner).some(o => Math.hypot(o.x - r.x, o.y - r.y) < o.r + 0.5);
        if (hit) {
          r.dead = true;
          this.blast(r.x, r.y, r.owner, 'raketa');
        }
      }
      if (Math.random() < 0.7) g.burst(r.x - r.vx * 0.03, r.y - r.vy * 0.03, 1, [200, 200, 200], 2, 0.5, 1.6);
      r.mesh.position.set(r.x, r.y, Z.bullet + g.destruction.heightAt(r.x, r.y));
    }
    for (const r of this.rockets.filter(r => r.dead)) g.scene.remove(r.mesh);
    this.rockets = this.rockets.filter(r => !r.dead);
  }

  // ---------------------------------------------------------------- mine

  mine(t) {
    const c = Math.cos(t.angle), s = Math.sin(t.angle);
    let x = t.x - c * 2.6, y = t.y - s * 2.6;
    if (t.z > 0) {   // from the castle walls: thrown where the turret points, clear of the wall
      const [mx, my, tc, ts] = this.muzzle(t);
      let d = 8;
      while (d < 30 && this.game.map.tank.at(mx + tc * d, my + ts * d) < 1.5) d++;
      x = mx + tc * d;
      y = my + ts * d;
    } else if (this.game.map.tank.at(x, y) < 0.5) { x = t.x; y = t.y; }
    const mesh = flat(1.8, 1.8, this.mineTex, { depthTest: true });
    const z = Z.wreck + this.game.destruction.heightAt(x, y);
    mesh.position.set(x, y, z);
    mesh.renderOrder = LAYER.mine;
    const light = flat(1.2, 1.2, this.game.glow, { blending: THREE.AdditiveBlending, depthTest: true });
    light.material.color.setRGB(1, 0.15, 0.1);
    light.position.set(x, y, z + 0.01);
    light.renderOrder = LAYER.mine;
    this.game.scene.add(mesh, light);
    this.mines.push({ x, y, owner: t, age: 0, mesh, light });
    if (this.mines.length > (this.game.mode === 'castle' ? MINE_MAX_CASTLE : MINE_MAX)) this.removeMine(this.mines.shift());
    sound.tick();
  }

  removeMine(m) {
    this.game.scene.remove(m.mesh, m.light);
  }

  updateMines(dt) {
    for (const m of this.mines) {
      m.age += dt;
      const timed = this.game.mode !== 'castle';   // castle defence: they wait for as long as it takes
      // blinks faster as the fuse runs down
      const rate = !timed ? 1 : m.age > MINE_FUSE - 2 ? 10 : m.age > MINE_FUSE - 5 ? 5 : 2.5;
      m.light.visible = m.age > MINE_ARM && Math.floor(m.age * rate) % 2 === 0;
      if ((timed && m.age >= MINE_FUSE) || (m.age > MINE_ARM &&
          this.foes(m.owner).some(o => Math.hypot(o.x - m.x, o.y - m.y) < o.r + MINE_TOUCH))) {
        m.dead = true;
        this.blast(m.x, m.y, m.owner, 'mina');
      }
    }
    for (const m of this.mines.filter(m => m.dead)) this.removeMine(m);
    this.mines = this.mines.filter(m => !m.dead);
  }

  // ---------------------------------------------------------------- mortar

  showAim(t) {
    if (!t.aimMesh) {
      const r = t.hop ? HOP_RING : BLAST_R;
      t.aimMesh = flat(r * 2, r * 2, this.ring);
      t.aimMesh.material.color.setRGB(...t.player.color.map(v => v / 255));
      t.aimMesh.renderOrder = LAYER.mortar;
      this.game.scene.add(t.aimMesh);
    }
    let [x, y] = this.aimPoint(t);
    if (t.hop) {
      let ok;
      [x, y, ok] = this.landing(t);
      t.aimMesh.material.color.setRGB(...(ok ? [0.75, 0.5, 1] : [1, 0.15, 0.1]));
    }
    t.aimMesh.position.set(x, y, Z.fx);
  }

  aimPoint(t) {
    const [x, y] = this.spot(t);
    return [x + Math.cos(t.turret) * t.aim, y + Math.sin(t.turret) * t.aim];
  }

  // where the teleporter would put tank t, and whether there is room: ground a tank can drive to, on screen where the screen is a wall,
  // never into the mechanic's church
  landing(t) {
    const g = this.game, field = g.mode === 'castle' ? g.castle.fieldFor(t) : g.map.tank;
    let [x, y] = this.aimPoint(t);
    if (field.at(x, y) > 0) [x, y] = field.collideCircle(x, y, HOP_ROOM);   // a little too near a wall: beside it
    let b = g.viewBounds();
    if (g.mode === 'coop') {
      const [hw, hh] = g.halfView(g.cam.view), m = 4;
      b = [g.cam.x - hw + m, g.cam.y - hh + m, g.cam.x + hw - m, g.cam.y + hh - m];
    }
    const ok = field.at(x, y) >= HOP_ROOM - 0.1 && g.map.water.at(x, y) > HOP_ROOM && g.reachable(x, y) && !(g.garage.ok && g.garage.inside({ x, y })) &&
      (!b || (x > b[0] && y > b[1] && x < b[2] && y < b[3])) && !g.targets().some(o => o !== t && !(o.z > 2) && Math.hypot(o.x - x, o.y - y) < o.r + HOP_ROOM);
    return [x, y, ok];
  }

  jump(t, x, y) {
    const g = this.game, flash = () => { g.burst(t.x, t.y, 26, [190, 130, 255], 12, 0.5, 2.2); g.burst(t.x, t.y, 8, [255, 255, 255], 4, 0.3, 3.5); };
    flash();
    Object.assign(t, { x, y, go: 0, safe: [x, y], mark: null });
    flash();
    t.player.hopAt = g.time + HOP_REST;
    t.player.label = { text: ITEMS.teleport.label, time: g.time };
    sound.teleport();
    g.pad(t.player)?.rumble(0.4, 0.6, 150);
  }

  // button let go (or the tank held, e.g. a race ended): fire unless cancelled
  release(t, cancel) {
    if (t.aimMesh) this.game.scene.remove(t.aimMesh);
    t.aimMesh = null;
    const aim = t.aim, hop = t.hop && this.landing(t);
    t.aim = null;
    t.hop = false;
    if (hop) {
      if (cancel || !t.alive) return;
      if (hop[2]) this.jump(t, hop[0], hop[1]);
      else sound.wall();
      return;
    }
    if (cancel || !this.take(t.player, 'minomet')) return;
    const [x0, y0] = this.spot(t), [tx, ty] = [x0 + Math.cos(t.turret) * aim, y0 + Math.sin(t.turret) * aim];
    const mesh = flat(1.6, 1.6, this.game.glow, { blending: THREE.AdditiveBlending });
    mesh.material.color.setRGB(1, 0.75, 0.3);
    mesh.renderOrder = LAYER.mortar;
    this.game.scene.add(mesh);
    this.shells.push({ x0, y0, tx, ty, t: 0, owner: t, mesh });
    this.used.minomet = (this.used.minomet || 0) + 1;
    this.game.deeds.used(t.player, 'minomet');
    t.player.label = { text: ITEMS.minomet.label, time: this.game.time };
    sound.mortar();
  }

  updateShells(dt) {
    for (const s of this.shells) {
      s.t += dt / MORTAR_FLIGHT;
      const k = Math.min(1, s.t), lift = Math.sin(Math.PI * k);
      // flies above the rooftops: drawn high and big in the middle of its arc
      s.mesh.position.set(s.x0 + (s.tx - s.x0) * k, s.y0 + (s.ty - s.y0) * k, Z.fx + 40 * lift);
      s.mesh.scale.setScalar(1 + 1.5 * lift);
      if (s.t >= 1) {
        s.dead = true;
        this.blast(s.tx, s.ty, s.owner, 'minomet');
      }
    }
    for (const s of this.shells.filter(s => s.dead)) this.game.scene.remove(s.mesh);
    this.shells = this.shells.filter(s => !s.dead);
  }

  // ---------------------------------------------------------------- tesla and laser

  // returns false when nothing is in range
  tesla(t) {
    const foes = this.foes(t);
    const [tx, ty] = this.spot(t);
    let from = { x: tx, y: ty }, best = null, bestD = TESLA_RANGE;
    for (const o of foes) {
      const d = Math.hypot(o.x - tx, o.y - ty);
      if (d < bestD) { bestD = d; best = o; }
    }
    if (!best) return false;
    const hit = new Set();
    while (best) {
      hit.add(best);
      this.bolt(from.x, from.y, best.x, best.y);
      this.game.damage(best, TESLA_DAMAGE, t, 'tesla');
      from = best;
      best = null;
      let near = TESLA_CHAIN;
      for (const o of foes) {
        if (hit.has(o)) continue;
        const d = Math.hypot(o.x - from.x, o.y - from.y);
        if (d < near) { near = d; best = o; }
      }
    }
    sound.zap();
    return true;
  }

  // a jagged line of sparks
  bolt(x0, y0, x1, y1) {
    const len = Math.hypot(x1 - x0, y1 - y0), n = Math.max(2, Math.ceil(len / 0.9));
    const nx = -(y1 - y0) / (len || 1), ny = (x1 - x0) / (len || 1);
    for (let i = 0; i <= n; i++) {
      const k = i / n, j = (i && i < n) ? (Math.random() - 0.5) * 1.6 : 0;
      this.game.burst(x0 + (x1 - x0) * k + nx * j, y0 + (y1 - y0) * k + ny * j, 1, [150, 215, 255], 1.5, 0.3, 1.3);
    }
  }

  laser(t) {
    const g = this.game, [x0, y0, c, s] = this.muzzle(t);
    let len = t.z > 0 ? HIGH_CLEAR : 0;   // from the castle walls: over what is lower than them at first
    while (len < LASER_RANGE && g.map.shot.at(x0 + c * len, y0 + s * len) > 0.2) len += 0.5;
    for (const o of this.foes(t)) {
      const dx = o.x - x0, dy = o.y - y0, along = dx * c + dy * s;
      if (along > -o.r && along < len + o.r && Math.abs(dx * s - dy * c) < o.r + LASER_WIDTH / 2) {
        g.damage(o, LASER_DAMAGE, t, 'laser');
      }
    }
    const ex = x0 + c * len, ey = y0 + s * len;
    if (len < LASER_RANGE) {
      g.destruction.hit(ex, ey, t);
      g.burst(ex, ey, 10, [255, 120, 120], 8, 0.3, 1.2);
    }
    const [r, gr, b] = t.player.color.map(v => Math.min(1, v / 255 + 0.35));
    for (const [w, col] of [[1.4, [r, gr, b]], [0.45, [1, 1, 1]]]) {
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(len, w), new THREE.MeshBasicMaterial({
        color: new THREE.Color(...col), transparent: true, depthWrite: false, depthTest: !over, blending: THREE.AdditiveBlending }));
      mesh.position.set(x0 + c * len / 2, y0 + s * len / 2, Z.bullet);
      mesh.rotation.z = t.turret;
      mesh.renderOrder = LAYER.beam;
      g.scene.add(mesh);
      this.beams.push({ mesh, life: LASER_FADE });
    }
    sound.laser();
    g.pad(t.player)?.rumble(0.5, 0.6, 150);
  }

  // ---------------------------------------------------------------- flamethrower

  flamethrower(t) {
    this.streams.push({ owner: t, left: FLAME_TIME, roar: 0, wall: 0.3, puff: 0, hits: new Map() });
  }

  updateStreams(dt) {
    const g = this.game, shot = g.map.shot;
    for (const f of this.streams) {
      const t = f.owner;
      f.left -= dt;
      const held = g.mode === 'race' && g.race.state !== 'racing';
      if (f.left <= 0 || !t.alive || t.sinking || held) {
        f.dead = true;
        continue;
      }
      const [x, y, c, s] = this.muzzle(t);
      f.roar -= dt;
      if (f.roar <= 0) {
        f.roar = 0.18;
        sound.flame();
        g.pad(t.player)?.rumble(0.25, 0.35, 200);
      }
      for (f.puff += dt * 110; f.puff >= 1; f.puff--) {
        const a = t.turret + (Math.random() + Math.random() - 1) * FLAME_SPREAD, v = FLAME_SPEED * (0.75 + Math.random() * 0.4);
        this.flames.add(x + c * 0.4, y + s * 0.4, Math.cos(a) * v, Math.sin(a) * v, 0.7 + Math.random() * 0.35, 2.4 + Math.random() * 1.8);
      }
      // how far it is open along a direction
      const open = (dx, dy, far) => {
        let d = 0;
        while (d < far && shot.at(x + dx * d, y + dy * d) > 0.2) d += 0.4;
        return d;
      };
      for (const o of this.foes(t)) {
        const dx = o.x - x, dy = o.y - y, d = Math.hypot(dx, dy) || 1e-3;
        if (d > FLAME_RANGE + o.r) continue;
        const off = Math.abs(Math.atan2(dy * c - dx * s, dx * c + dy * s));
        if (d > o.r + 1 && off > FLAME_SPREAD + Math.asin(Math.min(1, o.r / d))) continue;
        if (open(dx / d, dy / d, d - o.r) < d - o.r) continue;   // behind a wall
        const h = f.hits.get(o) || { next: f.left, n: 0 };
        f.hits.set(o, h);
        if (Math.random() < dt * 25) this.flames.add(o.x, o.y, (Math.random() - 0.5) * 4, (Math.random() - 0.5) * 4, 0.6, 2.2);
        if (f.left > h.next || (o.player && h.n >= FLAME_TANK_MAX)) continue;
        h.next = f.left - (o.player ? FLAME_TANK_TICK : FLAME_TICK);
        h.n++;
        g.damage(o, FLAME_DAMAGE, t, 'plamen');
      }
      const reach = open(c, s, FLAME_RANGE), ex = x + c * reach, ey = y + s * reach;
      f.wall -= dt;
      if (f.wall <= 0) {
        f.wall = FLAME_WALL_TICK;
        if (reach < FLAME_RANGE) g.destruction.hit(ex, ey, t);
        const k = reach * (0.5 + Math.random() * 0.4);   // scorched paving
        g.scorches.add(x + c * k, y + s * k, Math.random() * 6.3, 4, 4);
      }
    }
    this.streams = this.streams.filter(f => !f.dead);
    this.flames.update(dt, shot);
  }

  updateBeams(dt) {
    for (const b of this.beams) {
      b.life -= dt;
      b.mesh.material.opacity = Math.max(0, b.life / LASER_FADE);
      if (b.life <= 0) {
        this.game.scene.remove(b.mesh);
        b.mesh.geometry.dispose();
        b.mesh.material.dispose();
      }
    }
    this.beams = this.beams.filter(b => b.life > 0);
  }

  // ---------------------------------------------------------------- shared

  foes(owner) {
    // never the one who fired, nor their next tank (a mine outlives a respawn)
    return this.game.targets().filter(o => o !== owner && o.player !== owner.player && this.game.foe(owner, o));
  }

  // how: which weapon it is (Game.damage)
  blast(x, y, owner, how) {
    const g = this.game;
    sound.boom();
    g.burst(x, y, 36, [255, 160, 60], 20, 0.6, 3.2);
    g.burst(x, y, 16, [255, 240, 200], 8, 0.3, 4.5);
    g.scorches.add(x, y, Math.random() * 6.3, 8, 8);
    g.cam.shake = Math.max(g.cam.shake || 0, 0.25);
    for (const o of this.foes(owner)) {
      if (Math.hypot(o.x - x, o.y - y) < BLAST_R + o.r) g.damage(o, BLAST_DAMAGE, owner, how);
    }
    for (let i = 0; i < BLAST_HITS; i++) g.destruction.hit(x, y, owner);
  }

  update(dt) {
    this.updateRockets(dt);
    this.updateMines(dt);
    this.updateShells(dt);
    this.updateBeams(dt);
    this.updateStreams(dt);
    this.planes.update(dt);
  }

  // a race back on the grid, or a mode switch: nothing left flying or lying around
  clear() {
    this.planes.clear();
    for (const p of this.game.players) { p.flown = false; p.hopAt = 0; }
    for (const r of this.rockets) this.game.scene.remove(r.mesh);
    for (const s of this.shells) this.game.scene.remove(s.mesh);
    for (const b of this.beams) this.game.scene.remove(b.mesh);
    for (const m of this.mines) this.removeMine(m);
    this.rockets = [];
    this.shells = [];
    this.beams = [];
    this.mines = [];
    this.streams = [];
    this.flames.clear();
  }
}
