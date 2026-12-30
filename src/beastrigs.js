// The looks of the monsters in beasts.js, built as those in monsters.js are (`Rig`): facing +x, seen from above.
import * as THREE from '../vendor/three.module.js';
import { Rig, part, pivot, BALL, CONE, CLOD } from './rig.js';

// ------------------------------------------------------------------ mosquito

const MOSQUITO_SCALE = 1.25;
const WING = new THREE.CircleGeometry(1, 16);
const STING = new THREE.CylinderGeometry(0.035, 0.012, 1, 6).rotateZ(-Math.PI / 2).translate(0.5, 0, 0);   // along x

export class MosquitoRig extends Rig {
  constructor(scene) {
    super(scene);
    const dark = this.look('#3a3530', { grain: 0.3 }), pale = this.look('#d9d2c2', { grain: 0.2 }), black = this.look('#17130f', { gloss: 0.5 });
    const eye = this.look('#d3141c', { gloss: 1 }), blood = this.look('#c0101c', { gloss: 0.8 });
    this.root.scale.setScalar(MOSQUITO_SCALE);
    const b = this.body = pivot(this.root, 0, 0, 0);
    part(b, BALL, dark, [0, 0, 0.1], [0.5, 0.4, 0.42]);   // hunched chest
    part(b, BALL, dark, [0.52, 0, 0], [0.24, 0.24, 0.22]);
    for (const s of [-1, 1]) {
      part(b, BALL, eye, [0.62, s * 0.18, 0.08], [0.17, 0.16, 0.18]);
      part(b, BALL, black, [0.95, s * 0.2, 0.06], [0.3, 0.025, 0.025]).rotation.z = s * 0.4;   // feelers
    }
    // the belly, which fills with blood
    this.belly = pivot(b, -0.35, 0, 0.05);
    this.belly.rotation.y = -0.25;
    for (let i = 0; i < 5; i++) part(this.belly, BALL, i % 2 ? pale : dark, [-0.25 - i * 0.3, 0, 0], [0.24, 0.25 - i * 0.025, 0.24 - i * 0.025]);
    this.full = part(this.belly, BALL, blood, [-0.75, 0, 0.03], [0.1, 0.1, 0.1]);
    // six long legs, bent up and down again
    this.legs = [];
    for (const s of [-1, 1]) {
      for (const [i, a] of [0.55, 1.45, 2.35].entries()) {
        const leg = pivot(b, 0.2 - i * 0.2, s * 0.25, 0);
        leg.rotation.z = s * a;
        part(leg, BALL, black, [0.42, 0, 0.3], [0.5, 0.045, 0.045]).rotation.y = -0.65;
        part(leg, BALL, black, [1.15, 0, 0.12], [0.62, 0.035, 0.035]).rotation.y = 0.85;
        this.legs.push(leg);
      }
    }
    this.sting = part(b, STING, black, [0.7, 0, -0.02], [1.1, 1, 1]);
    this.bake('mosquito', [this.full, this.sting]);
    this.film = new THREE.MeshBasicMaterial({ color: 0xdfeaf2, transparent: true, opacity: 0.4, depthWrite: false, side: THREE.DoubleSide });
    this.wings = [-1, 1].map(s => {
      const hinge = pivot(b, 0, s * 0.18, 0.45), wing = new THREE.Mesh(WING, this.film);
      wing.position.set(-0.45, s * 1.0, 0);
      wing.scale.set(0.42, 1.05, 1);
      wing.rotation.z = -s * 0.45;
      wing.renderOrder = 7;
      hinge.add(wing);
      return hinge;
    });
  }

  // z: how high; full: 0-1, how much blood is in it; sits: 1 on a turret, its sting in
  update(x, y, z, angle, time, full, sits, flash) {
    this.root.position.set(x, y, z);
    this.root.rotation.z = angle;
    this.body.rotation.y = 0.45 * sits + 0.06 * Math.sin(time * 5);
    this.wings.forEach((w, i) => { w.rotation.x = (i ? 1 : -1) * (sits > 0.5 ? 0.15 + 0.06 * Math.sin(time * 9) : 0.75 * Math.sin(time * 95)); });
    const s = 0.12 + 0.48 * full;
    this.full.scale.set(s * 1.35, s, s * (1 + 0.05 * Math.sin(time * 8)));
    this.legs.forEach((l, i) => { l.rotation.y = sits > 0.5 ? 0 : 0.35 + 0.12 * Math.sin(time * 6 + i); });
    this.flash(flash);
  }

  remove() {
    super.remove();
    this.film.dispose();
  }
}

