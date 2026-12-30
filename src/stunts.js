// Jumps on a race track, put there in the track editor (editor.js, J): a ramp with a turbo pad before it and a burning
// ring to fly through, saved with the track (tracks.js) as { ramp: [x, y], a, turbo: [x, y] | null, ring: [x, y, h] | null }:
// the middle of the ramp's lip, the angle it points, and where the other two are; a ring stands across its ramp's direction.
// How far and high a tank flies depends on its speed off the lip (`arc`): with turbo through the middle of the ring where
// `newJump` puts it, without it under it. It flies the way it was heading and can't steer, only aim and fire.
// Each ring compares, once per lap, how near its middle everyone flew (`judge`): the best gets PRIZE random power-ups, those
// between one each, the worst burns for a while and gets a repair; missing the ring counts as worst. The user asked for these.
// Turbo pads can also lie on their own (`boosts` of a track, [[x, y], ...]; editor: T). Pads taken one after another, each before
// the last one's PAD_TIME is up, make a chain (`tank.chain`), each worth more speed (CHAIN; up to 5 times: the user's wish).
import * as THREE from '../vendor/three.module.js';
import { sound } from './audio.js';
import { Rig, part, BOX, DRUM } from './rig.js';
import { rampRig, LENGTH, WIDTH, HEIGHT } from './jumps.js';
import { POWERUPS } from './powerups.js';
import { Z } from './world.js';

export const TURBO_SPEED = 1.5;     // times normal speed, from a pad or a ? box; nobody flies further than with it
const HEADING = 0.6;                // radians off the ramp's direction a tank may take off at
const RISE = 1.1, DROP = 0.0467;    // the arc at turbo speed: up RISE per metre, down DROP * metres^2
const FLOAT = 0.6;                  // through the air at this share of its speed, long enough to see
const MIN_FLY = 6;                  // m/s, for a tank that crawls over the lip
export const RING_R = 3.9;          // radius of a ring, metres
const RING_HIT = RING_R - 0.3;      // this near its middle is through it
const RING_LEAN = 0.95;             // radians it leans, so it shows nearly round from above
export const RING_H = [2.5, 13];     // how low and high a ring may be
const TURBO_BEFORE = 14;            // metres from a pad to the lip
const PAD_LEN = 5, PAD_WIDTH = 5.4, PAD_TIME = 1.3;  // of a turbo pad: metres, seconds it lasts
export const CHAIN = [1.5, 2, 3, 4, 5];   // times normal speed after the 1st, 2nd ... pad of a chain
const EASE = 6;                     // how fast that goes again once the chain is over, times normal speed per second
const PAD_REACH = 45;               // metres from a pad to the lip at which a tank still has it
const PASS = 12;                    // metres off the middle within which driving past a ring counts as missing it
const WAIT = 15;                    // seconds after the first one that a ring waits for the rest
const PRIZE = 3;                    // power-ups for the best
const SOLO = 1;                     // metres from the middle that win when racing alone
const BURN = 3, BURN_HP = 2;        // seconds, and health it takes; never the last of it
const FLAMES = 40;
const FLARE = 1.6;                  // seconds a ring and the tank that got through it blaze (`flare`)
const WAVE = 20;                    // metres the waves of light from it spread

const round = v => +v.toFixed(2);

// height above the ground `s` metres past the lip; u: speed as a share of turbo speed
export function arc(u, s) {
  const k = DROP / u ** 2;
  return HEIGHT + RISE * s - k * s * s;
}
export const reach = u => { const k = DROP / u ** 2; return (RISE + Math.sqrt(RISE ** 2 + 4 * k * HEIGHT)) / (2 * k); };
const peak = u => RISE * u ** 2 / (2 * DROP);
const share = u => Math.min(1, Math.max(0.15, u));

// ------------------------------------------------------------------ on the track, for the editor too

// index of the track's point nearest (x, y); a: only where it runs about that way (it may cross itself)
export function trackIndex(track, x, y, a = null) {
  let best = -1, bd = Infinity;
  for (let i = 0; i < track.n; i++) {
    if (a != null && Math.cos(a) * track.dir[i][0] + Math.sin(a) * track.dir[i][1] < 0.5) continue;
    const d = Math.hypot(track.pts[i][0] - x, track.pts[i][1] - y);
    if (d < bd) { bd = d; best = i; }
  }
  return best < 0 ? trackIndex(track, x, y) : best;
}

