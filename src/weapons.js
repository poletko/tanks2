// Special weapons bought in the math break's shop (bank.js), fired with the special button (X / LT, F, /).
// LB (R, right Shift) picks the next item a player owns. Power-ups bought in the shop are used the same way.
// Every weapon hurts game.targets() that game.foe() allows (never the one who fired), through game.damage().
import * as THREE from '../vendor/three.module.js';
import { sound } from './audio.js';
import { Z } from './world.js';
import { ITEMS } from './bank.js';

const ROCKET_SPEED = 70;      // m/s (shells fly 48)
const ROCKET_LIFE = 2.5;
const BLAST_R = 6;            // rocket, mine and mortar blasts: radius in metres
const BLAST_DAMAGE = 2;
const BLAST_HITS = 3;         // hits a blast does to a building (destruction.js)
const MINE_ARM = 1.0;         // seconds before a dropped mine goes off when touched
const MINE_TOUCH = 2.4;       // metres from a target's edge
const MINE_FUSE = 10;         // seconds until a mine nobody touched goes off by itself
const MINE_MAX = 16;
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

function flat(w, h, map, opts = {}) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h),
                           new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, ...opts }));
  return m;
}

export class Weapons {
  constructor(game) {
    this.game = game;
    this.rockets = [];
    this.mines = [];
    this.shells = [];      // mortar rounds in the air
    this.beams = [];       // laser beams fading out
    this.ring = ringTexture();
    this.mineTex = mineTexture();
    this.used = {};        // uses per item, for the browser test
  }

  // the item a player has selected, or the first one they own
  selected(p) {
    const bank = this.game.bank, owned = bank.owned(p.name);
    if (!owned.includes(p.item)) p.item = owned[0] || null;
    return p.item;
  }

  cycle(p) {
    const owned = this.game.bank.owned(p.name);
    if (!owned.length) return;
    p.item = owned[(owned.indexOf(this.selected(p)) + 1) % owned.length];
    sound.tick();
  }

  // per tank per frame: cycle, use, and the mortar's hold-to-aim
  control(t, pad, held) {
    const p = t.player;
    if (pad.pressed.has('cycle')) this.cycle(p);
    const key = this.selected(p);
    if (t.aim != null) {   // aiming the mortar: the target walks out while the button is held
      t.aim = Math.min(MORTAR_MAX, t.aim + MORTAR_AIM_SPEED * this.game.dt);
      this.showAim(t);
      if (!pad.held.has('special') || held) this.release(t, held);
      return;
    }
    if (held || !key || !pad.pressed.has('special')) return;
    if (key === 'minomet') {
      t.aim = MORTAR_MIN;
      this.showAim(t);
    } else {
      this.use(t, key);
    }
  }

  use(t, key) {
    const p = t.player;
    if (POWER_UPS.includes(key)) {
      this.game.bank.take(p.name, key);
      this.game.powerUp(t, key);
    } else if (key === 'raketa') this.rocket(t);
    else if (key === 'mina') this.mine(t);
    else if (key === 'laser') this.laser(t);
    else if (key === 'tesla') {
      if (!this.tesla(t)) {   // nothing in range: the charge isn't used
        sound.wall();
        return;
      }
    }
    if (!POWER_UPS.includes(key)) this.game.bank.take(p.name, key);
    this.used[key] = (this.used[key] || 0) + 1;
    p.label = { text: ITEMS[key].label, time: this.game.time };
  }

  muzzle(t) {
    const c = Math.cos(t.turret), s = Math.sin(t.turret);
    let x = t.x + c * 1.8, y = t.y + s * 1.8;
    if (this.game.map.shot.at(x, y) < 0.5) { x = t.x; y = t.y; }
    return [x, y, c, s];
  }

  // ---------------------------------------------------------------- rocket

  rocket(t) {
    const [x, y, c, s] = this.muzzle(t);
    const mesh = flat(3.2, 1.3, this.game.glow, { blending: THREE.AdditiveBlending });
    mesh.material.color.setRGB(1, 0.55, 0.2);
    mesh.rotation.z = t.turret;
    mesh.renderOrder = LAYER.beam;
    this.game.scene.add(mesh);
    this.rockets.push({ x, y, vx: c * ROCKET_SPEED, vy: s * ROCKET_SPEED, life: ROCKET_LIFE, owner: t, mesh });
    sound.rocket();
    this.game.pad(t.player)?.rumble(0.4, 0.4, 120);
  }