// ------------------------------------------------------------------ yeti

const YETI_SCALE = 2.6;
const SHOULDER = [0.1, 0.62, 1.5], ARM = 0.95;   // unscaled; ARM: shoulder to the middle of the fist

export class YetiRig extends Rig {
  constructor(scene) {
    super(scene);
    const fur = this.look('#eef4f8', { grain: 0.5 }), shade = this.look('#b9cbd8', { grain: 0.5 }), skin = this.look('#5d7f9c', { grain: 0.2, gloss: 0.2 });
    const eye = this.look('#ffd21f', { gloss: 1 }), black = this.look('#10151a', { gloss: 0.6 }), tooth = this.look('#fffbe8', { gloss: 0.4 });
    const horn = this.look('#7a6a55', { gloss: 0.4 });
    this.root.scale.setScalar(YETI_SCALE);
    const b = this.body = pivot(this.root, 0, 0, 0);
    this.legs = [-1, 1].map(s => {
      const leg = pivot(b, 0, s * 0.3, 0.8);
      part(leg, BALL, shade, [0, 0, -0.3], [0.26, 0.24, 0.42]);
      part(leg, BALL, skin, [0.16, 0, -0.72], [0.34, 0.2, 0.1]);
      for (const k of [-1, 0, 1]) part(leg, CONE, horn, [0.42, k * 0.11, -0.72], [0.05, 0.05, 0.14]).rotation.y = Math.PI / 2;
      return leg;
    });
    part(b, BALL, fur, [0, 0, 1.0], [0.52, 0.58, 0.5]);
    part(b, BALL, fur, [-0.05, 0, 1.45], [0.55, 0.74, 0.46]);   // great shoulders
    part(b, BALL, skin, [0.4, 0, 1.3], [0.16, 0.34, 0.3]);       // bare chest
    // shaggy: tufts all over the back and shoulders
    for (let i = 0; i < 34; i++) {
      const a = i * 2.4, r = 0.18 + 0.5 * ((i * 0.618) % 1), x = -0.12 + Math.cos(a) * r * 0.75, y = Math.sin(a) * r * 1.05;
      const tuft = part(b, CONE, i % 3 ? fur : shade, [x, y, 1.62 - r * 0.45], [0.13, 0.13, 0.36]);
      tuft.rotation.set(-y * 1.5, -1.0 + x * 0.6, 0);
    }
    this.arms = [-1, 1].map(s => {
      const arm = pivot(b, SHOULDER[0], s * SHOULDER[1], SHOULDER[2]);
      part(arm, BALL, fur, [0, 0, 0], [0.29, 0.28, 0.27]);
      part(arm, BALL, fur, [0, 0, -0.4], [0.22, 0.22, 0.42]);
      for (const k of [0, 1, 2]) part(arm, CONE, shade, [-0.1, s * 0.06, -0.25 - k * 0.2], [0.13, 0.13, 0.32]).rotation.y = -2.4;
      part(arm, BALL, skin, [0, 0, -ARM], [0.19, 0.18, 0.19]);
      for (const k of [-1, 0, 1]) part(arm, CONE, horn, [0.1, k * 0.09, -ARM - 0.1], [0.045, 0.045, 0.2]).rotation.x = Math.PI;
      return arm;
    });
    const h = this.head = pivot(b, 0.38, 0, 1.82);
    part(h, BALL, fur, [-0.06, 0, 0.02], [0.34, 0.33, 0.33]);
    part(h, BALL, skin, [0.14, 0, -0.02], [0.2, 0.24, 0.23]);
    part(h, BALL, black, [0.29, 0, -0.12], [0.08, 0.15, 0.08]);
    part(h, BALL, black, [0.33, 0, 0.02], [0.05, 0.07, 0.04]);
    for (const s of [-1, 1]) {
      part(h, BALL, eye, [0.27, s * 0.11, 0.12], [0.07, 0.07, 0.07]);
      part(h, BALL, black, [0.33, s * 0.11, 0.14], [0.03, 0.03, 0.035]);
      part(h, BALL, fur, [0.2, s * 0.13, 0.23], [0.13, 0.13, 0.05]).rotation.x = s * 0.5;   // scowling
      part(h, CONE, tooth, [0.35, s * 0.08, -0.13], [0.03, 0.03, 0.14]);
      const hr = part(h, CONE, horn, [-0.04, s * 0.27, 0.16], [0.09, 0.09, 0.4]);
      hr.rotation.x = -s * 0.9;
    }
    part(h, CONE, fur, [-0.08, 0, 0.26], [0.17, 0.17, 0.32]).rotation.y = -0.6;
    this.bake('yeti');
  }

