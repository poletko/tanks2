// Co-op: what those who are out may still do (the user's wish; `coop.extras`). The first one out calls in an airstrike where their cross hairs
// are, every STRIKE_EVERY seconds. The second one drives an articulated city bus and picks up zombies; with BUS_FULL of them on board it
// blinks, can still be driven into the monsters for BUS_FUSE seconds, and blows up. Another one comes after BUS_WAIT. All the others
// take over monsters (possess.js). None of it hurts a teammate's tank, and the monsters leave the bus alone.
import * as THREE from '../vendor/three.module.js';
import { Rig, part, BALL, BOX, DRUM } from './rig.js';
import { PlaneRig } from './plane.js';
import { sound } from './audio.js';
import { Z } from './world.js';
import { possess, free, ride, strongest, BEAST_NAMES } from './possess.js';

export const STRIKE_EVERY = 30, BUS_FULL = 5;
const AIM_SPEED = 55;            // m/s the cross hairs move
const BOMBS = 7, BOMB_GAP = 5;   // in a row, metres apart
const STRIKE_DELAY = 0.9;        // seconds from the call to the first bomb, and from one to the next
const BOMB_TICK = 0.11;
const STRIKE_R = 6.5, STRIKE_DAMAGE = 3;   // on top of an ordinary blast (weapons.js)
const JET_SPEED = BOMB_GAP / BOMB_TICK, JET_UP = 60;
const BUS_SPEED = 20, BUS_TURN = 2.7, BUS_R = 1.9, BUS_PICK = 2.5;
const BUS_FUSE = 2.5, BUS_WAIT = 12;
const BUS_BLAST = 13, BUS_DAMAGE = 8;
const FRONT = 3.3, REAR = 3.6;   // metres from the joint to the middle of the front half, and of the rear one
const BEND = 1.1;                // how far it folds, radians
const LAYER = 11;

const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

function canvasTexture(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'));
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

const flat = (w, h, opts) => {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, depthTest: false, ...opts }));
  m.renderOrder = LAYER;
  return m;
};
const drop = m => { m.removeFromParent(); m.geometry.dispose(); m.material.dispose(); };

// cross hairs over the strip the bombs will fall on, along x
const aimTexture = () => canvasTexture(512, 192, g => {
  g.strokeStyle = g.fillStyle = '#fff';
  g.globalAlpha = 0.16;
  g.fillRect(16, 32, 480, 128);
  g.globalAlpha = 1;
  g.lineWidth = 6;
  g.setLineDash([22, 14]);
  g.strokeRect(16, 32, 480, 128);
  g.setLineDash([]);
  g.lineWidth = 9;
  g.beginPath();
  g.arc(256, 96, 44, 0, 7);
  g.stroke();
  for (const [x, y, w, h] of [[251, 30, 10, 42], [251, 120, 10, 42], [190, 91, 42, 10], [280, 91, 42, 10]]) g.fillRect(x, y, w, h);
  g.beginPath();   // which way the plane flies
  g.moveTo(440, 66); g.lineTo(482, 96); g.lineTo(440, 126);
  g.fill();
});