  updateRockets(dt) {
    const g = this.game, steps = Math.ceil(ROCKET_SPEED * dt / 0.4);
    for (const r of this.rockets) {
      r.life -= dt;
      for (let k = 0; k < steps && !r.dead; k++) {
        r.x += r.vx * dt / steps;
        r.y += r.vy * dt / steps;
        const hit = g.map.shot.at(r.x, r.y) < 0.4 || r.life <= 0 ||
          this.foes(r.owner).some(o => Math.hypot(o.x - r.x, o.y - r.y) < o.r + 0.5);
        if (hit) {
          r.dead = true;
          this.blast(r.x, r.y, r.owner);
        }
      }
      if (Math.random() < 0.7) g.burst(r.x - r.vx * 0.03, r.y - r.vy * 0.03, 1, [200, 200, 200], 2, 0.5, 1.6);
      r.mesh.position.set(r.x, r.y, Z.bullet);
    }
    for (const r of this.rockets.filter(r => r.dead)) g.scene.remove(r.mesh);
    this.rockets = this.rockets.filter(r => !r.dead);
  }

  // ---------------------------------------------------------------- mine

  mine(t) {
    const c = Math.cos(t.angle), s = Math.sin(t.angle);
    let x = t.x - c * 2.6, y = t.y - s * 2.6;
    if (this.game.map.tank.at(x, y) < 0.5) { x = t.x; y = t.y; }
    const mesh = flat(1.8, 1.8, this.mineTex);
    mesh.position.set(x, y, Z.wreck);
    mesh.renderOrder = LAYER.mine;
    const light = flat(1.2, 1.2, this.game.glow, { blending: THREE.AdditiveBlending });
    light.material.color.setRGB(1, 0.15, 0.1);
    light.position.set(x, y, Z.wreck + 0.01);
    light.renderOrder = LAYER.mine;
    this.game.scene.add(mesh, light);
    this.mines.push({ x, y, owner: t, age: 0, mesh, light });
    if (this.mines.length > MINE_MAX) this.removeMine(this.mines.shift());
    sound.tick();
  }

  removeMine(m) {
    this.game.scene.remove(m.mesh, m.light);
  }

  updateMines(dt) {
    for (const m of this.mines) {
      m.age += dt;
      // blinks faster as the fuse runs down
      const rate = m.age > MINE_FUSE - 2 ? 10 : m.age > MINE_FUSE - 5 ? 5 : 2.5;
      m.light.visible = m.age > MINE_ARM && Math.floor(m.age * rate) % 2 === 0;
      if (m.age >= MINE_FUSE || (m.age > MINE_ARM &&
          this.foes(m.owner).some(o => Math.hypot(o.x - m.x, o.y - m.y) < o.r + MINE_TOUCH))) {
        m.dead = true;
        this.blast(m.x, m.y, m.owner);
      }
    }
    for (const m of this.mines.filter(m => m.dead)) this.removeMine(m);
    this.mines = this.mines.filter(m => !m.dead);
  }

  // ---------------------------------------------------------------- mortar

  showAim(t) {
    if (!t.aimMesh) {
      t.aimMesh = flat(BLAST_R * 2, BLAST_R * 2, this.ring);
      t.aimMesh.material.color.setRGB(...t.player.color.map(v => v / 255));
      t.aimMesh.renderOrder = LAYER.mortar;
      this.game.scene.add(t.aimMesh);
    }
    const [x, y] = this.aimPoint(t);
    t.aimMesh.position.set(x, y, Z.fx);
  }

  aimPoint(t) {
    return [t.x + Math.cos(t.turret) * t.aim, t.y + Math.sin(t.turret) * t.aim];
  }