  // arms: 0 hanging, 1 over its head, less than 0 slammed down ahead. Returns where its fists are: [x, y, z]
  update(x, y, angle, walk, time, arms, flash) {
    this.root.position.set(x, y, 0);
    this.root.rotation.z = angle;
    const step = Math.sin(walk), up = Math.max(0, Math.min(1, arms));
    this.body.position.z = 0.07 * Math.abs(Math.cos(walk));
    this.body.rotation.set(0.09 * step, 0.18 - 0.25 * up, 0);
    this.legs.forEach((l, i) => { l.rotation.y = (i ? 1 : -1) * 0.6 * step * (1 - 0.5 * up); });
    const lift = -0.35 - 2.45 * arms;
    this.arms.forEach((a, i) => a.rotation.set((i ? -1 : 1) * (0.3 * up - 0.12), lift + (1 - up) * 0.45 * (i ? step : -step), 0));
    this.head.rotation.set(0, 0.1 - 0.2 * up, 0.12 * Math.sin(time * 1.7));
    this.flash(flash);
    const k = YETI_SCALE, fx = (SHOULDER[0] - Math.sin(lift) * ARM) * k;
    return [x + Math.cos(angle) * fx, y + Math.sin(angle) * fx, (SHOULDER[2] - Math.cos(lift) * ARM) * k];
  }
}

// ------------------------------------------------------------------ snake

export const SNAKE_SEGS = 40, SNAKE_GAP = 0.36;   // metres from one ball of its body to the next

export class SnakeRig extends Rig {
  constructor(scene) {
    super(scene);
    const green = this.look('#5f9a2c', { grain: 0.35, gloss: 0.35 }), dark = this.look('#24401a', { grain: 0.35, gloss: 0.35 });
    const gold = this.look('#e3c229', { grain: 0.2, gloss: 0.4 }), eye = this.look('#ff3a12', { gloss: 1 }), black = this.look('#0d0a08', { gloss: 0.6 });
    const pink = this.look('#ff4f78', { gloss: 0.4 });
    // from the neck back: a pattern of dark saddles edged with gold, thin at the tail
    this.segs = Array.from({ length: SNAKE_SEGS }, (_, i) => {
      const u = i / (SNAKE_SEGS - 1), r = 0.2 + 0.42 * Math.sin(Math.PI * Math.min(1, 0.32 + u * 0.68) ** 1.1);
      return part(this.root, BALL, i % 5 < 2 ? dark : i % 5 === 3 ? green : gold, [0, 0, 0], [r * 1.05, r, r * 0.9]);
    });
    const h = this.head = pivot(this.root, 0, 0, 0);
    part(h, BALL, green, [0.25, 0, 0], [0.75, 0.56, 0.36]);
    part(h, BALL, dark, [0.1, 0, 0.16], [0.5, 0.3, 0.24]);
    part(h, BALL, gold, [0.75, 0, -0.03], [0.35, 0.36, 0.24]);
    for (const s of [-1, 1]) {
      part(h, BALL, eye, [0.5, s * 0.34, 0.22], [0.15, 0.13, 0.14]);
      part(h, BALL, black, [0.56, s * 0.37, 0.3], [0.1, 0.03, 0.09]);
      part(h, BALL, black, [1.04, s * 0.1, 0.08], [0.03, 0.03, 0.03]);
    }
    this.tongue = pivot(h, 1.05, 0, -0.03);
    part(this.tongue, BALL, pink, [0.3, 0, 0], [0.35, 0.04, 0.02]);
    for (const s of [-1, 1]) part(this.tongue, BALL, pink, [0.72, s * 0.09, 0], [0.16, 0.03, 0.02]).rotation.z = s * 0.6;
    this.bake('snake', this.segs);
  }

  // line: where each part of its body is, [x, y, z] from the neck back; head: [x, y, z, angle]
  update(line, [x, y, z, angle], time, flash) {
    this.root.position.set(0, 0, 0);   // (its parts are placed in the world themselves; taunts.js lifts the root)
    line.forEach(([px, py, pz], i) => {
      const s = this.segs[i], [qx, qy] = line[i - 1] || [x, y];
      s.position.set(px, py, pz);
      s.rotation.z = Math.atan2(qy - py, qx - px);
    });
    this.head.position.set(x, y, z);
    this.head.rotation.z = angle;
    const flick = Math.max(0, Math.sin(time * 5)) * Math.max(0, Math.sin(time * 1.3 + 0.6));
    this.tongue.scale.set(0.05 + flick, 1 + 0.5 * Math.sin(time * 40) * flick, 1);
    this.flash(flash);
  }
}