// which way a ramp with its lip at point i points: along the stretch from the run-up to the landing
export function heading(track, i) {
  const at = d => track.pts[((i + Math.round(d / track.step)) % track.n + track.n) % track.n];
  const p = at(-12), q = at(22);
  return round(Math.atan2(q[1] - p[1], q[0] - p[0]));
}

// a jump near point i of the track, where it is straightest and widest within some 20 metres; roofed(x, y): is a building over it
export function newJump(track, i, map, roofed = () => false) {
  let best = null, bestScore = -Infinity;
  const span = Math.round(20 / track.step);
  for (let k = -span; k <= span; k++) {
    const j = ((i + k) % track.n + track.n) % track.n, a = heading(track, j), ux = Math.cos(a), uy = Math.sin(a);
    const [x, y] = track.pts[j];
    let room = 4;
    for (let s = -TURBO_BEFORE - 3; s < reach(1) + 6; s += 1.5) {
      const px = x + ux * s, py = y + uy * s;
      room = Math.min(room, map.tank.at(px, py), s > 0 && s < 20 ? 4 : map.water.at(px, py), s > 0 && roofed(px, py) ? 0 : 4);
    }
    let bend = 0;   // how far the track strays from the line, from the pad to the landing
    for (let d = -TURBO_BEFORE - 4; d < reach(1); d += track.step) {
      const p = track.pts[((j + Math.round(d / track.step)) % track.n + track.n) % track.n];
      bend = Math.max(bend, Math.abs((p[1] - y) * ux - (p[0] - x) * uy));
    }
    const score = room - Math.max(0, 1.6 - room) * 8 - bend * 1.5 - Math.abs(k) * 0.04;   // 1.6: a tank and a bit
    if (score > bestScore) { bestScore = score; best = { x, y, a, ux, uy }; }
  }
  const { x, y, a, ux, uy } = best, top = peak(1);
  return { ramp: [round(x), round(y)], a, turbo: [round(x - ux * TURBO_BEFORE), round(y - uy * TURBO_BEFORE)],
           ring: [round(x + ux * top), round(y + uy * top), round(arc(1, top))] };
}

// the ramp put at (x, y) and turned to angle a, its pad and ring going with it
export function moveJump(j, x, y, a) {
  const c = Math.cos(a - j.a), s = Math.sin(a - j.a), [ox, oy] = j.ramp;
  const turn = p => p && [round(x + (p[0] - ox) * c - (p[1] - oy) * s), round(y + (p[0] - ox) * s + (p[1] - oy) * c), ...p.slice(2)];
  Object.assign(j, { turbo: turn(j.turbo), ring: turn(j.ring), ramp: [round(x), round(y)], a: round(a) });
}

// what a tank does that drives straight up the middle: does the pad work for this ramp, its path [[x, y, height]], how
// far from the ring's middle it passes (null: no ring, or never gets to it), the least room beside it
export function flight(j, map, turbo = true) {
  const ux = Math.cos(j.a), uy = Math.sin(j.a), [x, y] = j.ramp;
  const rel = p => [(p[0] - x) * ux + (p[1] - y) * uy, (p[0] - x) * -uy + (p[1] - y) * ux];
  const [ps, po] = j.turbo ? rel(j.turbo) : [0, 0];
  const pad = !!j.turbo && ps < -1 && ps > -PAD_REACH && Math.abs(po) < PAD_WIDTH / 2;
  const u = turbo && pad ? 1 : 1 / TURBO_SPEED, end = reach(u), path = [];
  let room = Infinity;
  for (let s = -LENGTH; s < end + 4; s += 1) {
    const px = x + ux * s, py = y + uy * s;
    if (s >= 0 && s < end) path.push([px, py, arc(u, s)]);
    room = Math.min(room, map.tank.at(px, py));
    if (s >= end) room = Math.min(room, map.water.at(px, py));
  }
  path.push([x + ux * end, y + uy * end, 0]);
  let off = null;
  if (j.ring) {
    const [s, o] = rel(j.ring);
    if (s > 0 && s < end) off = Math.hypot(o, arc(u, s) - j.ring[2]);
  }
  return { pad, path, off, through: off != null && off <= RING_HIT, room };
}