const roofTexture = (text, size) => canvasTexture(256, 96, g => {
  g.fillStyle = '#ffffff';
  g.font = `900 ${size}px sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, 128, 50);
});

// one half of the bus, nose along x: green with white edges, the hatches and a word on the roof, windows all round
class HalfRig extends Rig {
  constructor(scene, front, map) {
    super(scene);
    const green = this.look('#1f9a4d', { gloss: 0.3 }), white = this.look('#eef2ee', { gloss: 0.2 }), glass = this.look('#1d2a36', { gloss: 0.9 });
    const dark = this.look('#24262a'), lamp = this.look(front ? '#fff2b0' : '#ff4030', { gloss: 0.6 }), grey = this.look('#a9b0b4'), amber = this.look('#ffb020');
    const r = this.root, len = front ? 6.0 : 6.2;
    part(r, BOX, green, [0, 0, 0.95], [len, 2.7, 1.1]);
    part(r, BOX, glass, [0, 0, 1.85], [len - 0.06, 2.64, 0.8]);
    part(r, BOX, green, [0, 0, 2.35], [len, 2.7, 0.3]);
    for (const s of [-1, 1]) {
      part(r, BOX, white, [0, s * 1.22, 2.5], [len, 0.24, 0.06]);
      for (const x of front ? [1.7, -1.6] : [-1.2]) part(r, DRUM, dark, [x, s * 1.25, 0.5], [0.5, 0.5, 0.3]).rotation.x = Math.PI / 2;
      part(r, BALL, lamp, [(front ? 1 : -1) * len / 2, s * 1.0, 0.8], [0.14, 0.24, 0.18]);
      if (front) part(r, BOX, dark, [len / 2 + 0.25, s * 1.5, 2.0], [0.4, 0.2, 0.4]);   // mirrors
    }
    if (front) {
      part(r, BOX, glass, [len / 2, 0, 1.6], [0.1, 2.4, 1.3]);
      part(r, BOX, amber, [len / 2 + 0.03, 0, 2.3], [0.08, 1.7, 0.26]);                  // where it goes
      part(r, BOX, grey, [-1.9, 0, 2.6], [1.3, 1.5, 0.22]);
    } else part(r, BOX, grey, [-2.1, 0, 2.6], [1.2, 1.7, 0.25]);
    this.bake(front ? 'busfront' : 'busrear');
    this.word = new THREE.Mesh(new THREE.PlaneGeometry(3.6, 1.35), new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false }));
    this.word.position.set(front ? 0.7 : 0.6, 0, 2.58);
    this.word.renderOrder = 6;
    r.add(this.word);
  }

  remove() {
    super.remove();
    this.word.geometry.dispose();
    this.word.material.dispose();
  }
}

// the accordion between the halves: dark ribs, spread along the bend
class BellowsRig extends Rig {
  constructor(scene) {
    super(scene);
    const black = this.look('#26282c', { grain: 0.2 }), grey = this.look('#4b4f55', { grain: 0.2 });
    this.ribs = Array.from({ length: 7 }, (_, k) => part(this.root, BOX, k % 2 ? black : grey, [0, 0, 1.4], [0.24, k % 2 ? 2.3 : 2.6, k % 2 ? 1.85 : 2.1]));
    this.bake('busbellows', this.ribs);
  }
}

export class Fallen {
  constructor(coop) {
    this.coop = coop;
    this.roles = new Map();    // pad id -> { kind: 'strike' | 'bus' | 'beast', ... }
    this.strikes = [];
    this.looks = { aim: aimTexture(), lpp: roofTexture('LPP', 84), line: roofTexture('6 ČRNUČE', 50) };
  }

  get game() { return this.coop.game; }
  of(p) { return this.roles.get(p.padId); }
  who(p) { return p.tank || { player: p }; }   // in whose name things blow up (Game.damage)

  clear() {
    for (const r of this.roles.values()) this.rest(r);
    for (const s of this.strikes) s.rig.remove();
    this.roles.clear();
    this.strikes = [];
  }

  // nothing of role r on the map
  rest(r) {
    free(r);
    if (r.mark) { for (const m of [...r.mark.children]) drop(m); r.mark.removeFromParent(); r.mark = null; }
    if (r.bus) { for (const k of ['front', 'rear', 'bellows']) r.bus[k].remove(); r.bus = null; }
  }

  update(dt) {
    const { players, cam } = this.game;
    for (const p of players) {
      if (!p.out || this.of(p)) continue;
      const kinds = [...this.roles.values()].map(r => r.kind), kind = ['strike', 'bus'].find(k => !kinds.includes(k)) || 'beast';
      this.roles.set(p.padId, { kind, since: this.game.time, wait: kind === 'bus' ? 1.5 : 0, x: cam.x, y: cam.y, a: 0 });
      sound.good();
    }
    for (const [id, r] of this.roles) {
      const p = players.find(q => q.padId === id);
      if (!p || !p.out) { this.rest(r); continue; }   // gone; the role is theirs if they come back
      const pad = this.game.livePad(p);
      r.wait = Math.max(0, r.wait - dt);
      if (r.kind === 'strike') this.aim(p, r, pad, dt);
      else if (r.kind === 'bus') this.drive(p, r, pad, dt);
      else this.haunt(p, r, pad, dt);
    }
    for (const s of this.strikes) this.fly(s, dt);
    this.strikes = this.strikes.filter(s => !s.over);
  }

  // ------------------------------------------------------------------ a monster

  haunt(p, r, pad, dt) {
    if (r.z?.dead) free(r);
    if (!r.z && !r.wait) {
      const z = strongest(this.coop);
      if (z) possess(this.coop, p, r, z);
    }
    if (r.z) ride(this.coop, p, r, pad, dt);
  }

  // ------------------------------------------------------------------ the airstrike

  aim(p, r, pad, dt) {
    const g = this.game, [x0, y0, x1, y1] = this.coop.bounds(), [mx, my] = pad?.move || [0, 0], { cam } = g;
    if (!r.mark) {
      const color = new THREE.Color(...p.color.map(v => Math.min(1, v / 255 + 0.15)));
      r.mark = new THREE.Group();
      r.strip = flat(40, 15, { map: this.looks.aim, color });
      r.back = flat(9, 1.2, { color: 0x14161a, opacity: 0.8 });
      r.bar = flat(8.6, 0.8, { color });
      r.mark.add(r.strip, r.back, r.bar);
      g.scene.add(r.mark);
      r.cam = [cam.x, cam.y];
    }
    // along with the camera, and where the stick says
    r.x = clamp(r.x + cam.x - r.cam[0] + mx * AIM_SPEED * dt, x0 + 3, x1 - 3);
    r.y = clamp(r.y + cam.y - r.cam[1] - my * AIM_SPEED * dt, y0 + 3, y1 - 3);
    r.cam = [cam.x, cam.y];
    if (Math.hypot(mx, my) > 0.4) r.a += clamp(wrap(Math.atan2(-my, mx) - r.a), -5 * dt, 5 * dt);
    const fire = pad && (pad.pressed.has('fire') || pad.pressed.has('special'));
    if (fire && r.wait > 0 && g.time - r.since > 1) sound.wall();
    if (fire && !r.wait && g.time - r.since > 0.5) this.strike(p, r);
    r.mark.position.set(r.x, r.y, Z.fx);
    r.strip.rotation.z = r.a;
    r.strip.material.opacity = r.wait ? 0.35 : 0.75 + 0.25 * Math.sin(g.time * 6);
    const k = 1 - r.wait / STRIKE_EVERY;
    r.bar.visible = r.back.visible = r.wait > 0;
    r.bar.scale.x = Math.max(0.001, k);
    r.bar.position.set(-4.3 * (1 - k), -9, 0);
    r.back.position.y = -9;
  }

  strike(p, r) {
    r.wait = STRIKE_EVERY;
    const from = -(BOMBS - 1) / 2 * BOMB_GAP, rig = new PlaneRig(this.game.scene, p.color);
    this.strikes.push({ p, x: r.x, y: r.y, a: r.a, from, t: -STRIKE_DELAY, bombs: 0, rig });
    sound.whistle();
    sound.propeller();
    this.game.pad(p)?.rumble(0.4, 0.4, 200);
  }

  // the plane passes over the strip, a bomb going off below it every BOMB_TICK
  fly(s, dt) {
    const g = this.game;
    s.t += dt;
    while (s.bombs < BOMBS && s.t >= s.bombs * BOMB_TICK) {
      const d = s.from + s.bombs++ * BOMB_GAP, side = (Math.random() - 0.5) * 3, c = Math.cos(s.a), n = Math.sin(s.a);
      this.bang(s.p, s.x + c * d - n * side, s.y + n * d + c * side, STRIKE_R, STRIKE_DAMAGE);
    }
    if (s.t > 2.2) { s.over = true; s.rig.remove(); }
  }

  bang(p, x, y, reach, damage) {
    const g = this.game, by = this.who(p);
    g.weapons.blast(x, y, by, null);
    for (const z of [...this.coop.zombies]) {
      if (!z.dead && !z.under && Math.hypot(z.x - x, z.y - y) < reach + z.r) g.damage(z, damage, by);
    }
  }

  // ------------------------------------------------------------------ the bus

  drive(p, r, pad, dt) {
    const g = this.game, f = g.map.tank, { water } = g.map;
    if (!r.bus) {
      if (r.wait > 0) return;
      const [x, y] = this.coop.spawnSpot(0), at = [...this.coop.at(this.coop.d + 4)], back = this.coop.at(this.coop.d), a = Math.atan2(at[1] - back[1], at[0] - back[0]);
      r.bus = { x, y, a, rx: x - Math.cos(a) * (FRONT + REAR), ry: y - Math.sin(a) * (FRONT + REAR), ra: a, v: 0, riders: 0, fuse: 0, beep: 0,
                front: new HalfRig(g.scene, true, this.looks.lpp), rear: new HalfRig(g.scene, false, this.looks.line), bellows: new BellowsRig(g.scene) };
      g.burst(x, y, 20, [160, 255, 190], 10, 0.5, 2);
      sound.honk();
    }
    const b = r.bus, [mx, my] = pad?.move || [0, 0], push = Math.min(1, Math.hypot(mx, my));
    if (push > 0.1) {
      const d = wrap(Math.atan2(-my, mx) - b.a);
      b.a += clamp(d, -BUS_TURN * dt, BUS_TURN * dt);
      b.v += (BUS_SPEED * push * Math.max(0.25, Math.cos(d)) - b.v) * Math.min(1, dt * 4);
    } else b.v *= Math.max(0, 1 - dt * 5);
    const dist = b.v * dt, steps = Math.max(1, Math.ceil(dist / 0.4));
    for (let k = 0; k < steps; k++) {
      const [x, y] = f.collideCircle(b.x + Math.cos(b.a) * dist / steps, b.y + Math.sin(b.a) * dist / steps, BUS_R);
      if (water.at(x, y) < BUS_R) { b.v = 0; break; }   // it stops at the bank
      b.x = x;
      b.y = y;
    }
    // the edge of the screen pushes it along; into a wall: back in the middle
    const [x0, y0, x1, y1] = this.coop.bounds(), m = BUS_R + 1, ex = clamp(b.x, x0 + m, x1 - m), ey = clamp(b.y, y0 + m, y1 - m);
    if (ex !== b.x || ey !== b.y) {
      const [x, y] = f.collideCircle(ex, ey, BUS_R);
      const lost = Math.hypot(x - ex, y - ey) > 1 || f.at(x, y) < BUS_R - 0.3 || water.at(x, y) < 0.5;
      const [sx, sy] = lost ? this.coop.spawnSpot(0) : [x, y];
      if (lost) { b.rx += sx - b.x; b.ry += sy - b.y; }
      b.x = sx;
      b.y = sy;
    }
    // the rear half follows the joint
    const hx = b.x - Math.cos(b.a) * FRONT, hy = b.y - Math.sin(b.a) * FRONT;
    b.ra = b.a + clamp(wrap(Math.atan2(hy - b.ry, hx - b.rx) - b.a), -BEND, BEND);
    b.rx = hx - Math.cos(b.ra) * REAR;
    b.ry = hy - Math.sin(b.ra) * REAR;
    if (b.fuse > 0) {
      b.fuse -= dt;
      if ((b.beep -= dt) <= 0) { b.beep = 0.08 + 0.35 * Math.max(0, b.fuse) / BUS_FUSE; b.lit = !b.lit; if (b.lit) sound.tick(); }
      if (b.fuse <= 0) return this.blow(p, r);
    } else this.pickUp(p, b);
    for (const k of ['front', 'rear']) b[k].flash(!!b.lit);
    this.place(b, hx, hy);
  }

  pickUp(p, b) {
    const c = Math.cos(b.a), s = Math.sin(b.a), spots = [[b.x + c * 2, b.y + s * 2], [b.x - c, b.y - s], [b.rx, b.ry]];
    for (const z of this.coop.zombies) {
      if (z.kind !== 'zombie' || z.dead || z.rider || z.held || z.air || !spots.some(([x, y]) => Math.hypot(z.x - x, z.y - y) < BUS_PICK + z.r)) continue;
      z.dead = true;
      b.riders++;
      p.label = { text: `🚌 ${b.riders}/${BUS_FULL}`, time: this.game.time };
      this.game.burst(z.x, z.y, 10, [160, 255, 190], 7, 0.4, 1.4);
      this.game.pad(p)?.rumble(0.3, 0.3, 100);
      sound.doors();
      if (b.riders < BUS_FULL) continue;
      b.fuse = BUS_FUSE;
      sound.honk();
      return;
    }
  }

  // with everybody on board, and the monsters around it
  blow(p, r) {
    const { x, y, rx, ry, riders } = r.bus, g = this.game;
    this.rest(r);
    r.wait = BUS_WAIT;
    this.coop.kills += riders;
    p.score += riders;
    this.bang(p, x, y, BUS_BLAST, BUS_DAMAGE);
    this.bang(p, rx, ry, BUS_BLAST, 0);
    g.burst(x, y, 60, [255, 150, 50], 30, 0.9, 4.5);
    g.burst(rx, ry, 40, [90, 200, 110], 22, 0.9, 2.5);
    g.cam.shake = Math.max(g.cam.shake || 0, 0.5);
    g.pad(p)?.rumble(1, 1, 400);
    sound.collapse();
  }

  place(b, hx, hy) {
    const up = (x, y) => this.game.destruction.heightAt(x, y);
    for (const [rig, x, y, a] of [[b.front, b.x, b.y, b.a], [b.rear, b.rx, b.ry, b.ra]]) {
      rig.root.position.set(x, y, up(x, y));
      rig.root.rotation.z = a;
    }
    const turn = wrap(b.a - b.ra), n = b.bellows.ribs.length;
    b.bellows.root.position.set(hx, hy, up(hx, hy));
    b.bellows.ribs.forEach((rib, k) => {
      const u = k / (n - 1) * 2 - 1, a = u > 0 ? b.a : b.ra;   // -1 at the rear half, 1 at the front one
      rib.position.set(Math.cos(a) * u * 0.55, Math.sin(a) * u * 0.55, 1.4);
      rib.rotation.z = b.ra + turn * (u + 1) / 2;
    });
  }

  // the planes high over the strip (Game.frame, once the camera has moved)
  sync() {
    const { position: eye } = this.game.camera, z = Math.min(JET_UP, eye.z * 0.5), k = 1 - z / eye.z;
    for (const s of this.strikes) {
      const d = s.from + s.t * JET_SPEED, x = s.x + Math.cos(s.a) * d, y = s.y + Math.sin(s.a) * d;
      s.rig.root.position.set(eye.x + (x - eye.x) * k, eye.y + (y - eye.y) * k, z);
      s.rig.root.scale.setScalar(k * 1.9);
      s.rig.root.rotation.z = s.a;
      s.rig.prop.rotation.x = s.t * 31;
    }
  }

  // what the player's chip says instead of "izpadel"
  status(p) {
    const r = this.of(p);
    if (!r) return 'izpadel';
    if (r.kind === 'beast') return r.z ? `👹 ${BEAST_NAMES[r.z.kind]} ${r.z.hp}` : r.wait ? `👹 ${Math.ceil(r.wait)} s` : '👹 čaka pošast';
    const left = `${Math.ceil(r.wait)} s`;
    if (r.kind === 'strike') return r.wait ? `✈️ ${left}` : '✈️ NAPAD!';
    return r.bus ? (r.bus.fuse > 0 ? '🚌 BUM!' : `🚌 ${r.bus.riders}/${BUS_FULL}`) : `🚌 ${left}`;
  }

  // how it works, for a few seconds after somebody has got it: [player, kind]
  news() {
    for (const p of this.game.players) {
      const r = this.of(p);
      if (r && this.game.time - r.since < 8) return [p, r.kind];
    }
    return null;
  }
}