  // button let go (or the tank held, e.g. a race ended): fire unless cancelled
  release(t, cancel) {
    if (t.aimMesh) this.game.scene.remove(t.aimMesh);
    t.aimMesh = null;
    const aim = t.aim;
    t.aim = null;
    if (cancel || !this.game.bank.take(t.player.name, 'minomet')) return;
    const [tx, ty] = [t.x + Math.cos(t.turret) * aim, t.y + Math.sin(t.turret) * aim];
    const mesh = flat(1.6, 1.6, this.game.glow, { blending: THREE.AdditiveBlending });
    mesh.material.color.setRGB(1, 0.75, 0.3);
    mesh.renderOrder = LAYER.mortar;
    this.game.scene.add(mesh);
    this.shells.push({ x0: t.x, y0: t.y, tx, ty, t: 0, owner: t, mesh });
    this.used.minomet = (this.used.minomet || 0) + 1;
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
        this.blast(s.tx, s.ty, s.owner);
      }
    }
    for (const s of this.shells.filter(s => s.dead)) this.game.scene.remove(s.mesh);
    this.shells = this.shells.filter(s => !s.dead);
  }

  // ---------------------------------------------------------------- tesla and laser

  // returns false when nothing is in range
  tesla(t) {
    const foes = this.foes(t);
    let from = t, best = null, bestD = TESLA_RANGE;
    for (const o of foes) {
      const d = Math.hypot(o.x - t.x, o.y - t.y);
      if (d < bestD) { bestD = d; best = o; }
    }
    if (!best) return false;
    const hit = new Set();
    while (best) {
      hit.add(best);
      this.bolt(from.x, from.y, best.x, best.y);
      this.game.damage(best, TESLA_DAMAGE, t);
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
    let len = 0;
    while (len < LASER_RANGE && g.map.shot.at(x0 + c * len, y0 + s * len) > 0.2) len += 0.5;
    for (const o of this.foes(t)) {
      const dx = o.x - x0, dy = o.y - y0, along = dx * c + dy * s;
      if (along > -o.r && along < len + o.r && Math.abs(dx * s - dy * c) < o.r + LASER_WIDTH / 2) {
        g.damage(o, LASER_DAMAGE, t);
      }
    }
    const ex = x0 + c * len, ey = y0 + s * len;
    if (len < LASER_RANGE) {
      g.destruction.hit(ex, ey);
      g.burst(ex, ey, 10, [255, 120, 120], 8, 0.3, 1.2);
    }
    const [r, gr, b] = t.player.color.map(v => Math.min(1, v / 255 + 0.35));
    for (const [w, col] of [[1.4, [r, gr, b]], [0.45, [1, 1, 1]]]) {
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(len, w), new THREE.MeshBasicMaterial({
        color: new THREE.Color(...col), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
      mesh.position.set(x0 + c * len / 2, y0 + s * len / 2, Z.bullet);
      mesh.rotation.z = t.turret;
      mesh.renderOrder = LAYER.beam;
      g.scene.add(mesh);
      this.beams.push({ mesh, life: LASER_FADE });
    }
    sound.laser();
    g.pad(t.player)?.rumble(0.5, 0.6, 150);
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

  blast(x, y, owner) {
    const g = this.game;
    sound.boom();
    g.burst(x, y, 36, [255, 160, 60], 20, 0.6, 3.2);
    g.burst(x, y, 16, [255, 240, 200], 8, 0.3, 4.5);
    g.scorches.add(x, y, Math.random() * 6.3, 8, 8);
    g.cam.shake = Math.max(g.cam.shake || 0, 0.25);
    for (const o of this.foes(owner)) {
      if (Math.hypot(o.x - x, o.y - y) < BLAST_R + o.r) g.damage(o, BLAST_DAMAGE, owner);
    }
    for (let i = 0; i < BLAST_HITS; i++) g.destruction.hit(x, y);
  }

  update(dt) {
    this.updateRockets(dt);
    this.updateMines(dt);
    this.updateShells(dt);
    this.updateBeams(dt);
  }

  // a race back on the grid, or a mode switch: nothing left flying or lying around
  clear() {
    for (const r of this.rockets) this.game.scene.remove(r.mesh);
    for (const s of this.shells) this.game.scene.remove(s.mesh);
    for (const b of this.beams) this.game.scene.remove(b.mesh);
    for (const m of this.mines) this.removeMine(m);
    this.rockets = [];
    this.shells = [];
    this.beams = [];
    this.mines = [];
  }
}