const ok = (p, n) => Array.isArray(p) && p.length === n && p.every(Number.isFinite);

// jumps, and turbo pads on their own, as saved, without anything unusable
export const cleanBoosts = list => (Array.isArray(list) ? list : []).filter(p => ok(p, 2));
export function cleanJumps(list) {
  return (Array.isArray(list) ? list : []).filter(j => j && ok(j.ramp, 2) && Number.isFinite(j.a))
    .map(j => ({ ramp: j.ramp, a: j.a, turbo: ok(j.turbo, 2) ? j.turbo : null, ring: ok(j.ring, 3) ? j.ring : null }));
}

// the speed each turbo pad of the track gives someone who takes them all, flat out: Map(pad's [x, y] -> times normal speed);
// top: normal full speed, m/s
export function chains(track, top) {
  const pads = [...(track.jumps || []).filter(j => j.turbo).map(j => ({ p: j.turbo, i: trackIndex(track, ...j.turbo, j.a), jump: !!j.ramp })),
                ...(track.boosts || []).map(p => ({ p, i: trackIndex(track, ...p) }))].sort((a, b) => a.i - b.i);
  const out = new Map(), air = reach(1);
  let n = 0;
  for (let k = 0; k < pads.length * 2; k++) {   // twice round, so a chain over the start line counts too
    const q = pads[k % pads.length], was = pads[(k + pads.length - 1) % pads.length];
    if (k) {
      const gap = ((q.i - was.i + track.n) % track.n || (pads.length > 1 ? 0 : track.n)) * track.step, v = top * CHAIN[n - 1];
      const time = (gap - PAD_LEN) / v + (was.jump && gap > air ? air / (top * TURBO_SPEED * FLOAT) - air / v : 0);
      if (time > PAD_TIME) n = 0;
    }
    n = Math.min(CHAIN.length, n + 1);
    out.set(q.p, CHAIN[n - 1]);
  }
  return out;
}

// ------------------------------------------------------------------ in the game

function padTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = '#3a1604';
  g.fillRect(0, 0, 64, 64);
  g.strokeStyle = '#ff9a1f';
  g.lineWidth = 15;
  g.beginPath();
  g.moveTo(12, -4);
  g.lineTo(44, 32);
  g.lineTo(12, 68);
  g.stroke();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.repeat.set(2, 1);
  return tex;
}

export class Stunts {
  // top: a tank's normal full speed in a race, m/s
  constructor(game, top, layer) {
    this.game = game;
    this.top = top;
    this.fast = top * TURBO_SPEED;
    this.layer = layer;
    this.tex = padTexture();
    this.list = [];
    this.pads = [];            // turbo pads, a jump's and those on their own: { x, y, c, s, w, mesh }
    this.rounds = new Map();   // 'jump:lap' -> { off: Map(player -> metres from the middle), wait, done }
    this.judged = [];          // for the browser test
    this.flares = [];          // rings just flown through: { o, t, age, waves, flash, halo }
    this.flared = 0;           // how many so far, for the browser test
  }

