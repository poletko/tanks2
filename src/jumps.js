// Jumps over the water (Piran's harbour mouth; maps.js `jumps`): a ramp on either bank, usable both ways. A tank driving up
// one towards the water takes off at its lip. At `need` of full speed or more it lands just past the other bank's edge;
// slower, it comes down that much shorter, in the water. (The jumps on race tracks are stunts.js.) In the air it can't steer or fall in, only aim and fire.
import * as THREE from '../vendor/three.module.js';
import { sound } from './audio.js';
import { Rig, part, BOX } from './rig.js';

export const LENGTH = 7.5, WIDTH = 8.1, HEIGHT = 3;   // of a ramp, metres
const HEADING = 0.6;             // radians off straight ahead it may be driving
const LAND = 2.4;                // metres past the far edge it lands
const RISE = 2, ARC = 0.2;       // how high it flies: metres, and per metre of the jump
const MIN_SPEED = 13;            // m/s through the air at the least, so a slow tank doesn't hang there

// a ramp's model: its lip at (x, y), pointing along (ux, uy), `width` metres wide
export function rampRig(scene, x, y, ux, uy, width = WIDTH) {
  const rig = new Rig(scene), deck = rig.look('#c98a4b', { grain: 0.3 }), dark = rig.look('#8a5a30', { grain: 0.3 });
  const red = rig.look('#e0402f'), white = rig.look('#f4f0e6'), tilt = -Math.atan2(HEIGHT, LENGTH), n = 10;
  rig.root.position.set(x, y, 0);
  rig.root.rotation.z = Math.atan2(uy, ux);
  rig.root.scale.y = width / WIDTH;
  for (let k = 0; k < n; k++) {
    const u = (k + 0.5) / n;
    part(rig.root, BOX, k % 2 ? deck : dark, [-LENGTH * (1 - u), 0, HEIGHT * u], [LENGTH / n * 1.04, WIDTH, 0.16]).rotation.y = tilt;
    for (const s of [-1, 1]) {
      part(rig.root, BOX, k % 2 ? red : white, [-LENGTH * (1 - u), s * (WIDTH / 2 + 0.1), HEIGHT * u + 0.15], [LENGTH / n, 0.5, 0.5]).rotation.y = tilt;
    }
  }
  for (const s of [-1, 1]) {   // an arrow up it
    const a = part(rig.root, BOX, white, [-LENGTH * 0.42, s * 0.9, HEIGHT * 0.58 + 0.14], [3, 0.6, 0.05]);
    a.rotation.set(0, tilt, -s * 0.75);
  }
  rig.bake('ramp');
  return rig;
}

export class Jumps {
  constructor(game, list = []) {
    this.game = game;
    this.on = true;
    this.flown = 0;      // for the browser test
    this.ramps = [];
    for (const { from, to, need } of list) {
      const len = Math.hypot(to[0] - from[0], to[1] - from[1]), ux = (to[0] - from[0]) / len, uy = (to[1] - from[1]) / len;
      // where the water starts and ends along the line
      const wet = [];
      for (let d = 0; d <= len; d += 0.25) if (game.map.water.at(from[0] + ux * d, from[1] + uy * d) < 0) wet.push(d);
      if (!wet.length) continue;
      const near = wet[0] - 0.8, far = wet[wet.length - 1] + 0.8, at = d => [from[0] + ux * d, from[1] + uy * d];
      this.ramps.push(this.build(at(near), ux, uy, far - near, need), this.build(at(far), -ux, -uy, far - near, need));
    }
  }

  // a ramp whose lip is at (x, y), pointing along (ux, uy), across `gap` metres
  build([x, y], ux, uy, gap, need) {
    // no wider than the ground it stands on
    let w = WIDTH;
    for (let s = 1.5; s <= LENGTH; s += 1) {
      for (const side of [-1, 1]) {
        let o = 2.7;
        while (o < WIDTH / 2 && this.game.map.water.at(x - ux * s - uy * o * side, y - uy * s + ux * o * side) > 0) o += 0.15;
        w = Math.min(w, o * 2);
      }
    }
    return { x, y, ux, uy, gap, need, w, rig: rampRig(this.game.scene, x, y, ux, uy, w) };
  }

