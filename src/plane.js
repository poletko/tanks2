// The propeller plane won with an achievement (achievements.js: 200 buildings): called in with the special button, flown by its player
// for FLIGHT seconds while their tank stands still. It flies over whatever the shared camera shows and turns back at the edge (agreed with
// the user). A flight's (x, y) is the spot on the ground seen under it, so bombs and bullets land where they look like landing.
import * as THREE from '../vendor/three.module.js';
import { Rig, part, pivot, BALL, BOX } from './rig.js';
import { sound } from './audio.js';
import { Z } from './world.js';

export const FLIGHT = 15;      // seconds (the user's wish, as are the three bombs)
export const BOMBS = 3;
const SPEED = 30;              // m/s
const TURN = 2.6;              // rad/s
const EDGE = 9;                // metres from the edge of the screen it turns back
const BOMB_FALL = 0.7;         // seconds
const GUN_RANGE = 26;          // metres ahead on the ground
const GUN_WIDTH = 1.8;         // either side of straight ahead, besides the target's own size
const GUN_TICK = 0.3;          // seconds between hits
const TRACER_TICK = 0.08;
const SCALE = 1.25;
const HIGH = 90;               // drawn this high, over every roof, but at most this share of the way up to the camera
const HIGH_SHARE = 0.55;
const LAYER = 11;

const TUBE = new THREE.CylinderGeometry(1, 1, 1, 12).rotateZ(-Math.PI / 2);        // along x, 1 long
const NOSE = new THREE.CylinderGeometry(0.62, 1, 1, 12).rotateZ(-Math.PI / 2);     // narrower at the front
const TAIL = new THREE.CylinderGeometry(1, 0.3, 1, 12).rotateZ(-Math.PI / 2);      // narrower at the back

const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
const toward = (a, b, step) => a + Math.max(-step, Math.min(step, wrap(b - a)));

// a little fighter in its player's colour, nose along x
export class PlaneRig extends Rig {
  constructor(scene, color) {
    super(scene);
    const paint = (k, add = 0) => this.look('#ffffff', { grain: 0.05, gloss: 0.2, coat: [k, add / 255, 0] });
    const main = paint(1), light = paint(1.1, 60), dark = paint(0.5), steel = this.look('#4a4a52', { gloss: 0.5 }), black = this.look('#1b1b1f');
    const glass = this.look('#9fdcff', { gloss: 0.9 }), white = this.look('#f4f1e8', { gloss: 0.2 }), yellow = this.look('#ffd23a', { gloss: 0.4 });
    const r = this.root;
    part(r, TUBE, main, [0.3, 0, 0], [2.4, 0.55, 0.55]);
    part(r, NOSE, dark, [1.95, 0, 0], [0.9, 0.56, 0.56]);
    part(r, TAIL, main, [-2.0, 0, 0], [2.2, 0.55, 0.55]);
    part(r, BOX, main, [0.55, 0, -0.22], [1.5, 7.6, 0.14]);
    part(r, BOX, light, [1.22, 0, -0.2], [0.18, 7.6, 0.14]);
    for (const s of [-1, 1]) {
      part(r, BOX, white, [0.5, s * 3.1, -0.12], [1.35, 0.5, 0.06]);
      part(r, BOX, dark, [0.5, s * 2.5, -0.12], [1.35, 0.3, 0.06]);
      part(r, TUBE, black, [1.5, s * 1.5, -0.16], [0.9, 0.09, 0.09]);   // the machine guns
    }
    part(r, BOX, main, [-2.75, 0, 0.08], [0.8, 2.7, 0.1]);
    part(r, BOX, light, [-2.85, 0, 0.55], [0.75, 0.12, 1.0]);
    part(r, BALL, glass, [0.25, 0, 0.45], [0.75, 0.36, 0.4]);
    const prop = this.prop = pivot(r, 2.45, 0, 0);
    part(prop, BALL, yellow, [0.05, 0, 0], [0.32, 0.24, 0.24]);
    part(prop, BOX, steel, [0, 0, 0], [0.07, 3.0, 0.2]);
    part(prop, BOX, steel, [0, 0, 0], [0.07, 0.2, 3.0]);
    this.bake('plane');
    this.material.uniforms.paint.value.set(...color.map(v => v / 255));
  }
}