  show(track) {
    const scene = this.game.scene;
    for (const f of this.flares) this.douse(f);
    this.flares = [];
    for (const o of this.list) {
      for (const r of o.rigs) r.remove();
      for (const m of o.meshes) {
        scene.remove(m);
        m.geometry.dispose();
        m.material.dispose();
      }
    }
    for (const { mesh } of this.pads) {
      scene.remove(mesh);
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
    this.track = track;
    this.pads = [...(track?.jumps || []).filter(j => j.turbo).map(j => this.buildPad(j.turbo, track, j.a)),
                 ...(track?.boosts || []).map(p => this.buildPad(p, track))];
    this.list = (track?.jumps || []).map(j => this.build(j, track));
    this.reset();
  }

  flat(w, h, p, opts) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, ...opts }));
    m.position.set(p[0], p[1], Z.marks + 0.01);
    m.renderOrder = this.layer + 0.2;
    this.game.scene.add(m);
    return m;
  }

  // a turbo pad across the road, along the track
  buildPad(p, track, near = null) {
    const i = trackIndex(track, ...p, near), a = Math.atan2(track.dir[i][1], track.dir[i][0]);
    const w = Math.min(PAD_WIDTH, Math.max(3, this.game.map.tank.at(...p) * 2));
    const mesh = this.flat(PAD_LEN, w, p, { map: this.tex, opacity: 0.92 });
    mesh.rotation.z = a;
    return { x: p[0], y: p[1], c: Math.cos(a), s: Math.sin(a), w, mesh };
  }

  build(j, track) {
    const scene = this.game.scene, ux = Math.cos(j.a), uy = Math.sin(j.a), [x, y] = j.ramp, map = this.game.map;
    const width = p => Math.min(WIDTH, Math.max(3, map.tank.at(p[0], p[1]) * 2));
    const o = { x, y, ux, uy, w: width(j.ramp), rigs: [rampRig(scene, x, y, ux, uy, width(j.ramp))], meshes: [], ring: null };
    if (j.ring) {
      const [rx, ry, h] = j.ring, rig = new Rig(scene), iron = rig.look('#5a4636', { gloss: 0.3 }), red = rig.look('#d8431f');
      rig.root.position.set(rx, ry, 0);
      rig.root.rotation.z = j.a;
      for (const s of [-1, 1]) {
        part(rig.root, DRUM, iron, [0, s * (RING_R + 0.15), h / 2], [0.24, 0.24, h]);
        part(rig.root, BOX, iron, [0, s * (RING_R + 0.15), 0.1], [2, 0.8, 0.2]);
      }
      part(rig.root, new THREE.TorusGeometry(RING_R, 0.3, 10, 72), red, [0, 0, h]).rotation.y = Math.PI / 2 - RING_LEAN;
      rig.bake('hoop' + h);
      o.rigs.push(rig);
      const glow = this.flat(RING_R * 3.4, RING_R * 3.4, j.ring, { map: this.game.glow, color: 0xff6a1a, opacity: 0.5, blending: THREE.AdditiveBlending });
      o.meshes.push(glow);
      const mat = new THREE.MeshBasicMaterial({ map: this.game.glow, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
      const fire = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), mat, FLAMES);
      fire.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(FLAMES * 3), 3);
      fire.renderOrder = 10;   // with the sparks (game.js, L.fx)
      fire.frustumCulled = false;
      scene.add(fire);
      o.meshes.push(fire);
      o.ring = { x: rx, y: ry, h, fire, glow, hot: 0, i: trackIndex(track, rx, ry, j.a) };
      this.flicker(o, 0);
    }
    return o;
  }

  // the flames round a ring
  flicker(o, time) {
    const { x, y, h, fire, glow, hot } = o.ring, m = new THREE.Matrix4(), low = Math.sin(RING_LEAN), high = Math.cos(RING_LEAN);
    for (let k = 0; k < FLAMES; k++) {
      const a = k / FLAMES * Math.PI * 2, wave = Math.sin(time * 11 + k * 2.4) * 0.5 + Math.sin(time * 17 + k * 5.1) * 0.5;
      const r = RING_R + 0.15 + wave * 0.25, across = Math.cos(a) * r, up = Math.sin(a) * r, size = (1.6 + wave * 0.55) * (1 + hot * 1.3);
      m.makeScale(size, size, 1).setPosition(x + o.ux * up * low - o.uy * across, y + o.uy * up * low + o.ux * across, h + up * high + 0.2);
      fire.setMatrixAt(k, m);
      fire.instanceColor.setXYZ(k, 1, 0.42 + wave * 0.2 + hot * 0.5, 0.08 + hot * 0.6);
    }
    glow.material.opacity = 0.5 + hot * 0.5;
    glow.scale.setScalar(1 + hot);
    fire.instanceMatrix.needsUpdate = true;
    fire.instanceColor.needsUpdate = true;
  }

  // tank t got through ring o: both blaze, and waves of light run out from the ring (seen from far above, over the roofs)
  flare(t, o) {
    const scene = this.game.scene, { x, y, h } = o.ring;
    const light = (geo, color, order) => {
      const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: geo.type === 'RingGeometry' ? null : this.game.glow, color, transparent: true,
        depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending }));
      m.position.set(x, y, h);
      m.renderOrder = order;
      scene.add(m);
      return m;
    };
    const own = new THREE.Color(...t.player.color.map(v => v / 255));
    this.flares.push({ o, t, age: 0,
      waves: [light(new THREE.RingGeometry(0.86, 1, 64), 0xfff0b0, 11), light(new THREE.RingGeometry(0.9, 1, 64), own, 11)],
      flash: light(new THREE.PlaneGeometry(1, 1), 0xffd070, 11), halo: light(new THREE.PlaneGeometry(1, 1), 0xffb020, 9) });
    this.flared++;
    this.game.burst(x, y, 50, [255, 215, 90], 24, 0.9, 3);
    this.game.burst(x, y, 24, t.player.color, 18, 0.9, 3);
    sound.good();
    this.game.pad(t.player)?.rumble(0.8, 0.8, 250);
  }

  blaze(dt) {
    for (const o of this.list) if (o.ring) o.ring.hot = 0;
    for (const f of this.flares) {
      f.age += dt;
      const k = Math.min(1, f.age / FLARE), left = 1 - k;
      f.o.ring.hot = Math.max(f.o.ring.hot, left);
      f.waves.forEach((w, i) => {   // the second a little behind the first
        const q = Math.min(1, Math.max(0, (f.age - i * 0.18) / 0.9));
        w.scale.setScalar(RING_R + (WAVE - RING_R) * (1 - (1 - q) ** 2));
        w.material.opacity = q > 0 ? 1 - q : 0;
      });
      f.flash.scale.setScalar(RING_R * (4 + 5 * k));
      f.flash.material.opacity = Math.max(0, 1 - f.age / 0.45);
      const t = f.t;
      f.halo.visible = t.alive && !t.sinking;
      f.halo.position.set(t.x, t.y, (t.lift || 0) + 0.5);
      f.halo.scale.setScalar(11 + Math.sin(f.age * 22) * 1.2);
      f.halo.material.opacity = Math.min(1, left * 1.6);
      if (f.halo.visible && Math.random() < dt * 60) this.game.burst(t.x, t.y, 1, [255, 215, 90], 4, 0.6, 2.2);   // a golden trail
      if (k >= 1) this.douse(f);
    }
    this.flares = this.flares.filter(f => f.age < FLARE);
  }

  douse(f) {
    for (const m of [...f.waves, f.flash, f.halo]) {
      this.game.scene.remove(m);
      m.geometry.dispose();
      m.material.dispose();
    }
  }

  reset() {
    this.rounds.clear();
  }

  // is (x, y) on a ramp, its run-up or under the flight: no ? boxes there
  near(x, y) {
    return this.list.some(o => {
      const dx = x - o.x, dy = y - o.y, s = dx * o.ux + dy * o.uy;
      return s > -TURBO_BEFORE - 5 && s < reach(1) && Math.abs(dy * o.ux - dx * o.uy) < 6;
    });
  }

  // tank t, driving at `speed` m/s, has just come to (t.x, t.y): off a ramp's lip into the air?
  launch(t, speed) {
    if (t.fly || t.z > 0) return false;
    for (const o of this.list) {
      const dx = t.x - o.x, dy = t.y - o.y, s = dx * o.ux + dy * o.uy;
      if (s < 0 || s > 1.2 || Math.abs(dy * o.ux - dx * o.uy) > o.w / 2 - 0.2) continue;
      const c = Math.cos(t.angle), n = Math.sin(t.angle);
      if (c * o.ux + n * o.uy < Math.cos(HEADING)) continue;
      // with turbo everyone flies the same, whatever their tank is built for (parts.js), so rings stay fair
      const v = Math.min(t.turbo > 0 || t.rush > 1 ? speed / (t.stats?.speed || 1) : speed, this.fast);
      t.fly = { stunt: true, ux: c, uy: n, u: share(speed / this.fast), v: Math.max(MIN_FLY, v * FLOAT), s: 0, speed: v };
      t.tread = 0;
      sound.whoosh();
      return true;
    }
    return false;
  }

  update(dt) {
    const g = this.game;
    this.tex.offset.x = -(g.time * 1.5 % 1);
    this.blaze(dt);
    for (const o of this.list) if (o.ring) this.flicker(o, g.time);
    for (const p of g.players) {
      const t = p.tank;
      if (!t || !t.alive || t.sinking) continue;
      if (t.burn) this.burn(t, dt);
      if (!this.list.length) continue;
      if (t.fly?.stunt) this.fly(t, dt);
      else if (!t.fly) this.drive(t);
      this.list.forEach((o, k) => { if (o.ring) this.pass(p, t, o, k); });
      if (t.fly?.done) this.land(t);
    }
    for (const [key, r] of this.rounds) {
      if (r.done) continue;
      r.wait -= dt;
      const coming = g.players.some(p => p.race.finished == null && !r.off.has(p));
      if (!coming || r.wait <= 0) this.judge(key, r);
    }
  }

  // tank t has just come to (t.x, t.y), called every 0.4 m so a fast one can't miss a pad: on a turbo pad?
  roll(t) {
    if (this.game.race.state !== 'racing' || t.fly) return;
    for (const o of this.pads) {
      const px = t.x - o.x, py = t.y - o.y;
      if (Math.abs(px * o.c + py * o.s) > PAD_LEN / 2 || Math.abs(py * o.c - px * o.s) > o.w / 2) continue;
      t.turbo = Math.max(t.turbo, PAD_TIME);
      const c = t.chain || (t.chain = { n: 0, left: 0, pads: new Set() });
      c.left = PAD_TIME;
      if (c.pads.has(o)) continue;   // each counts once, so circling on one doesn't help
      c.pads.add(o);
      c.n = Math.min(CHAIN.length, c.n + 1);
      sound.gate();
      if (c.n > 1) t.player.label = { text: `TURBO ${CHAIN[c.n - 1]}×`.replace('.', ','), time: this.game.time };
    }
  }

  // how many times normal speed tank t's chain of pads gives it now (1: none); once a step
  rush(t, dt) {
    if (t.chain && (t.chain.left -= dt) <= 0) t.chain = null;
    const want = t.chain ? CHAIN[t.chain.n - 1] : 1;
    return t.rush = Math.max(want, (t.rush || 1) - EASE * dt);
  }

  // on the ground: up a ramp (drawn higher)
  drive(t) {
    let lift = 0;
    for (const o of this.list) {
      const dx = t.x - o.x, dy = t.y - o.y, s = dx * o.ux + dy * o.uy;
      if (s > -LENGTH && s < 0.3 && Math.abs(dy * o.ux - dx * o.uy) < o.w / 2) lift = Math.min(HEIGHT, HEIGHT * (1 + s / LENGTH));
    }
    if (lift || t.ramped) t.lift = lift;
    t.ramped = lift > 0;
  }

  // one step through the air; walls still stop it
  fly(t, dt) {
    const f = t.fly, g = this.game, dist = f.v * dt, n = Math.max(1, Math.ceil(dist / 0.4));
    for (let k = 0; k < n; k++) {
      [t.x, t.y] = g.map.tank.collideCircle(t.x + f.ux * dist / n, t.y + f.uy * dist / n, g.tankR);
    }
    f.s += dist;
    t.lift = Math.max(0, arc(f.u, f.s));
    t.ramped = false;
    t.speedNow = f.speed * 0.4;   // the engine drops off, treads in the air
    f.done = t.lift <= 0;
  }

  land(t) {
    const g = this.game;
    t.fly = null;
    t.lift = 0;
    if (g.map.water.at(t.x, t.y) < 0) return g.fallIn(t);
    t.safe = [t.x, t.y];
    g.burst(t.x, t.y, 16, [210, 195, 165], 8, 0.5, 2);
    sound.thud();
    g.pad(t.player)?.rumble(0.7, 0.4, 160);
  }

  // has player p's tank just gone past ring o (jump k), through it or not
  pass(p, t, o, k) {
    const g = this.game, r = o.ring, dx = t.x - r.x, dy = t.y - r.y, s = dx * o.ux + dy * o.uy;
    const at = t.rings || (t.rings = []), was = at[k];
    at[k] = s;
    if (!(was < 0 && s >= 0 && s - was < 12) || g.race.state !== 'racing' || p.race.finished != null) return;
    const across = dy * o.ux - dx * o.uy;
    if (Math.abs(across) > PASS || Math.cos(t.angle) * o.ux + Math.sin(t.angle) * o.uy < 0.3) return;
    // which lap's ring; not when the track only crosses here on its way elsewhere
    const along = g.race.along(p, t.x, t.y), lap = Math.round((along - r.i) / this.track.n);
    if (lap < 0 || Math.abs(along - r.i - lap * this.track.n) * this.track.step > 20) return;
    const off = t.fly?.stunt ? Math.hypot(across, arc(t.fly.u, t.fly.s - s) - r.h) : Infinity, hit = off <= RING_HIT;
    const key = `${k}:${lap}`;
    if (!this.rounds.has(key)) this.rounds.set(key, { off: new Map(), wait: WAIT, done: false });
    const round = this.rounds.get(key);
    if (round.off.has(p)) return;
    round.off.set(p, hit ? off : Infinity);
    if (hit) {
      g.deeds.did(p, 'rings');
      this.flare(t, o);
      sound.flame();
    }
    if (round.done) {   // too late to be compared
      if (hit) this.prize(p, 1, 'OBROČ!');
    } else {
      p.label = { text: hit ? `OBROČ: ${Math.round(off * 100)} cm OD SREDINE` : 'MIMO OBROČA!', time: g.time };
    }
  }

  // everyone (or whoever came in time) is past the ring
  judge(key, r) {
    const g = this.game, list = [...r.off].filter(([p]) => g.players.includes(p)).sort((a, b) => a[1] - b[1]);
    r.done = true;
    const alone = list.length === 1;
    const result = list.map(([p, off], i) => {
      const lost = off === Infinity || (alone ? off > SOLO : i === list.length - 1);
      const n = lost ? 0 : i === 0 ? PRIZE : 1;
      if (lost) this.ignite(p);
      else this.prize(p, n, i === 0 ? (alone ? 'V SREDINO!' : 'NAJBLIŽJE SREDINI!') : 'OBROČ!');
      return [p.name, off === Infinity ? null : round(off), n];
    });
    this.judged.push([key, result]);
  }

  // n different power-ups, as from ? boxes
  prize(p, n, title) {
    const t = p.tank;
    if (!t || !t.alive || t.sinking) return;
    const kinds = Object.keys(POWERUPS).sort(() => Math.random() - 0.5).slice(0, n);
    for (const k of kinds) this.game.powerUp(t, k);
    p.label = { text: `${title} ${kinds.map(k => POWERUPS[k].label).join(' + ')}`, time: this.game.time };
    if (n > 1) sound.cheer();
  }

  ignite(p) {
    const t = p.tank;
    if (!t || !t.alive || t.sinking || p.race.finished != null) return;
    t.burn = { left: BURN, hurt: 0 };
    this.game.deeds.did(p, 'burn');
    p.label = { text: 'GORIŠ!', time: this.game.time };
    sound.flame();
    this.game.pad(p)?.rumble(0.6, 0.6, 400);
  }

  burn(t, dt) {
    const g = this.game, b = t.burn, p = t.player;
    b.left -= dt;
    if (Math.random() < dt * 45) g.burst(t.x, t.y, 2, [255, 120, 30], 5, 0.5, 2.6);
    if (b.hurt < BURN_HP && BURN - b.left > (b.hurt + 1) * BURN / (BURN_HP + 1)) {
      b.hurt++;
      if (t.hp > 1 && !(t.shield > 0)) {
        t.hp--;
        t.flash = 0.1;
        sound.hit();
      }
    }
    if (b.left > 0) return;
    t.burn = null;
    if (p.padId.startsWith('demo')) {   // bots keep no items
      t.hp = t.maxHp;
      return;
    }
    g.bank.give(p.name, 'repair', 1);
    p.item = 'repair';   // the special button heals at once
    p.label = { text: '+1 POPRAVILO', time: g.time };
    sound.good();
  }
}