  show(on) {
    this.on = on;
    for (const r of this.ramps) r.rig.root.visible = on;
  }

  // tank t, driving at `speed` m/s, has just come to (t.x, t.y): off a ramp's lip into the air? top: full speed
  launch(t, speed, top) {
    if (!this.on || t.fly || t.z > 0) return false;
    for (const r of this.ramps) {
      const dx = t.x - r.x, dy = t.y - r.y, along = dx * r.ux + dy * r.uy, off = dx * r.uy - dy * r.ux;
      if (along < -0.5 || along > 1.2 || Math.abs(off) > r.w / 2 - 0.3) continue;
      const c = Math.cos(t.angle) * r.ux + Math.sin(t.angle) * r.uy;
      if (c < Math.cos(HEADING)) continue;
      const full = r.gap + LAND - along, share = Math.min(1, speed * c / (top * r.need));
      const dist = share >= 1 ? full : Math.max(1.8, r.gap * share * 0.9);
      // drawn in towards the ramp's middle line, so it comes down on the other ramp and not beside it
      const sx = -r.uy * -off, sy = r.ux * -off;
      t.fly = { from: [t.x, t.y], to: [t.x + r.ux * dist - sx * 0.75, t.y + r.uy * dist - sy * 0.75], u: 0,
                dur: dist / Math.max(MIN_SPEED, speed), arc: RISE + dist * ARC, speed,
                end: share >= 1 ? HEIGHT * (1 - LAND / LENGTH) : 0 };   // across, it comes down on the other ramp
      t.tread = 0;
      sound.whoosh();
      return true;
    }
    return false;
  }

  // on the ground: up or down a ramp (drawn higher)
  drive(t) {
    let lift = 0;
    if (this.on && t.alive && !t.sinking) {
      for (const r of this.ramps) {
        const dx = t.x - r.x, dy = t.y - r.y, s = dx * r.ux + dy * r.uy;
        if (s > -LENGTH && s < 0.3 && Math.abs(dy * r.ux - dx * r.uy) < r.w / 2) lift = Math.min(HEIGHT, HEIGHT * (1 + s / LENGTH));
      }
    }
    if (lift || t.banked) t.lift = lift;
    t.banked = lift > 0;
  }

  // the tanks in the air
  update(dt) {
    const g = this.game;
    for (const p of g.players) {
      const t = p.tank, f = t && t.fly;
      if (t && !f) this.drive(t);
      if (!f || f.stunt) continue;   // stunts.js flies those
      f.u = Math.min(1, f.u + dt / f.dur);
      t.x = f.from[0] + (f.to[0] - f.from[0]) * f.u;
      t.y = f.from[1] + (f.to[1] - f.from[1]) * f.u;
      t.lift = HEIGHT + (f.end - HEIGHT) * f.u + f.arc * Math.sin(Math.PI * f.u);
      t.speedNow = f.speed * 0.4;   // the engine drops off, treads in the air
      if (f.u < 1) continue;
      t.fly = null;
      t.lift = f.end;
      t.banked = f.end > 0;
      if (g.map.water.at(t.x, t.y) < 0) {
        g.fallIn(t);
        continue;
      }
      [t.x, t.y] = g.map.tank.collideCircle(t.x, t.y, g.tankR);
      t.safe = [t.x, t.y];
      this.flown++;
      g.deeds.did(p, 'harbour');
      g.burst(t.x, t.y, 16, [210, 195, 165], 8, 0.5, 2);
      g.cam.shake = Math.max(g.cam.shake || 0, 0.15);
      sound.thud();
      g.pad(p)?.rumble(0.7, 0.4, 160);
    }
  }
}