// ------------------------------------------------------------------ dung beetle and its ball

const BEETLE_SCALE = 1.75;

export class BeetleRig extends Rig {
  constructor(scene) {
    super(scene);
    const shell = this.look('#1d2b52', { gloss: 0.9 }), side = this.look('#14204a', { gloss: 0.8 }), black = this.look('#12121a', { gloss: 0.7 });
    const leg = this.look('#241c1a', { gloss: 0.5 }), eye = this.look('#ff9a1f', { gloss: 1 }), green = this.look('#2f7f6a', { gloss: 1 });
    this.root.scale.setScalar(BEETLE_SCALE);
    const b = this.body = pivot(this.root, 0, 0, 0.62);
    part(b, BALL, black, [-0.2, 0, -0.1], [1.15, 0.85, 0.38]);
    for (const s of [-1, 1]) {   // wing cases, with ridges
      part(b, BALL, shell, [-0.42, s * 0.33, 0.08], [1.0, 0.56, 0.5]);
      for (const k of [0.2, 0.45, 0.68]) part(b, BALL, side, [-0.42, s * k, 0.44 - k * 0.3], [0.78, 0.035, 0.12]);
    }
    part(b, BALL, green, [0.62, 0, 0.1], [0.45, 0.72, 0.42]);
    const h = this.head = pivot(b, 1.02, 0, 0.0);
    part(h, BALL, black, [0.1, 0, 0], [0.34, 0.46, 0.2]);
    for (let i = -2; i <= 2; i++) part(h, CONE, black, [0.3 - Math.abs(i) * 0.05, i * 0.15, 0], [0.07, 0.07, 0.24]).rotation.y = Math.PI / 2;   // its shovel
    part(h, CONE, side, [0.02, 0, 0.12], [0.1, 0.1, 0.62]).rotation.y = -0.35;
    for (const s of [-1, 1]) part(h, BALL, eye, [0.08, s * 0.33, 0.14], [0.1, 0.09, 0.09]);
    this.legs = [];
    for (const s of [-1, 1]) {
      for (const [i, a] of [0.6, 1.6, 2.4].entries()) {
        const l = pivot(b, 0.5 - i * 0.5, s * 0.6, -0.1);
        l.rotation.z = s * a;
        part(l, BALL, leg, [0.35, 0, 0.08], [0.42, 0.11, 0.1]).rotation.y = -0.35;
        part(l, BALL, leg, [0.85, 0, -0.1], [0.4, 0.07, 0.07]).rotation.y = 0.75;
        l.base = s * a;
        this.legs.push(l);
      }
    }
    this.bake('beetle');
  }

  // push: 1 leaning on its ball
  update(x, y, angle, walk, push, flash) {
    this.root.position.set(x, y, 0);
    this.root.rotation.z = angle;
    this.body.rotation.y = -0.16 * push + 0.03 * Math.sin(walk * 2);
    this.legs.forEach((l, i) => { l.rotation.z = l.base + 0.35 * Math.sin(walk + i * 2.1); });
    this.flash(flash);
  }
}

export class DungRig extends Rig {
  constructor(scene) {
    super(scene);
    const brown = this.look('#6b4522', { grain: 0.7 }), dark = this.look('#452a12', { grain: 0.7 }), straw = this.look('#c2a04e', { grain: 0.3 });
    const b = this.ball = pivot(this.root, 0, 0, 0);
    part(b, BALL, brown, [0, 0, 0], [0.94, 0.94, 0.94]);
    for (let i = 0; i < 40; i++) {   // lumps and straws all round
      const z = 1 - 2 * (i + 0.5) / 40, r = Math.sqrt(1 - z * z), a = i * 2.4, at = [Math.cos(a) * r * 0.85, Math.sin(a) * r * 0.85, z * 0.85];
      if (i % 5) part(b, CLOD, i % 2 ? dark : brown, at, [0.26, 0.24, 0.22]);
      else part(b, BALL, straw, at.map(v => v * 1.12), [0.3, 0.03, 0.03]).rotation.set(a, z, a);
    }
    this.bake('dung');
  }

  // rolled on by (dx, dy) metres
  update(x, y, z, r, dx, dy) {
    this.root.position.set(x, y, z + r);
    this.root.scale.setScalar(r);
    const d = Math.hypot(dx, dy);
    if (d > 0) this.ball.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(-dy / d, dx / d, 0), d / r));
  }
}
