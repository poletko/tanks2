// Castle defence's traps, bought in a player's own shop (bank.js ITEMS with `castle: true`) and laid with the special
// button like a mine: behind the tank on the ground, or thrown where the turret points from the walls. They stay from
// wave to wave until used up, and are cleared when a castle defence starts again (`Castle.reset`).
//   top    an automatic gun on a tripod: fires at the nearest monster it can see until its ammunition runs out.
//          Set down on the wall-walk it fires from there, aimed like a tank's (`Castle.below`).
//   ledmina an ice mine: a monster touching it freezes everything around it for a while (`z.stop`).
//   past   a bear trap: snaps shut on the first monster to step on it, bites and holds it.
//   jama   a pit: monsters up to a zombie's size fall in and are gone; bigger ones and bosses stumble and get stuck.
//          Fills up after PIT_FILL.
//   zica   barbed wire across the way: monsters crossing it are slowed and torn, until it is worn through.
// A monster held by a trap or frozen has `z.stop` (seconds) set: Coop.updateZombies skips it while it lasts.
import * as THREE from '../vendor/three.module.js';
import { sound } from './audio.js';
import { POINTS } from './coop.js';
import { Rig, part, pivot, BOX, DRUM, CONE, BALL } from './rig.js';
import { Z } from './world.js';

export const TRAP_KEYS = ['top', 'ledmina', 'past', 'jama', 'zica'];
const TURRET_RANGE = 34, TURRET_EVERY = 0.55, TURRET_AMMO = 70, TURRET_DAMAGE = 1, TURRET_TURN = 6;   // rad/s
const TRACER_FADE = 0.1;
const ICE_TOUCH = 2.2, ICE_R = 10, ICE_TIME = 5, ICE_BOSS = 2.5, ICE_ARM = 0.8;
const TRAP_R = 1.1, TRAP_HOLD = 5, TRAP_BOSS = 2.5, TRAP_DAMAGE = 2, TRAP_GONE = 3;   // seconds it lies shut before it goes
const PIT_R = 2.8, PIT_FILL = 8, PIT_SMALL = 1.25, PIT_STUCK = 3, PIT_DAMAGE = 3, FALL_TIME = 0.7;
const WIRE_LEN = 12, WIRE_REACH = 1.0, WIRE_TICK = 0.8, WIRE_DAMAGE = 1, WIRE_WEAR = 30;
const MAX = 40;       // traps lying about at most (the oldest goes)
const LAYER = 4;

const rand = (a, b) => a + Math.random() * (b - a);