export function shadowTexture() {
  const c = document.createElement('canvas'), g = c.getContext('2d');
  c.width = c.height = 64;
  g.fillStyle = '#000';
  g.fillRect(8, 28, 48, 8);
  g.fillRect(34, 2, 11, 60);
  g.fillRect(10, 21, 7, 22);
  return new THREE.CanvasTexture(c);
}

const flat = (w, h, opts) => {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, depthTest: false, ...opts }));
  m.renderOrder = LAYER;
  return m;
};
const drop = m => { m.removeFromParent(); m.geometry.dispose(); m.material.dispose(); };

export class Planes {
  constructor(game) {
    this.game = game;
    this.flights = [];
    this.bombs = [];
    this.shade = shadowTexture();
  }

  // the part of the ground on screen
  view() {
    const { cam } = this.game, [hw, hh] = this.game.halfView(cam.view);
    return [cam.x - hw, cam.y - hh, cam.x + hw, cam.y + hh];
  }

  // tank t's player takes off, from the edge of the screen nearest the tank; false when not now
  call(t) {
    const g = this.game;
    if (t.flight || t.carried || t.fly || t.sinking || t.housed || !t.alive || !g.running() || (g.mode === 'castle' && g.castle.state !== 'wave')) return false;
    const [x0, y0, x1, y1] = this.view(), [tx, ty] = g.weapons.spot(t);
    const [, x, y, a] = [[tx - x0, x0, ty, 0], [x1 - tx, x1, ty, Math.PI], [ty - y0, tx, y0, Math.PI / 2], [y1 - ty, tx, y1, -Math.PI / 2]].sort((p, q) => p[0] - q[0])[0];
    const color = t.player.color, sign = new THREE.Group();
    const f = t.flight = { t, x, y, a, bank: 0, left: FLIGHT, bombs: BOMBS, tick: 0, tracer: 0, hum: 0, fresh: true, rig: new PlaneRig(g.scene, color), sign,
                           shadow: flat(8.5, 8.5, { map: this.shade, opacity: 0.3 }) };
    // how much time and how many bombs are left, over the plane
    sign.add(flat(7, 1.1, { color: 0x14161a, opacity: 0.8 }));
    f.bar = flat(6.6, 0.7, { color: new THREE.Color(...color.map(v => Math.min(1, v / 255 + 0.2))) });
    f.dots = Array.from({ length: BOMBS }, (_, i) => flat(1.1, 1.1, { color: 0xffd23a }));
    f.dots.forEach((d, i) => d.position.set((i - (BOMBS - 1) / 2) * 1.6, 1.5, 0));
    sign.add(f.bar, ...f.dots);
    g.scene.add(sign, f.shadow);
    this.flights.push(f);
    this.sync();
    return true;
  }

  update(dt) {
    const g = this.game;
    for (const f of this.flights) {
      const { t } = f, pad = g.pad(t.player), desk = !!t.player.desk && pad?.kind === 'pad';
      f.left -= dt;
      if (f.left <= 0 || !t.alive || t.sinking || !g.running() || !g.players.includes(t.player)) { this.end(f); continue; }
      const [x0, y0, x1, y1] = this.view(), was = f.a, [mx, my] = !pad ? [0, 0] : desk ? pad.stick : pad.move;
      const c = Math.cos(f.a), s = Math.sin(f.a);
      const out = (f.x < x0 + EDGE && c < 0.2) || (f.x > x1 - EDGE && c > -0.2) || (f.y < y0 + EDGE && s < 0.2) || (f.y > y1 - EDGE && s > -0.2);
      if (out) f.a = toward(f.a, Math.atan2((y0 + y1) / 2 - f.y, (x0 + x1) / 2 - f.x), TURN * 1.5 * dt);
      else if (mx || my) f.a = toward(f.a, Math.atan2(-my, mx), TURN * dt);
      f.x = Math.min(x1, Math.max(x0, f.x + Math.cos(f.a) * SPEED * dt));
      f.y = Math.min(y1, Math.max(y0, f.y + Math.sin(f.a) * SPEED * dt));
      f.bank += (Math.max(-1, Math.min(1, wrap(f.a - was) / (TURN * dt || 1))) * 0.6 - f.bank) * Math.min(1, dt * 6);
      if ((f.hum -= dt) <= 0) { f.hum = 0.22; sound.propeller(); }
      if (pad?.pressed.has('special') && !f.fresh) this.bomb(f);   // (not with the press that called it)
      f.fresh = false;
      f.tick -= dt;
      f.tracer -= dt;
      if (pad?.held.has(desk ? 'shoot' : 'fire')) this.shoot(f);
    }
    this.flights = this.flights.filter(f => !f.over);
    for (const b of this.bombs) {
      if ((b.left -= dt) > 0) continue;
      g.weapons.blast(b.x, b.y, b.owner, null);
      drop(b.mesh);
    }
    this.bombs = this.bombs.filter(b => b.left > 0);
  }