// a dark round hole with a rim of dug-up earth
function pitTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  for (let i = 0; i < 26; i++) {   // clods round the edge
    const a = i / 26 * Math.PI * 2 + Math.random() * 0.2, r = 50 + Math.random() * 8;
    g.fillStyle = ['#6b5236', '#7d6040', '#5a4430'][i % 3];
    g.beginPath();
    g.arc(64 + Math.cos(a) * r, 64 + Math.sin(a) * r, 6 + Math.random() * 5, 0, Math.PI * 2);
    g.fill();
  }
  const grad = g.createRadialGradient(64, 64, 4, 64, 64, 50);
  grad.addColorStop(0, '#050403');
  grad.addColorStop(0.7, '#1a130c');
  grad.addColorStop(1, '#4a3826');
  g.fillStyle = grad;
  g.beginPath();
  g.arc(64, 64, 48, 0, Math.PI * 2);
  g.fill();
  for (let i = 0; i < 10; i++) {   // stakes at the bottom
    const a = Math.random() * Math.PI * 2, r = Math.random() * 30;
    g.fillStyle = '#9b8058';
    g.beginPath();
    g.arc(64 + Math.cos(a) * r, 64 + Math.sin(a) * r, 2.2, 0, Math.PI * 2);
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// earth shovelled back in, covering the hole as it fills
function fillTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 2, 32, 32, 31);
  grad.addColorStop(0, '#6e5538');
  grad.addColorStop(0.8, '#5c472f');
  grad.addColorStop(1, 'rgba(92, 71, 47, 0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// the ice mine: a mine painted pale blue with a snowflake
function iceTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  for (let i = 0; i < 8; i++) {
    const a = i * Math.PI / 4;
    g.fillStyle = '#5d7d96';
    g.beginPath();
    g.arc(32 + Math.cos(a) * 24, 32 + Math.sin(a) * 24, 5, 0, Math.PI * 2);
    g.fill();
  }
  g.fillStyle = '#b9e2f7';
  g.beginPath();
  g.arc(32, 32, 22, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = '#2d5d80';
  g.lineWidth = 3;
  g.stroke();
  g.lineWidth = 2.5;
  for (let i = 0; i < 3; i++) {
    const a = i * Math.PI / 3;
    g.beginPath();
    g.moveTo(32 - Math.cos(a) * 14, 32 - Math.sin(a) * 14);
    g.lineTo(32 + Math.cos(a) * 14, 32 + Math.sin(a) * 14);
    g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class Traps {
  constructor(game, castle) {
    this.game = game;
    this.castle = castle;
    this.list = [];
    this.tracers = [];
    this.falling = [];     // monsters dropping into a pit: their meshes, shrinking away
    this.iced = new Map(); // frozen monster -> its glow
    this.pitTex = pitTexture();
    this.fillTex = fillTexture();
    this.iceTex = iceTexture();
    this.stats = { shots: 0, frozen: 0, snapped: 0, fell: 0, stuck: 0, torn: 0 };   // for the browser test
  }

  flat(size, map, z, opts = {}) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(size, size),
      new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, ...opts }));
    m.renderOrder = LAYER;
    m.position.z = z;
    this.game.scene.add(m);
    return m;
  }

  // ---------------------------------------------------------------- laying them

  // where tank t lays a trap: behind it on the ground, or thrown where its turret points from the walls. A gun set
  // down up on the walls stays there. null: no room
  spot(t, key) {
    const g = this.game, c = Math.cos(t.angle), s = Math.sin(t.angle), back = key === 'jama' ? 4.5 : key === 'zica' ? 3.5 : 3;
    if (t.z > 0) {
      if (key === 'top') {
        for (const d of [back, -back, 0]) {
          const x = t.x - c * d, y = t.y - s * d;
          if (this.castle.deck.at(x, y) > 0.8) return [x, y, t.z];
        }
        return null;
      }
      const [mx, my, tc, ts] = g.weapons.muzzle(t);
      let d = 8;
      while (d < 30 && g.map.tank.at(mx + tc * d, my + ts * d) < 1.5) d++;
      return [mx + tc * d, my + ts * d, 0];
    }
    const x = t.x - c * back, y = t.y - s * back;
    if (g.map.tank.at(x, y) > 0.8) return [x, y, 0];
    return g.map.tank.at(t.x, t.y) > 0 ? [t.x, t.y, 0] : null;
  }

  // lay one; false if there is no room (then it isn't used up)
  place(t, key) {
    const at = this.spot(t, key);
    if (!at) return false;
    const [x, y, z] = at, a = key === 'zica' ? t.angle + Math.PI / 2 : t.angle;
    const trap = { key, x, y, z, angle: a, owner: t, age: 0 };
    if (key === 'top') this.makeTurret(trap);
    else if (key === 'ledmina') this.makeIce(trap);
    else if (key === 'past') this.makeBearTrap(trap);
    else if (key === 'jama') this.makePit(trap);
    else this.makeWire(trap);
    this.list.push(trap);
    if (this.list.length > MAX) this.remove(this.list.shift());
    (key === 'jama' ? sound.thud : sound.tick)();
    if (key === 'jama') this.game.burst(x, y, 14, [110, 84, 56], 8, 0.6, 2);
    return true;
  }

  makeTurret(trap) {
    const rig = trap.rig = new Rig(this.game.scene), olive = rig.look('#5f6b3a', { grain: 0.2 });
    const dark = rig.look('#33372c', { gloss: 0.3 }), steel = rig.look('#8c939b', { gloss: 0.5 });
    const sand = rig.look('#b9a172', { grain: 0.5 }), sand2 = rig.look('#a68f62', { grain: 0.5 });
    for (let i = 0; i < 8; i++) {   // a ring of sandbags
      const a = i / 8 * Math.PI * 2;
      part(rig.root, BALL, i % 2 ? sand : sand2, [Math.cos(a) * 1.25, Math.sin(a) * 1.25, 0.25], [0.55, 0.38, 0.28]).rotation.z = a + Math.PI / 2;
    }
    for (let i = 0; i < 3; i++) {   // the tripod
      const a = i / 3 * Math.PI * 2, leg = part(rig.root, BOX, dark, [Math.cos(a) * 0.45, Math.sin(a) * 0.45, 0.45], [0.12, 0.12, 1.0]);
      leg.rotation.set(Math.sin(a) * 0.5, -Math.cos(a) * 0.5, 0);
    }
    part(rig.root, DRUM, dark, [0, 0, 0.95], [0.32, 0.32, 0.2]);
    const head = trap.head = pivot(rig.root, 0, 0, 1.15);
    part(head, BOX, olive, [0, 0, 0.12], [1.1, 0.75, 0.5]);
    part(head, BOX, olive, [-0.25, 0.48, 0.12], [0.5, 0.3, 0.35]);   // the ammunition box
    part(head, BOX, dark, [-0.35, 0, 0.45], [0.35, 0.5, 0.18]);
    for (const side of [-0.14, 0.14]) {
      part(head, DRUM, steel, [1.05, side, 0.16], [0.09, 0.09, 1.5]).rotation.y = Math.PI / 2;
      part(head, DRUM, dark, [1.75, side, 0.16], [0.13, 0.13, 0.15]).rotation.y = Math.PI / 2;
    }
    rig.bake('turret');
    rig.root.position.set(trap.x, trap.y, trap.z);
    head.rotation.z = trap.angle;
    trap.aim = trap.angle;
    trap.cool = 0.5;
    trap.ammo = TURRET_AMMO;
    trap.recoil = 0;
  }

  makeIce(trap) {
    trap.mesh = this.flat(1.9, this.iceTex, Z.wreck);
    trap.mesh.position.set(trap.x, trap.y, Z.wreck);
    trap.light = this.flat(1.4, this.game.glow, Z.wreck + 0.01, { blending: THREE.AdditiveBlending });
    trap.light.material.color.setRGB(0.3, 0.75, 1);
    trap.light.position.set(trap.x, trap.y, Z.wreck + 0.01);
  }

  makeBearTrap(trap) {
    const rig = trap.rig = new Rig(this.game.scene), iron = rig.look('#6d6a66', { gloss: 0.5 }), rust = rig.look('#7a5136', { grain: 0.4 });
    const teeth = rig.look('#c9c6bf', { gloss: 0.6 }), plate = rig.look('#4a4744', { gloss: 0.3 });
    part(rig.root, DRUM, plate, [0, 0, 0.06], [0.42, 0.42, 0.1]);
    part(rig.root, BOX, rust, [0, 0, 0.05], [2.4, 0.14, 0.08]);   // the hinge bar and its springs
    for (const side of [-1, 1]) part(rig.root, DRUM, iron, [side * 1.25, 0, 0.1], [0.2, 0.2, 0.18]);
    trap.jaws = [1, -1].map(side => {
      const jaw = pivot(rig.root, 0, 0, 0.08);
      for (let k = 0; k <= 8; k++) {
        const a = k / 8 * Math.PI, x = Math.cos(a) * 1.0, y = side * Math.sin(a) * 1.0;
        part(jaw, BOX, iron, [x, y, 0], [0.42, 0.12, 0.1]).rotation.z = side * a + Math.PI / 2;
        if (k > 0 && k < 8) part(jaw, CONE, teeth, [x * 0.92, y * 0.92, 0.04], [0.09, 0.09, 0.32]);
      }
      return jaw;
    });
    rig.bake('beartrap');
    rig.root.position.set(trap.x, trap.y, 0);
    rig.root.rotation.z = trap.angle;
    trap.shut = 0;        // 0 open .. 1 shut
    trap.prey = null;
  }

  makePit(trap) {
    trap.mesh = this.flat(PIT_R * 2.5, this.pitTex, Z.scorch + 0.03);
    trap.mesh.position.set(trap.x, trap.y, Z.scorch + 0.03);
    trap.mesh.rotation.z = rand(0, 6.3);
    trap.fill = this.flat(PIT_R * 2.1, this.fillTex, Z.scorch + 0.04);
    trap.fill.position.set(trap.x, trap.y, Z.scorch + 0.04);
    trap.fill.scale.setScalar(0.01);
    trap.eaten = 0;
  }

  makeWire(trap) {
    const rig = trap.rig = new Rig(this.game.scene), wood = rig.look('#6b5134', { grain: 0.5 }), wire = rig.look('#9aa0a6', { gloss: 0.6 });
    const n = 6, step = WIRE_LEN / n;
    for (let i = 0; i <= n; i++) {
      const u = -WIRE_LEN / 2 + i * step;
      part(rig.root, BOX, wood, [u, 0, 0.55], [0.16, 0.16, 1.1]);
      if (i === n) break;
      for (const h of [0.35, 0.85]) part(rig.root, BOX, wire, [u + step / 2, 0, h], [step, 0.04, 0.04]);
      for (const k of [-1, 1]) {   // crossed strands between posts
        const x = part(rig.root, BOX, wire, [u + step / 2, 0, 0.6], [Math.hypot(step, 0.9), 0.04, 0.04]);
        x.rotation.y = k * Math.atan2(0.9, step);
      }
      for (let b = 1; b < 4; b++) {   // barbs
        part(rig.root, BOX, wire, [u + step * b / 4, 0, 0.85], [0.05, 0.3, 0.05]).rotation.z = 0.8;
        part(rig.root, BOX, wire, [u + step * b / 4 + 0.15, 0, 0.35], [0.05, 0.3, 0.05]).rotation.z = -0.8;
      }
    }
    rig.bake('wire');
    rig.root.position.set(trap.x, trap.y, 0);
    rig.root.rotation.z = trap.angle;
    trap.wear = WIRE_WEAR;
    trap.ticks = new Map();
  }

  remove(trap) {
    const scene = this.game.scene;
    if (trap.rig) trap.rig.remove();
    for (const k of ['mesh', 'light', 'fill']) {
      if (!trap[k]) continue;
      scene.remove(trap[k]);
      trap[k].geometry.dispose();
      trap[k].material.dispose();
    }
    if (trap.prey) trap.prey.stop = 0;
  }

  // ---------------------------------------------------------------- what they do

  // monsters a trap on the ground can catch: on their feet, at ground level
  walkers() {
    return this.castle.zombies.filter(z => !z.dead && !z.falling && !z.under && z.kind !== 'alien' && !(z.ground > 0));
  }

  update(dt) {
    const walkers = this.walkers();
    for (const trap of this.list) {
      trap.age += dt;
      if (trap.key === 'top') this.updateTurret(trap, dt);
      else if (trap.key === 'ledmina') this.updateIce(trap, walkers);
      else if (trap.key === 'past') this.updateBearTrap(trap, dt, walkers);
      else if (trap.key === 'jama') this.updatePit(trap, walkers);
      else this.updateWire(trap, dt, walkers);
    }
    for (const trap of this.list.filter(t => t.dead)) this.remove(trap);
    this.list = this.list.filter(t => !t.dead);
    this.updateTracers(dt);
    this.updateFalling(dt);
    this.updateIced(dt);
  }

  updateTurret(trap, dt) {
    const g = this.game, c = this.castle;
    const [ox, oy] = trap.z > 0 ? c.below(trap.x, trap.y, trap.z + 1.3) : [trap.x, trap.y];
    // the nearest monster in range it can see
    let best = null, far = TURRET_RANGE;
    for (const z of c.zombies) {
      if (z.dead || z.falling || z.under) continue;
      const d = Math.hypot(z.x - ox, z.y - oy);
      if (d < far && this.seen(ox, oy, z.x, z.y, z.r)) { far = d; best = z; }
    }
    trap.cool -= dt;
    trap.recoil = Math.max(0, trap.recoil - dt * 4);
    if (best) {
      const want = Math.atan2(best.y - oy, best.x - ox);
      let d = ((want - trap.aim + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
      d = Math.max(-TURRET_TURN * dt, Math.min(TURRET_TURN * dt, d));
      trap.aim += d;
      if (trap.cool <= 0 && Math.abs(((want - trap.aim + Math.PI * 3) % (Math.PI * 2)) - Math.PI) < 0.15) {
        trap.cool = TURRET_EVERY;
        trap.ammo--;
        trap.recoil = 1;
        this.stats.shots++;
        const cs = Math.cos(trap.aim), sn = Math.sin(trap.aim);
        this.tracer(ox + cs * 1.6, oy + sn * 1.6, best.x, best.y);
        g.burst(ox + cs * 1.8, oy + sn * 1.8, 3, [255, 220, 140], 5, 0.12, 0.8);
        g.damage(best, TURRET_DAMAGE, trap.owner);
        sound.shot();
      }
    }
    trap.head.rotation.z = trap.aim;
    trap.head.position.x = -Math.cos(trap.aim) * trap.recoil * 0.15;
    trap.head.position.y = -Math.sin(trap.aim) * trap.recoil * 0.15;
    if (trap.ammo <= 0) {   // empty: it packs up
      trap.dead = true;
      g.burst(trap.x, trap.y, 10, [170, 160, 140], 6, 0.5, 1.4);
    }
  }

  // nothing that stops a shell between the two points
  seen(x0, y0, x1, y1, r) {
    const shot = this.game.map.shot, d = Math.hypot(x1 - x0, y1 - y0);
    for (let k = 1.5; k < d - r; k += 1) if (shot.at(x0 + (x1 - x0) * k / d, y0 + (y1 - y0) * k / d) < 0.2) return false;
    return true;
  }

  tracer(x0, y0, x1, y1) {
    const len = Math.hypot(x1 - x0, y1 - y0) || 0.1;
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(len, 0.35), new THREE.MeshBasicMaterial({
      color: new THREE.Color(1, 0.85, 0.45), transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending }));
    mesh.position.set((x0 + x1) / 2, (y0 + y1) / 2, Z.bullet);
    mesh.rotation.z = Math.atan2(y1 - y0, x1 - x0);
    mesh.renderOrder = 10;
    this.game.scene.add(mesh);
    this.tracers.push({ mesh, life: TRACER_FADE });
  }

  updateTracers(dt) {
    for (const b of this.tracers) {
      b.life -= dt;
      b.mesh.material.opacity = Math.max(0, b.life / TRACER_FADE);
      if (b.life <= 0) this.dropMesh(b.mesh);
    }
    this.tracers = this.tracers.filter(b => b.life > 0);
  }

  dropMesh(m) {
    this.game.scene.remove(m);
    m.geometry.dispose();
    m.material.dispose();
  }

  updateIce(trap, walkers) {
    trap.light.visible = trap.age > ICE_ARM && Math.floor(trap.age * 1.5) % 2 === 0;
    if (trap.age < ICE_ARM || !walkers.some(z => Math.hypot(z.x - trap.x, z.y - trap.y) < z.r + ICE_TOUCH)) return;
    trap.dead = true;
    const g = this.game;
    g.burst(trap.x, trap.y, 50, [190, 235, 255], 22, 0.8, 2.6);
    g.burst(trap.x, trap.y, 30, [255, 255, 255], 10, 0.4, 3.4);
    g.cam.shake = Math.max(g.cam.shake || 0, 0.15);
    sound.freeze();
    for (const z of this.castle.zombies) {
      if (z.dead || z.under || Math.hypot(z.x - trap.x, z.y - trap.y) > ICE_R + z.r) continue;
      this.hold(z, z.boss ? ICE_BOSS : ICE_TIME);
      this.stats.frozen++;
      if (!this.iced.has(z)) {
        const glow = this.flat(z.r * 4 + 2, this.game.glow, Z.fx - 0.1, { blending: THREE.AdditiveBlending, depthTest: false });
        glow.material.color.setRGB(0.35, 0.75, 1);
        this.iced.set(z, glow);
      }
    }
  }

  // stop a monster where it is for a while (a bear trap's, a pit's or the ice's hold)
  hold(z, secs) {
    z.stop = Math.max(z.stop || 0, secs);
    if (z.kind === 'santa' && z.prey) this.castle.dropTank(z);
  }

  updateIced(dt) {
    for (const [z, glow] of this.iced) {
      const left = z.dead ? 0 : z.stop || 0;
      if (left <= 0) {
        this.dropMesh(glow);
        this.iced.delete(z);
        continue;
      }
      glow.position.set(z.x, z.y, (z.z || 0) + Z.fx - 0.1);
      glow.material.opacity = Math.min(1, left) * (0.75 + 0.15 * Math.sin(this.game.time * 6));
      if (Math.random() < dt * 6) this.game.burst(z.x + rand(-z.r, z.r), z.y + rand(-z.r, z.r), 1, [220, 245, 255], 2, 0.4, 1);
    }
  }

  updateBearTrap(trap, dt, walkers) {
    if (!trap.prey && !trap.done) {
      const z = walkers.find(z => Math.hypot(z.x - trap.x, z.y - trap.y) < z.r + TRAP_R && !(z.stop > 0));
      if (z) {   // snap!
        trap.prey = z;
        trap.done = true;
        trap.hold = z.boss ? TRAP_BOSS : TRAP_HOLD;
        this.hold(z, trap.hold);
        this.stats.snapped++;
        const g = this.game;
        g.burst(trap.x, trap.y, 12, [150, 30, 30], 8, 0.4, 1.3);
        g.burst(trap.x, trap.y, 6, [230, 230, 220], 6, 0.2, 1);
        sound.snap();
        g.damage(z, TRAP_DAMAGE, trap.owner);
      }
    }
    if (trap.done) {
      trap.shut = Math.min(1, trap.shut + dt * 12);
      trap.left = (trap.left ?? trap.hold + TRAP_GONE) - dt;
      const z = trap.prey;
      if (z && (z.dead || !(z.stop > 0))) trap.prey = null;
      else if (z) { z.x = trap.x; z.y = trap.y; }
      if (trap.left <= 0) trap.dead = true;
    }
    trap.jaws[0].rotation.x = trap.shut * Math.PI / 2 * 0.92;
    trap.jaws[1].rotation.x = -trap.shut * Math.PI / 2 * 0.92;
  }

  updatePit(trap, walkers) {
    const g = this.game, c = this.castle;
    for (const z of walkers) {
      if (Math.hypot(z.x - trap.x, z.y - trap.y) > PIT_R - 0.4) continue;
      if (z.r <= PIT_SMALL && !z.boss) {   // in it goes
        z.falling = true;
        z.dead = true;
        c.kills++;
        if (trap.owner.player) trap.owner.player.score += POINTS[z.kind] || 1;
        this.fall(z, trap);
        trap.eaten++;
        this.stats.fell++;
      } else if (!z.pitted) {   // too big: stumbles in, hurt and stuck for a while
        z.pitted = true;
        this.hold(z, PIT_STUCK);
        g.damage(z, PIT_DAMAGE, trap.owner);
        trap.eaten += 2;
        this.stats.stuck++;
        sound.thud();
      }
    }
    trap.fill.scale.setScalar(Math.max(0.01, Math.min(1, trap.eaten / PIT_FILL)));
    if (trap.eaten >= PIT_FILL) {   // full: earth over the top
      trap.dead = true;
      g.burst(trap.x, trap.y, 20, [110, 84, 56], 9, 0.7, 2.2);
      g.scorches.add(trap.x, trap.y, rand(0, 6.3), PIT_R * 2, PIT_R * 2);
    }
  }

  // a monster's meshes drop into the pit and shrink away (drop() then leaves them alone)
  fall(z, trap) {
    const parts = [];
    if (z.mesh) { parts.push(z.mesh); z.mesh = null; }
    if (z.rig) { parts.push(z.rig); z.rig = null; }
    this.falling.push({ parts, x: trap.x, y: trap.y, x0: z.x, y0: z.y, t: 0 });
    this.game.burst(trap.x, trap.y, 8, [110, 84, 56], 5, 0.5, 1.4);
    sound.fall();
  }

  updateFalling(dt) {
    for (const f of this.falling) {
      f.t += dt / FALL_TIME;
      const k = Math.min(1, f.t), s = Math.max(0.01, 1 - k), x = f.x0 + (f.x - f.x0) * Math.min(1, k * 3), y = f.y0 + (f.y - f.y0) * Math.min(1, k * 3);
      for (const p of f.parts) {
        const o = p.root || p;
        o.position.x = x;
        o.position.y = y;
        o.position.z = (p.root ? 0 : Z.body) - k * 2;
        o.scale.setScalar(s);
        o.rotation.z += dt * 8;
      }
      if (f.t >= 1) {
        f.dead = true;
        for (const p of f.parts) {
          if (p.root) p.remove();
          else this.dropMesh(p);
        }
      }
    }
    this.falling = this.falling.filter(f => !f.dead);
  }

  updateWire(trap, dt, walkers) {
    const c = Math.cos(trap.angle), s = Math.sin(trap.angle);
    for (const z of walkers) {
      const dx = z.x - trap.x, dy = z.y - trap.y, along = dx * c + dy * s, across = Math.abs(-dx * s + dy * c);
      if (Math.abs(along) > WIRE_LEN / 2 + z.r || across > z.r + WIRE_REACH) continue;
      z.slow = Math.max(z.slow, 0.3);   // half speed while in it (Coop.walk)
      const next = trap.ticks.get(z) ?? trap.age;
      if (trap.age < next) continue;
      trap.ticks.set(z, trap.age + WIRE_TICK);
      this.game.damage(z, WIRE_DAMAGE, trap.owner);
      this.game.burst(z.x, z.y, 4, [150, 30, 30], 5, 0.3, 0.9);
      this.stats.torn++;
      trap.wear -= z.boss ? 3 : 1;
    }
    trap.rig.material.uniforms.dim.value = 0.6 + 0.4 * Math.max(0, trap.wear / WIRE_WEAR);
    if (trap.wear <= 0) {
      trap.dead = true;
      this.game.burst(trap.x, trap.y, 12, [150, 150, 150], 6, 0.4, 1.2);
    }
  }

  clear() {
    for (const trap of this.list) this.remove(trap);
    for (const b of this.tracers) this.dropMesh(b.mesh);
    for (const f of this.falling) for (const p of f.parts) (p.root ? p.remove() : this.dropMesh(p));
    for (const glow of this.iced.values()) this.dropMesh(glow);
    this.list = [];
    this.tracers = [];
    this.falling = [];
    this.iced.clear();
  }
}