  bomb(f) {
    if (!f.bombs) { sound.wall(); return; }
    f.bombs--;
    const mesh = flat(2.6, 1.2, { color: 0x1d2020 });
    mesh.rotation.z = f.a;
    this.game.scene.add(mesh);
    this.bombs.push({ x: f.x, y: f.y, left: BOMB_FALL, owner: f.t, mesh });
    sound.whistle();
    this.game.pad(f.t.player)?.rumble(0.3, 0.3, 120);
  }

  // machine guns: the nearest enemy in a strip straight ahead
  shoot(f) {
    const g = this.game, c = Math.cos(f.a), s = Math.sin(f.a);
    if (f.tracer <= 0) {
      f.tracer = TRACER_TICK;
      const d = 5 + Math.random() * (GUN_RANGE - 5), side = (Math.random() - 0.5) * GUN_WIDTH * 2;
      for (const w of [-1.9, 1.9]) g.burst(f.x + c * 3 - s * w, f.y + s * 3 + c * w, 1, [255, 220, 130], 3, 0.12, 1.5);
      g.burst(f.x + c * d - s * side, f.y + s * d + c * side, 2, [255, 200, 110], 6, 0.2, 1);
      sound.gun();
    }
    if (f.tick > 0) return;
    let best = null, bestD = GUN_RANGE;
    for (const o of g.weapons.foes(f.t)) {
      if (o.housed || o.falling) continue;
      const dx = o.x - f.x, dy = o.y - f.y, along = dx * c + dy * s;
      if (along > 0 && along < bestD && Math.abs(dy * c - dx * s) < GUN_WIDTH + o.r) { best = o; bestD = along; }
    }
    if (!best) return;
    f.tick = GUN_TICK;
    g.damage(best, 1, f.t);
  }

  end(f) {
    f.over = true;
    f.t.flight = null;
    f.rig.remove();
    for (const m of [...f.sign.children, f.shadow]) drop(m);
    f.sign.removeFromParent();
  }

  // everything where the camera sees it over its spot on the ground (Game.frame, once the camera has moved)
  sync() {
    const { position: eye } = this.game.camera, z = Math.min(HIGH, eye.z * HIGH_SHARE);
    const put = (o, x, y, up, size = 1) => {
      const k = 1 - up / eye.z;
      o.position.set(eye.x + (x - eye.x) * k, eye.y + (y - eye.y) * k, up);
      o.scale.setScalar(k * size);
    };
    for (const f of this.flights) {
      put(f.rig.root, f.x, f.y, z, SCALE);
      f.rig.root.rotation.set(0, 0, 0);
      f.rig.root.rotateZ(f.a);
      f.rig.root.rotateX(-f.bank);
      f.rig.prop.rotation.x = f.left * 31;
      put(f.sign, f.x, f.y + 7, z);
      const k = Math.max(0.001, f.left / FLIGHT);
      f.bar.scale.x = k;
      f.bar.position.x = -3.3 * (1 - k);
      f.dots.forEach((d, i) => { d.visible = i < f.bombs; });
      f.shadow.position.set(f.x + 4, f.y - 4, Z.fx);
      f.shadow.rotation.z = f.a;
    }
    for (const b of this.bombs) put(b.mesh, b.x, b.y, z * Math.max(0, b.left / BOMB_FALL), 0.6 + 0.8 * Math.max(0, b.left / BOMB_FALL));
  }

  clear() {
    for (const f of this.flights) this.end(f);
    for (const b of this.bombs) drop(b.mesh);
    this.flights = [];
    this.bombs = [];
  }
}
