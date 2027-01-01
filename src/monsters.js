// The other co-op monsters (coop.js keeps them in one list with the zombies, by `kind`): their looks, the
// spider's legs and the blood fountain. Everything faces +x, seen from above; bunny, sheep, dino and worm are 3D (`Rig`).
//   bunny:  a kamikaze rabbit with a bomb on its back; hops at a tank and goes off in a fountain of blood
//   sheep:  stands across a street; a tank too close sets it off, in a fountain of blood and wool
//   worm:   travels under the ground (a moving mound that leaves a trail), follows tanks that move and bursts up
//           under where it last felt one; up for a moment, hits hurt it twice as much
//   dino:   stalks the streets, roars and charges; running into a wall stuns it
//   spider: big, on long jointed legs that step over walls and up onto roofs
//   alien:  an octopus from space floating over roofs and the river; grabs a tank with a tentacle and squeezes it
//   santa:  a bad Santa: grabs a tank, lifts it over his head and throws it at the nearest house
//   hermit: an undead hermit in a white gown whose red eyes fire a laser where a tank was 2 s before
import * as THREE from '../vendor/three.module.js';
import { Rig, part, pivot, BALL, CONE, CLOD, UP_Z, BOX as BOXY } from './rig.js';

const canvas = size => {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  return [c, c.getContext('2d')];
};
const texture = c => {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
};

// ------------------------------------------------------------------ bunny

const BUNNY_SCALE = 1.5;
const FUSE = new THREE.TubeGeometry(new THREE.CatmullRomCurve3([[-0.6, 0.15, 1.88], [-0.75, 0.3, 2.15],
  [-1.0, 0.3, 2.2]].map(p => new THREE.Vector3(...p))), 6, 0.05, 5);

export class BunnyRig extends Rig {
  constructor(scene) {
    super(scene);
    const fur = this.look('#e9e2d8', { grain: 0.22 }), white = this.look('#ffffff', { grain: 0.12 });
    const grey = this.look('#b9aea2', { grain: 0.25 }), pink = this.look('#f08fa6'), red = this.look('#d8232a');
    const eye = this.look('#ff1a1a', { gloss: 1 }), dark = this.look('#2b2b33', { gloss: 0.9 });
    const strap = this.look('#7a4a22'), rope = this.look('#d8c08a');
    const spark = this.look('#ffd23a');
    this.root.scale.setScalar(BUNNY_SCALE);
    this.root.rotation.order = 'ZYX';
    const b = this.body = pivot(this.root, 0, 0, 0);
    part(b, BALL, fur, [-0.4, 0, 0.72], [0.88, 0.6, 0.56]);
    part(b, BALL, fur, [0.25, 0, 0.75], [0.5, 0.48, 0.5]);
    part(b, BALL, white, [-1.28, 0, 0.82], [0.3, 0.3, 0.3]);       // tail
    // hind legs (haunch, long foot) and front paws, swinging as it hops
    this.hind = [-1, 1].map(s => {
      const leg = pivot(b, -0.7, s * 0.5, 0.6);
      part(leg, BALL, grey, [0, 0, 0], [0.5, 0.27, 0.42]);
      part(leg, BALL, white, [0.12, s * 0.12, -0.42], [0.52, 0.16, 0.13]);
      return leg;
    });
    this.fore = [-1, 1].map(s => {
      const leg = pivot(b, 0.45, s * 0.34, 0.55);
      part(leg, BALL, white, [0.18, 0, -0.3], [0.32, 0.14, 0.16]);
      return leg;
    });
    // the bomb strapped to its back
    part(b, BALL, strap, [-0.45, 0, 0.76], [0.13, 0.64, 0.6]);
    part(b, BALL, dark, [-0.45, 0, 1.5], [0.45, 0.45, 0.45]);
    part(b, BALL, strap, [-0.45, 0, 1.52], [0.09, 0.475, 0.475]);
    part(b, FUSE, rope, [0, 0, 0]);
    this.star = part(b, CLOD, spark, [-1.05, 0.3, 2.2], [0.16, 0.16, 0.16]);
    // head: cheeks, nose, angry red eyes under brows, headband with flying ends, buck teeth
    const h = this.head = pivot(b, 0.72, 0, 1.15);
    part(h, BALL, fur, [0, 0, 0], [0.48, 0.42, 0.4]);
    for (const s of [-1, 1]) {
      part(h, BALL, white, [0.36, s * 0.14, -0.06], [0.2, 0.18, 0.17]);
      part(h, BALL, eye, [0.25, s * 0.26, 0.2], [0.12, 0.11, 0.12]);
      part(h, BALL, dark, [0.33, s * 0.27, 0.27], [0.05, 0.05, 0.05]);
      part(h, BALL, grey, [0.2, s * 0.24, 0.31], [0.16, 0.05, 0.05]).rotation.z = -s * 0.6;
      part(h, BALL, white, [0.5, s * 0.05, -0.16], [0.08, 0.045, 0.12]);
    }
    part(h, BALL, pink, [0.55, 0, 0.04], [0.08, 0.1, 0.08]);
    part(h, BALL, red, [-0.04, 0, 0.02], [0.1, 0.45, 0.43]);
    this.ends = [-1, 1].map(s => {
      const end = pivot(h, -0.1, s * 0.32, 0.25);
      part(end, BALL, red, [-0.3, 0, 0], [0.32, 0.07, 0.03]);
      return end;
    });
    // long ears, pink inside, blown back
    this.ears = [-1, 1].map(s => {
      const ear = pivot(h, -0.12, s * 0.2, 0.32);
      part(ear, BALL, fur, [-0.52, 0, 0], [0.6, 0.17, 0.08]);
      part(ear, BALL, pink, [-0.5, 0, 0.05], [0.46, 0.1, 0.06]);
      return ear;
    });
    this.bake('bunny', [this.star]);
  }

  // walk: hops made so far; height: metres off the ground; hop: 0 (landed) to 1 (top of the hop)
  update(x, y, angle, walk, hop, height, flash) {
    const rising = Math.cos((walk % 1) * Math.PI);   // 1 taking off, -1 landing
    this.root.position.set(x, y, height);
    this.root.rotation.z = angle;
    this.body.rotation.y = -0.3 * rising * Math.min(1, hop * 2);
    this.body.scale.set(0.92 + 0.2 * hop, 1.06 - 0.12 * hop, 1.04 - 0.1 * hop);
    for (const l of this.hind) l.rotation.y = 1.1 * hop;          // kicked out behind
    for (const l of this.fore) l.rotation.y = -0.9 * hop;         // reaching forward
    this.ears.forEach((e, i) => {
      const s = i ? 1 : -1;
      e.rotation.set(0, 0.45 - 0.35 * hop * rising, -s * (0.22 + 0.12 * Math.sin(walk * 9 + i)));
    });
    this.ends.forEach((e, i) => { e.rotation.z = (i ? -1 : 1) * (0.5 + 0.3 * Math.sin(walk * 14 + i * 2)); });
    this.star.scale.setScalar(0.13 + Math.random() * 0.14);
    this.star.rotation.z = Math.random() * 6;
    this.flash(flash);
  }
}

// ------------------------------------------------------------------ sheep

const SHEEP_SCALE = 1.7;

// stands across a street, chewing; swells up and shakes before it goes off
export class SheepRig extends Rig {
  constructor(scene) {
    super(scene);
    const wool = this.look('#f4efe2', { grain: 0.25 }), shade = this.look('#d8d0be', { grain: 0.3 });
    const skin = this.look('#2c2624', { gloss: 0.15 }), hoof = this.look('#15110f'), white = this.look('#ffffff');
    const pink = this.look('#d98a8a'), bell = this.look('#e8b52a', { gloss: 0.9 }), red = this.look('#c8242a');
    this.root.scale.setScalar(SHEEP_SCALE);
    for (const [x, y] of [[-0.6, -0.36], [-0.6, 0.36], [0.5, -0.36], [0.5, 0.36]]) {
      part(this.root, BALL, skin, [x, y, 0.35], [0.12, 0.12, 0.4]);
      part(this.root, BALL, hoof, [x + 0.04, y, 0.08], [0.16, 0.13, 0.09]);
    }
    const b = this.body = pivot(this.root, 0, 0, 0.95);
    part(b, BALL, shade, [0, 0, 0], [1.0, 0.62, 0.5]);
    for (let ring = 0; ring < 4; ring++) {   // tufts of wool in rings, from the belly up to the back
      const up = ring / 3 * 1.35, n = [13, 11, 7, 2][ring];
      for (let i = 0; i < n; i++) {
        const a = (i + ring * 0.5) / n * Math.PI * 2, s = 0.27 + 0.07 * Math.sin(i * 5.3 + ring * 2.1);
        part(b, BALL, (i + ring) % 4 ? wool : shade,
             [Math.cos(a) * Math.cos(up) * 0.98, Math.sin(a) * Math.cos(up) * 0.62, Math.sin(up) * 0.5], [s, s, s]);
      }
    }
    part(b, BALL, wool, [-1.22, 0, 0.1], [0.24, 0.18, 0.18]);   // tail
    const h = this.head = pivot(b, 1.1, 0, 0.35);
    part(h, BALL, skin, [0.22, 0, 0], [0.46, 0.27, 0.28]);
    part(h, BALL, skin, [0.58, 0, -0.06], [0.2, 0.19, 0.18]);
    for (const [x, y, s] of [[-0.06, 0, 0.27], [0.06, -0.15, 0.17], [0.06, 0.15, 0.17], [0.17, 0, 0.17]]) {
      part(h, BALL, wool, [x, y, 0.22], [s, s, s * 0.85]);      // a mop of wool
    }
    for (const s of [-1, 1]) {
      const ear = part(h, BALL, skin, [0.08, s * 0.4, 0.06], [0.11, 0.26, 0.07]);
      ear.rotation.z = s * 0.35;
      part(h, BALL, pink, [0.1, s * 0.42, 0.11], [0.05, 0.16, 0.04]).rotation.z = s * 0.35;
      part(h, BALL, white, [0.4, s * 0.19, 0.17], [0.1, 0.09, 0.09]);
      part(h, BALL, hoof, [0.45, s * 0.2, 0.23], [0.045, 0.045, 0.045]);
      part(h, BALL, pink, [0.75, s * 0.07, -0.01], [0.04, 0.03, 0.03]);
    }
    part(h, BALL, red, [-0.1, 0, -0.05], [0.1, 0.34, 0.34]);    // collar and bell
    part(h, BALL, bell, [0.05, 0, -0.36], [0.14, 0.14, 0.15]);
    this.bake('sheep');
  }

  // face: where it looks, against its body; fuse: 0 calm to 1 going off
  update(x, y, angle, face, time, fuse, flash) {
    const shake = fuse * 0.12;
    this.root.position.set(x + (Math.random() - 0.5) * shake, y + (Math.random() - 0.5) * shake, 0);
    this.root.rotation.z = angle;
    const puff = 1 + 0.02 * Math.sin(time * 2.5) + fuse * 0.55;
    this.body.scale.set(1 + (puff - 1) * 0.6, puff, puff);
    this.head.rotation.set(0, 0.12 * Math.sin(time * 7), face);
    this.flash(flash || (fuse > 0 && Math.floor(fuse * 7) % 2 === 1));
  }
}

// ------------------------------------------------------------------ dinosaur

const TAIL = 6;                // joints

// a tyrannosaur: striding legs, a swaying tail, spines down its back, and jaws that gape when it roars and bites
export class DinoRig extends Rig {
  // bronze: a statue of it (armoury.js)
  constructor(scene, bronze = false) {
    super(scene);
    if (bronze) {
      const look = this.look.bind(this), metal = new THREE.Color();
      this.look = css => { const { r, g, b } = metal.set(css), k = Math.min(1, 0.35 + 1.1 * (r + g + b) / 3); return look(new THREE.Color(0.95 * k, 0.5 * k, 0.16 * k), { gloss: 0.9 }); };
    }
    const hide = this.look('#6f9a3c', { grain: 0.25, gloss: 0.1 }), dark = this.look('#35561f', { grain: 0.25 });
    const pale = this.look('#b9b673', { grain: 0.2 }), claw = this.look('#efe6cc', { gloss: 0.3 });
    const red = this.look('#b3262c', { gloss: 0.4 }), tongue = this.look('#e0707c', { gloss: 0.4 });
    const eye = this.look('#ffd21e', { gloss: 0.8 }), black = this.look('#120f0c'), spine = this.look('#c2571f');
    const along = (o, m, a, b, r) => {   // a claw or tooth from a towards b
      const d = new THREE.Vector3(...b).sub(new THREE.Vector3(...a));
      part(o, CONE, m, a, [r, r, d.length()]).quaternion.setFromUnitVectors(UP_Z, d.normalize());
    };
    const b = this.body = pivot(this.root, 0, 0, 0);
    part(b, BALL, hide, [-0.2, 0, 2.7], [2.0, 1.15, 1.15]);
    part(b, BALL, hide, [1.2, 0, 2.95], [1.3, 0.92, 0.95]);
    for (const [x, w, h] of [[-1.2, 1.0, 1.02], [-0.55, 1.15, 1.17], [0.1, 1.17, 1.19], [0.75, 1.04, 1.1]]) {
      part(b, BALL, dark, [x, 0, 2.72], [0.17, w, h]);      // stripes
    }
    for (let i = 0; i < 6; i++) along(b, spine, [-1.5 + i * 0.6, 0, 3.6 + 0.2 * Math.sin(i * 0.6)], [-1.75 + i * 0.6, 0, 4.4], 0.2);
    for (const s of [-1, 1]) {   // tiny arms
      part(b, BALL, hide, [2.0, s * 0.85, 2.5], [0.42, 0.15, 0.15]).rotation.z = s * 0.4;
      for (const k of [-0.1, 0.1]) along(b, claw, [2.35, s * 1.0 + k, 2.45], [2.7, s * 1.02 + k * 1.6, 2.3], 0.07);
    }
    this.legs = [-1, 1].map(s => {
      const leg = pivot(b, -0.3, s * 0.95, 2.5);
      part(leg, BALL, hide, [0.15, s * 0.1, -0.35], [0.95, 0.5, 1.05]);
      part(leg, BALL, dark, [0.1, s * 0.16, -0.2], [0.2, 0.5, 0.95]);
      part(leg, BALL, hide, [-0.2, s * 0.15, -1.45], [0.35, 0.28, 0.85]);
      part(leg, BALL, hide, [0.25, s * 0.15, -2.25], [0.8, 0.42, 0.22]);
      for (const k of [-0.26, 0, 0.26]) along(leg, claw, [0.85, s * 0.15 + k, -2.25], [1.4, s * 0.15 + k * 1.6, -2.35], 0.13);
      return leg;
    });
    // the tail, each joint turning on the one before
    this.tail = [];
    let o = b, x = -1.7, z = 2.75;
    for (let i = 0; i < TAIL; i++) {
      const r = 0.85 * (1 - i / TAIL) ** 0.9 + 0.1;
      o = pivot(o, x, 0, z);
      part(o, BALL, i % 2 ? dark : hide, [-0.4, 0, 0], [0.78, r, r]);
      if (i < 5) along(o, spine, [-0.3, 0, r * 0.8], [-0.6, 0, r + 0.45 - i * 0.05], 0.14);
      this.tail.push(o);
      x = -0.78;
      z = -0.04;
    }
    const n = this.neck = pivot(b, 2.0, 0, 3.2);
    part(n, BALL, hide, [0.35, 0, 0.25], [0.85, 0.62, 0.7]);
    part(n, BALL, dark, [0.35, 0, 0.3], [0.15, 0.63, 0.71]);
    const h = this.head = pivot(n, 0.9, 0, 0.85);
    h.scale.setScalar(1.55);   // a tyrannosaur is mostly head
    part(h, BALL, hide, [0.35, 0, 0.05], [0.95, 0.72, 0.5]);
    part(h, BALL, hide, [1.25, 0, 0], [0.95, 0.5, 0.34]);
    part(h, BALL, red, [1.1, 0, -0.14], [0.95, 0.47, 0.22]);
    for (const s of [-1, 1]) {
      part(h, BALL, dark, [0.45, s * 0.46, 0.38], [0.42, 0.14, 0.16]);       // brow
      part(h, BALL, eye, [0.6, s * 0.52, 0.27], [0.18, 0.15, 0.16]);
      part(h, BALL, black, [0.68, s * 0.57, 0.36], [0.1, 0.04, 0.06]);
      part(h, BALL, black, [1.95, s * 0.17, 0.2], [0.08, 0.05, 0.05]);       // nostrils
      for (let i = 0; i < 6; i++) {
        const tx = 0.75 + i * 0.24, ty = s * (0.56 - 0.055 * i);
        along(h, claw, [tx, ty * 0.9, -0.1], [tx + 0.05, ty * 1.22, -0.48], 0.085);
      }
    }
    const j = this.jaw = pivot(h, 0.15, 0, -0.28);
    part(j, BALL, pale, [0.95, 0, -0.12], [1.15, 0.52, 0.2]);
    part(j, BALL, red, [1.0, 0, -0.02], [1.0, 0.42, 0.16]);
    part(j, BALL, tongue, [1.0, 0, 0.08], [0.75, 0.2, 0.12]);
    for (const s of [-1, 1]) {
      for (let i = 0; i < 5; i++) along(j, claw, [0.8 + i * 0.26, s * (0.45 - 0.05 * i), 0], [0.8 + i * 0.26, s * (0.5 - 0.05 * i), 0.34], 0.075);
    }
    this.bake(bronze ? 'dinostatue' : 'dino');
  }

  // walk: stride phase; gape: jaws 0 shut to 1 wide open; low: 0 upright to 1 charging, head down; dizzy: shaking
  // its head after running into a wall. Returns where the head is: [x, y]
  update(x, y, angle, walk, time, { gape = 0, low = 0, dizzy = false, flash = false } = {}) {
    this.root.position.set(x, y, 0);
    this.root.rotation.z = angle;
    const step = Math.sin(walk);
    this.body.position.z = 0.12 * Math.abs(Math.cos(walk));
    this.body.rotation.x = 0.05 * step;
    this.legs.forEach((l, i) => { l.rotation.y = (i ? 1 : -1) * 0.65 * step; });
    this.tail.forEach((t, i) => { t.rotation.z = 0.16 * Math.sin(time * 2.2 + walk * 0.5 - i * 0.7); });
    const yaw = dizzy ? 0.5 * Math.sin(time * 9) : 0.1 * Math.sin(time * 1.7) - 0.06 * step;
    this.neck.rotation.set(0, 0.3 * low - 0.35 * gape * (1 - low), yaw);
    this.head.rotation.y = -0.45 * gape;   // thrown back, so the open mouth shows from above
    this.jaw.rotation.y = 0.1 + 0.75 * gape;
    this.flash(flash);
    const a = angle + yaw * 0.6;
    return [x + Math.cos(a) * 4.6, y + Math.sin(a) * 4.6];
  }
}

// ------------------------------------------------------------------ alien

// An octopus from another planet: a big purple mantle with glowing spots, two huge green eyes and eight tentacles
// that curl and pulse as it floats. One of them reaches out to grab a tank (a separate arm of beads along a curve,
// wound round the tank). Origin: under the middle of the body; the rig's z is how high it floats.
const ALIEN_ARMS = 8, ARM_SEGS = 9, ARM_SEG = 0.78;
const REACH_BEADS = 18, COIL_BEADS = 20, COIL_R = 2.1;
const ARM_BASE = 1.35;          // metres from the middle to where a tentacle starts

export class AlienRig extends Rig {
  constructor(scene) {
    super(scene);
    const skin = this.look('#8b3fae', { grain: 0.3, gloss: 0.35 }), deep = this.look('#5a2276', { grain: 0.3, gloss: 0.3 });
    const belly = this.look('#c27bd6', { grain: 0.2, gloss: 0.3 }), glow = this.look('#7dfcf0', { gloss: 0.9 });
    const eye = this.look('#c6ff3c', { gloss: 0.9 }), black = this.look('#0d0a10', { gloss: 0.6 });
    const sucker = this.look('#f2c6e4', { gloss: 0.4 }), tip = this.look('#d77fc2', { grain: 0.2, gloss: 0.3 });
    const b = this.body = pivot(this.root, 0, 0, 0);
    const m = this.mantle = pivot(b, -0.5, 0, 1.0);   // pulses as it swims
    part(m, BALL, skin, [-0.6, 0, 0.7], [2.5, 1.95, 1.75]);
    part(m, BALL, deep, [-1.6, 0, 0.9], [1.35, 1.25, 1.2]);
    // glowing spots and darker blotches, the same on every alien
    for (let i = 0; i < 14; i++) {
      const u = -2.6 + (i * 0.37) % 3.2, a = (i * 2.39) % 6.28 - 3.14, s = 0.95 + 0.05 * Math.cos(i);
      const y = Math.sin(a) * 1.75 * s, z = 0.7 + Math.abs(Math.cos(a)) * 1.5 * s;
      if (Math.abs(a) > 2.2) continue;
      part(m, BALL, i % 3 ? deep : glow, [u, y, z], i % 3 ? [0.36, 0.3, 0.14] : [0.26, 0.26, 0.12]);
    }
    part(b, BALL, belly, [0.5, 0, 0.35], [1.75, 1.75, 1.05]);
    for (const s of [-1, 1]) {
      part(b, BALL, skin, [1.1, s * 0.95, 1.25], [1.1, 0.88, 0.8]);          // eye sockets
      part(b, BALL, eye, [1.5, s * 1.0, 1.6], [0.85, 0.72, 0.62]);
      part(b, BALL, black, [1.95, s * 1.05, 2.0], [0.2, 0.12, 0.42]).rotation.y = -0.7;   // slit pupils
      part(b, BALL, glow, [1.7, s * 0.82, 2.15], [0.13, 0.13, 0.07]);            // a glint
    }
    part(b, BALL, black, [1.75, 0, 0.35], [0.28, 0.42, 0.18]);                // mouth
    // the tentacles: a chain of joints each, turning on the one before
    this.arms = [];
    for (let k = 0; k < ALIEN_ARMS; k++) {
      const a = (k + 0.5) / ALIEN_ARMS * Math.PI * 2;
      const base = pivot(b, Math.cos(a) * ARM_BASE + 0.3, Math.sin(a) * ARM_BASE, 0.05);
      base.rotation.z = a;
      const joints = [];
      let o = base;
      for (let i = 0; i < ARM_SEGS; i++) {
        o = pivot(o, i ? ARM_SEG : 0, 0, 0);
        const r = 0.52 * (1 - i / ARM_SEGS) + 0.1;
        part(o, BALL, i > ARM_SEGS - 3 ? tip : i % 2 ? skin : deep, [ARM_SEG / 2, 0, 0], [ARM_SEG * 0.72, r, r]);
        for (const s of [-1, 1]) part(o, BALL, sucker, [ARM_SEG / 2, s * r * 0.82, -r * 0.25], [r * 0.32, r * 0.22, r * 0.3]);
        joints.push(o);
      }
      this.arms.push({ base, joints, a });
    }
    // the arm that reaches out: beads moved along a curve each frame, ending in a coil round the tank
    this.reach = pivot(this.root, 0, 0, 0);
    this.beads = [];
    for (let i = 0; i < REACH_BEADS + COIL_BEADS; i++) {
      const coil = i >= REACH_BEADS, r = coil ? 0.42 : 0.55 - 0.18 * i / REACH_BEADS;
      const bead = part(this.reach, BALL, coil ? tip : i % 2 ? skin : deep, [0, 0, 0], [r, r, r]);
      this.beads.push(bead);
    }
    this.bake('alien', this.beads);
    this.reach.visible = false;
  }

  // x, y: where it floats, z: how high; pulse: swimming phase; grab: [x, y] of the tank it holds, or null
  update(x, y, z, angle, time, pulse, grab, flash) {
    this.root.position.set(x, y, z);
    this.root.rotation.z = angle;
    const p = Math.sin(pulse);
    this.mantle.scale.set(1 + 0.06 * p, 1 - 0.05 * p, 1 - 0.04 * p);
    this.body.position.z = 0.25 * Math.sin(time * 1.6);
    this.arms.forEach(({ joints }, k) => {
      joints.forEach((j, i) => {
        // spread out and hanging down, opening and closing with the pulse, each curling its own way
        j.rotation.y = i ? 0.12 + 0.07 * p : 0.35 + 0.25 * p;
        j.rotation.z = 0.22 * Math.sin(time * 2.1 + k * 1.7 + i * 0.75) * (0.4 + i / ARM_SEGS);
      });
    });
    this.reach.visible = !!grab;
    this.arms[0].base.visible = !grab;
    if (grab) {
      // into the rig's frame
      const c = Math.cos(-angle), s = Math.sin(-angle), dx = grab[0] - x, dy = grab[1] - y;
      const tx = dx * c - dy * s, ty = dx * s + dy * c, tz = 1.0 - z;
      const a0 = this.arms[0].a, sx = Math.cos(a0) * ARM_BASE + 0.3, sy = Math.sin(a0) * ARM_BASE, sz = this.body.position.z;
      const mx = (sx + tx) / 2, my = (sy + ty) / 2, mz = Math.max(sz, tz) + 1.8;   // arching over
      for (let i = 0; i < REACH_BEADS; i++) {
        const u = i / (REACH_BEADS - 1), v = 1 - u, w = Math.sin(time * 9 + i * 0.8) * 0.12 * u;
        this.beads[i].position.set(v * v * sx + 2 * u * v * mx + u * u * tx, v * v * sy + 2 * u * v * my + u * u * ty + w,
                                   v * v * sz + 2 * u * v * mz + u * u * tz);
      }
      for (let i = 0; i < COIL_BEADS; i++) {   // wound round the tank, squeezing
        const a = i / COIL_BEADS * Math.PI * 2 + time * 0.8, r = COIL_R * (1 - 0.06 * Math.sin(time * 6));
        this.beads[REACH_BEADS + i].position.set(tx + Math.cos(a) * r, ty + Math.sin(a) * r, tz + 0.15 * Math.sin(a * 3));
      }
    }
    this.flash(flash);
  }
}

// ------------------------------------------------------------------ hermit

// A tall undead hermit: a long, dirty white gown, a white tunic slung over one shoulder (the other bare, grey-green),
// a rope belt, long grey-brown hair down its back, a beard down its chest, arms held out ahead, and red eyes that
// glow (own meshes, not baked) and blaze up as it charges its laser. Origin: between the feet.
const HERMIT_SCALE = 2.6;      // big, so it reads from above next to the zombies
const GOWN = new THREE.CylinderGeometry(0.26, 0.44, 1, 14).rotateX(Math.PI / 2).translate(0, 0, 0.5);   // z 0..1
const HEAD = [0.05, 0, 1.92];   // where the head turns, unscaled

export class HermitRig extends Rig {
  constructor(scene) {
    super(scene);
    const gown = this.look('#f1eee6', { grain: 0.18 }), dirt = this.look('#cbc2ab', { grain: 0.3 });
    const tunic = this.look('#fbfaf5', { grain: 0.12, gloss: 0.1 }), skin = this.look('#a7bd92', { grain: 0.25 });
    const hair = this.look('#6e655b', { grain: 0.45 }), beard = this.look('#857b6f', { grain: 0.5 });
    const rope = this.look('#9c8456', { grain: 0.3 }), sole = this.look('#3a2e22');
    this.root.scale.setScalar(HERMIT_SCALE);
    const b = this.body = pivot(this.root, 0, 0, 0);
    // bare shins and sandals under the hem, striding
    this.legs = [-1, 1].map(s => {
      const leg = pivot(b, 0, s * 0.13, 0.85);
      part(leg, BALL, skin, [0, 0, -0.5], [0.075, 0.075, 0.4]);
      part(leg, BALL, sole, [0.07, 0, -0.84], [0.15, 0.075, 0.045]);
      return leg;
    });
    // the gown, ragged at the hem, stained
    part(b, GOWN, gown, [0, 0, 0.32], [1, 0.82, 1.12]);
    for (let i = 0; i < 9; i++) {
      const a = i / 9 * Math.PI * 2;
      part(b, CONE, gown, [Math.cos(a) * 0.34, Math.sin(a) * 0.28, 0.42], [0.09, 0.07, 0.18]).rotation.x = Math.PI;
    }
    for (const [x, y, z, s] of [[0.3, 0.1, 0.6, 0.11], [-0.25, -0.2, 0.75, 0.13], [0.2, -0.22, 0.95, 0.09], [-0.1, 0.27, 0.5, 0.1]]) {
      part(b, BALL, dirt, [x, y, z], [s, s, s * 1.4]);
    }
    part(b, BALL, gown, [0, 0, 1.42], [0.24, 0.31, 0.3]);                     // chest
    part(b, BALL, rope, [0, 0, 1.16], [0.27, 0.33, 0.035]);                   // belt
    part(b, BALL, rope, [0.25, 0.1, 1.0], [0.03, 0.03, 0.16]);
    // the tunic, slung from the left shoulder across to the right hip; the right shoulder bare
    const sash = part(b, BALL, tunic, [0.03, 0.02, 1.42], [0.27, 0.13, 0.4]);
    sash.rotation.x = -0.75;
    part(b, BALL, tunic, [-0.02, 0.28, 1.58], [0.17, 0.15, 0.12]);
    part(b, BALL, skin, [-0.01, -0.29, 1.58], [0.14, 0.13, 0.11]);
    part(b, BALL, skin, [0.03, 0, 1.74], [0.07, 0.07, 0.09]);                // neck
    // arms held out ahead, a sleeve on the left, the right one bare
    this.arms = [-1, 1].map(s => {
      const arm = pivot(b, 0, s * 0.31, 1.6);
      part(arm, BALL, s > 0 ? tunic : skin, [0.24, 0, -0.04], [0.26, 0.08, 0.08]);
      part(arm, BALL, skin, [0.6, 0, -0.06], [0.22, 0.065, 0.065]);
      part(arm, BALL, skin, [0.84, 0, -0.06], [0.08, 0.06, 0.035]);
      for (const k of [-1, 0, 1]) part(arm, BALL, skin, [0.93, k * 0.03, -0.07], [0.05, 0.012, 0.012]);
      return arm;
    });
    // head: long hair over the top and down the back, side locks, a long beard
    const h = this.head = pivot(b, ...HEAD);
    part(h, BALL, skin, [0, 0, 0], [0.13, 0.115, 0.14]);
    part(h, BALL, skin, [0.13, 0, -0.01], [0.025, 0.02, 0.035]);              // nose
    part(h, BALL, hair, [-0.035, 0, 0.035], [0.135, 0.13, 0.125]);
    part(h, BALL, hair, [0.08, 0, 0.09], [0.06, 0.1, 0.04]);                   // a fringe
    part(h, BALL, hair, [-0.13, 0, -0.25], [0.08, 0.16, 0.32]);
    for (const s of [-1, 1]) {
      part(h, BALL, hair, [-0.02, s * 0.12, -0.2], [0.06, 0.05, 0.26]);
      part(h, BALL, hair, [0.1, s * 0.055, 0.045], [0.02, 0.04, 0.012]);       // brows
    }
    part(h, BALL, beard, [0.1, 0, -0.12], [0.07, 0.1, 0.09]);
    part(h, BALL, beard, [0.13, 0, -0.3], [0.06, 0.08, 0.17]);
    part(h, CONE, beard, [0.14, 0, -0.42], [0.05, 0.05, 0.18]).rotation.x = Math.PI;
    this.bake('hermit');
    // the eyes: plain red, unlit, brighter as it charges
    this.eyeLook = new THREE.MeshBasicMaterial({ color: 0xff2015 });
    for (const s of [-1, 1]) part(h, BALL, this.eyeLook, [0.115, s * 0.048, 0.025], [0.032, 0.03, 0.024]);
  }

  // walk: stride phase; charge: 0 calm to 1 about to fire. Returns where its eyes are: [x, y, z]
  update(x, y, angle, walk, time, charge, flash) {
    this.root.position.set(x, y, 0);
    this.root.rotation.z = angle;
    const step = Math.sin(walk);
    this.body.position.z = 0.035 * Math.abs(Math.cos(walk));
    this.body.rotation.x = 0.04 * step;
    this.body.rotation.y = 0.12 + 0.1 * charge;   // hunched, more so when it stares
    this.legs.forEach((l, i) => { l.rotation.y = (i ? 1 : -1) * 0.5 * step; });
    this.arms.forEach((a, i) => {
      const s = i ? 1 : -1;
      a.rotation.set(0, 0.15 + 0.08 * Math.sin(time * 2 + i) - 0.3 * charge, -s * 0.12 + 0.1 * s * step);
    });
    this.head.rotation.set(0, -0.12 - 0.2 * charge, 0.12 * Math.sin(time * 1.3));
    const glow = 1 + 1.8 * charge * (0.8 + 0.2 * Math.sin(time * 40));
    this.eyeLook.color.setRGB(glow, 0.12 * glow, 0.08 * glow);
    this.flash(flash);
    const c = Math.cos(angle), s = Math.sin(angle), k = HERMIT_SCALE, ex = (HEAD[0] + 0.14) * k;
    return [x + c * ex, y + s * ex, (HEAD[2] + 0.03) * k];
  }

  remove() {
    super.remove();
    this.eyeLook.dispose();
  }
}

// ------------------------------------------------------------------ bad Santa

// A big, angry Santa: red suit with white fur trim, a black belt with a gold buckle round a huge belly, black boots
// and gloves, a white beard, scowling brows, a red hat flopping back and a lumpy sack on his back. His arms go from
// reaching ahead (0) up over his head (1) and back behind it (1.3) to throw.
const SANTA_SCALE = 2.5;
const SHOULDER = [0.05, 0.5, 1.55], ARM = 0.8;   // unscaled; ARM: shoulder to the middle of the glove

export class SantaRig extends Rig {
  constructor(scene) {
    super(scene);
    const red = this.look('#c4161c', { grain: 0.15, gloss: 0.15 }), dark = this.look('#8e0f14', { grain: 0.2 });
    const fur = this.look('#f6f3ee', { grain: 0.45 }), black = this.look('#17130f', { gloss: 0.5 });
    const gold = this.look('#f0c030', { gloss: 1 }), skin = this.look('#efb391', { grain: 0.1 });
    const nose = this.look('#d9474f', { gloss: 0.4 }), sack = this.look('#7a5a33', { grain: 0.5 });
    const eye = this.look('#1a0d08', { gloss: 0.9 }), brow = this.look('#d8d2c8', { grain: 0.4 });
    this.root.scale.setScalar(SANTA_SCALE);
    const b = this.body = pivot(this.root, 0, 0, 0);
    this.legs = [-1, 1].map(s => {
      const leg = pivot(b, 0, s * 0.25, 0.85);
      part(leg, BALL, red, [0, 0, -0.32], [0.18, 0.17, 0.36]);
      part(leg, BALL, fur, [0, 0, -0.62], [0.17, 0.17, 0.07]);
      part(leg, BALL, black, [0.06, 0, -0.75], [0.16, 0.15, 0.12]);
      part(leg, BALL, black, [0.2, 0, -0.82], [0.2, 0.13, 0.06]);
      return leg;
    });
    part(b, BALL, red, [0.12, 0, 1.08], [0.6, 0.58, 0.52]);        // the belly
    part(b, BALL, red, [0, 0, 1.45], [0.42, 0.55, 0.36]);          // chest
    part(b, BALL, fur, [0.08, 0, 0.66], [0.5, 0.52, 0.1]);         // fur at the hem of the coat
    part(b, BALL, fur, [0.5, 0, 1.15], [0.12, 0.12, 0.42]);        // and down the front
    part(b, BALL, black, [0.12, 0, 1.0], [0.61, 0.59, 0.09]);      // belt and buckle
    part(b, BOXY, gold, [0.71, 0, 1.0], [0.06, 0.24, 0.18]);
    part(b, BOXY, black, [0.74, 0, 1.0], [0.03, 0.12, 0.08]);
    for (const [x, y, z, sx, sy, sz] of [[-0.55, 0, 1.45, 0.42, 0.5, 0.55], [-0.7, 0.2, 1.95, 0.25, 0.25, 0.22],
                                         [-0.62, -0.18, 1.9, 0.22, 0.24, 0.2]]) {
      part(b, BALL, sack, [x, y, z], [sx, sy, sz]);                  // the sack, lumpy with stolen presents
    }
    part(b, BALL, dark, [-0.42, 0, 1.92], [0.08, 0.14, 0.08]);
    this.arms = [-1, 1].map(s => {
      const arm = pivot(b, SHOULDER[0], s * SHOULDER[1], SHOULDER[2]);
      part(arm, BALL, red, [0, 0, -0.05], [0.2, 0.2, 0.2]);
      part(arm, BALL, red, [0, 0, -0.35], [0.15, 0.15, 0.33]);
      part(arm, BALL, fur, [0, 0, -0.65], [0.15, 0.15, 0.07]);
      part(arm, BALL, black, [0, 0, -ARM], [0.13, 0.11, 0.13]);
      for (const k of [-1, 0, 1]) part(arm, BALL, black, [0.05, k * 0.05, -ARM - 0.12], [0.04, 0.035, 0.08]);
      return arm;
    });
    const h = this.head = pivot(b, 0.1, 0, 1.9);
    part(h, BALL, skin, [0, 0, 0], [0.24, 0.23, 0.24]);
    part(h, BALL, nose, [0.24, 0, 0], [0.07, 0.07, 0.06]);
    for (const s of [-1, 1]) {
      part(h, BALL, eye, [0.2, s * 0.09, 0.06], [0.035, 0.035, 0.035]);
      part(h, BALL, brow, [0.21, s * 0.09, 0.12], [0.05, 0.08, 0.03]).rotation.x = s * 0.5;   // scowling
      part(h, BALL, fur, [0.21, s * 0.08, -0.05], [0.06, 0.1, 0.04]).rotation.x = -s * 0.4;   // moustache
      part(h, BALL, fur, [0.06, s * 0.17, -0.1], [0.13, 0.08, 0.17]);
    }
    part(h, BALL, fur, [0.15, 0, -0.2], [0.15, 0.2, 0.2]);           // the beard
    part(h, CONE, fur, [0.2, 0, -0.3], [0.13, 0.15, 0.3]).rotation.x = Math.PI;
    part(h, BALL, fur, [0, 0, 0.15], [0.25, 0.25, 0.07]);            // hat: fur band, cone flopping back, pompom
    const hat = pivot(h, -0.02, 0, 0.17);
    part(hat, CONE, red, [0, 0, 0], [0.22, 0.22, 0.45]).rotation.y = -0.9;
    part(hat, BALL, fur, [-0.35, 0, 0.25], [0.08, 0.08, 0.08]);
    this.bake('santa');
  }

  // arms: 0 reaching ahead, 1 over his head, 1.3 back behind it. Returns where his hands are: [x, y, z]
  update(x, y, angle, walk, time, arms, flash) {
    this.root.position.set(x, y, 0);
    this.root.rotation.z = angle;
    const step = Math.sin(walk), heavy = Math.min(1, arms);
    this.body.position.z = 0.06 * Math.abs(Math.cos(walk));
    this.body.rotation.x = 0.07 * step;   // waddling
    this.body.rotation.y = 0.1 - 0.15 * heavy;
    this.legs.forEach((l, i) => { l.rotation.y = (i ? 1 : -1) * 0.55 * step * (1 - 0.6 * heavy); });
    const lift = -1.1 - 1.7 * arms;
    this.arms.forEach((a, i) => a.rotation.set((i ? -1 : 1) * 0.25 * heavy, lift + (1 - heavy) * 0.25 * (i ? step : -step), 0));
    this.head.rotation.set(0, 0.15 * heavy - 0.05, 0.1 * Math.sin(time * 1.5));
    this.flash(flash);
    // the middle of the gloves, in the world (unscaled to scaled, body tilt ignored)
    const k = SANTA_SCALE, fx = (SHOULDER[0] - Math.sin(lift) * ARM) * k + 0.6 * heavy;
    const c = Math.cos(angle), s = Math.sin(angle);
    return [x + c * fx, y + s * fx, (SHOULDER[2] - Math.cos(lift) * ARM) * k];
  }
}

// what is left of a bad Santa once he has gone up in smoke (remains.js): his suit lying crumpled on the ground, the
// coat with its fur trim and belt, the trousers, the boots fallen over and the hat with its pompom
export class SuitRig extends Rig {
  constructor(scene) {
    super(scene);
    const red = this.look('#b8141b', { grain: 0.2, gloss: 0.1 }), dark = this.look('#86101a', { grain: 0.3 });
    const fur = this.look('#f2eee6', { grain: 0.45 }), black = this.look('#17130f', { gloss: 0.5 });
    const gold = this.look('#f0c030', { gloss: 1 });
    this.root.scale.setScalar(SANTA_SCALE);
    const r = this.root;
    part(r, BALL, red, [0.1, 0, 0.12], [0.62, 0.68, 0.14]);           // the coat, flat and empty
    part(r, BALL, dark, [0.25, 0.15, 0.2], [0.3, 0.3, 0.08]);           // folds
    part(r, BALL, dark, [-0.15, -0.25, 0.19], [0.25, 0.2, 0.07]);
    part(r, BALL, fur, [-0.45, 0, 0.12], [0.14, 0.6, 0.08]);           // fur at the hem
    part(r, BALL, fur, [0.15, 0, 0.17], [0.55, 0.1, 0.07]);            // and down the front
    part(r, BALL, black, [0.05, 0, 0.2], [0.09, 0.62, 0.05]);          // the belt, loose
    part(r, BOXY, gold, [0.05, 0.05, 0.24], [0.16, 0.22, 0.04]);
    part(r, BOXY, black, [0.05, 0.05, 0.26], [0.08, 0.11, 0.03]);
    for (const s of [-1, 1]) {
      part(r, BALL, red, [0.55, s * 0.62, 0.1], [0.38, 0.13, 0.08]).rotation.z = s * 0.5;   // sleeves flung out
      part(r, BALL, fur, [0.85, s * 0.82, 0.1], [0.07, 0.12, 0.07]).rotation.z = s * 0.5;
      part(r, BALL, red, [-0.85, s * 0.2, 0.08], [0.38, 0.15, 0.08]).rotation.z = s * 0.2;  // trousers
      const boot = pivot(r, -1.3, s * 0.32, 0.12);
      boot.rotation.set(s * 1.4, 0, s * 0.4);                         // fallen over
      part(boot, BALL, black, [0, 0, 0], [0.16, 0.15, 0.14]);
      part(boot, BALL, black, [0.12, 0, -0.06], [0.2, 0.13, 0.07]);
      part(boot, BALL, fur, [0, 0, 0.13], [0.16, 0.16, 0.05]);
    }
    const hat = pivot(r, 0.95, -0.15, 0.2);                           // the hat beside it
    hat.rotation.set(0, Math.PI / 2, 0.6);
    part(hat, BALL, fur, [0, 0, 0], [0.2, 0.2, 0.07]);
    part(hat, CONE, red, [0, 0, 0], [0.19, 0.19, 0.5]);
    part(hat, BALL, fur, [0, 0, 0.52], [0.08, 0.08, 0.08]);
    this.bake('suit');
  }
}

// ------------------------------------------------------------------ worm

// the mound of earth over a worm going along under the ground
export function moundTexture() {
  const [c, g] = canvas(128);
  const grad = g.createRadialGradient(64, 64, 4, 64, 64, 60);
  grad.addColorStop(0, 'rgba(120, 92, 60, 1)');
  grad.addColorStop(0.6, 'rgba(92, 70, 46, 0.95)');
  grad.addColorStop(1, 'rgba(70, 52, 34, 0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 60; i++) {   // clods
    const a = Math.random() * 6.3, r = Math.random() * 44;
    g.fillStyle = `rgba(${50 + Math.random() * 60}, ${38 + Math.random() * 40}, ${24 + Math.random() * 20}, 0.9)`;
    g.beginPath();
    g.arc(64 + Math.cos(a) * r, 64 + Math.sin(a) * r, 2 + Math.random() * 5, 0, Math.PI * 2);
    g.fill();
  }
  g.strokeStyle = 'rgba(30, 22, 14, 0.7)';   // cracks
  g.lineWidth = 2;
  for (let i = 0; i < 7; i++) {
    const a = i / 7 * 6.3 + Math.random() * 0.4;
    g.beginPath();
    g.moveTo(64 + Math.cos(a) * 10, 64 + Math.sin(a) * 10);
    g.lineTo(64 + Math.cos(a + 0.2) * 30, 64 + Math.sin(a + 0.2) * 30);
    g.lineTo(64 + Math.cos(a - 0.1) * 46, 64 + Math.sin(a - 0.1) * 46);
    g.stroke();
  }
  return texture(c);
}

const WORM_SEGS = 17;
const WORM_RISE = 6;           // metres the head rears up
const WORM_LEAN = 4.2;         // and leans out from the hole
const JAWS = 5;

// the worm out of the ground: a ringed body rearing up out of a crater and leaning over, with spines down its back
// and a mouth of hinged jaws that snap
export class WormRig extends Rig {
  constructor(scene) {
    super(scene);
    const hide = [this.look('#9a5a48', { grain: 0.3, gloss: 0.25 }), this.look('#7a4034', { grain: 0.3, gloss: 0.15 })];
    const belly = this.look('#d79a78', { grain: 0.2, gloss: 0.2 }), horn = this.look('#efe2bd', { gloss: 0.3 });
    const gum = this.look('#a82e3a', { gloss: 0.5 }), throat = this.look('#2a0509'), earth = this.look('#6e5237', { grain: 0.5 });
    const soil = this.look('#4a3524', { grain: 0.5 });
    this.hole = part(this.root, new THREE.CircleGeometry(1, 24), new THREE.MeshBasicMaterial({ color: 0x140c07 }),
                     [0, 0, 0.07], [2.5, 2.5, 1]);
    this.clods = Array.from({ length: 22 }, (_, i) => {
      const a = i / 22 * Math.PI * 2 + Math.random() * 0.2, r = 2.3 + Math.random() * 0.9, s = 0.35 + Math.random() * 0.45;
      const m = part(this.root, CLOD, i % 3 ? earth : soil, [Math.cos(a) * r, Math.sin(a) * r, 0], [s, s, s]);
      m.rotation.set(Math.random() * 6, Math.random() * 6, 0);
      return { m, s };
    });
    this.segs = Array.from({ length: WORM_SEGS }, (_, i) => {
      const o = pivot(this.root, 0, 0, 0), q = i / (WORM_SEGS - 1), r = 1.75 - 0.45 * q;
      part(o, BALL, hide[i % 2], [0, 0, 0], [r, r, 0.5]);
      part(o, BALL, belly, [r * 0.3, 0, 0], [r * 0.76, r * 0.6, 0.46]);   // paler on the side it leans to
      if (i % 2 === 0) {   // spines along the back and sides
        for (const a of [Math.PI, Math.PI - 0.8, Math.PI + 0.8]) {
          const c = part(o, CONE, horn, [Math.cos(a) * r * 0.92, Math.sin(a) * r * 0.92, 0], [0.16, 0.16, 0.75]);
          c.quaternion.setFromUnitVectors(UP_Z, new THREE.Vector3(Math.cos(a), Math.sin(a), 0.5).normalize());
        }
      }
      return o;
    });
    // the head, its mouth opening along the body's axis
    const h = this.head = pivot(this.root, 0, 0, 0);
    part(h, BALL, hide[0], [0, 0, 0], [1.6, 1.6, 0.9]);
    part(h, BALL, gum, [0, 0, 0.42], [1.28, 1.28, 0.6]);
    part(h, BALL, throat, [0, 0, 0.62], [0.88, 0.88, 0.46]);
    for (let k = 0; k < 12; k++) {   // a ring of teeth round the throat, pointing in
      const a = k / 12 * Math.PI * 2, c = part(h, CONE, horn, [Math.cos(a) * 0.98, Math.sin(a) * 0.98, 0.8], [0.12, 0.12, 0.5]);
      c.quaternion.setFromUnitVectors(UP_Z, new THREE.Vector3(-Math.cos(a), -Math.sin(a), 0.9).normalize());
    }
    this.jaws = Array.from({ length: JAWS }, (_, k) => {
      const arm = pivot(h, 0, 0, 0);
      arm.rotation.z = k / JAWS * Math.PI * 2;
      const jaw = pivot(arm, 1.2, 0, 0.35);
      part(jaw, BALL, hide[1], [0.12, 0, 0.8], [0.26, 0.72, 1.1]);
      part(jaw, BALL, gum, [-0.04, 0, 0.78], [0.2, 0.56, 0.95]);
      for (const [y, z] of [[-0.3, 0.6], [0.3, 0.6], [-0.2, 1.15], [0.2, 1.15]]) {
        part(jaw, CONE, horn, [-0.15, y, z], [0.1, 0.1, 0.45]).rotation.y = -Math.PI / 2;
      }
      part(jaw, CONE, horn, [0.08, 0, 1.75], [0.17, 0.17, 0.7]).rotation.y = -0.6;   // the hook at the tip
      return jaw;
    });
    this.bake('worm', this.clods.map(c => c.m));
    this.root.visible = false;
  }

  // t: seconds since it burst up, left: seconds until it goes back down; room: metres free to lean over
  // returns where the head is: [x, y, z]
  update(x, y, angle, t, left, room, flash) {
    this.root.visible = true;
    this.root.position.set(x, y, 0);
    this.root.rotation.z = angle;
    const k = Math.min(1, t / 0.35), up = k * (1 + 0.35 * (1 - k)), out = Math.min(up, left / 0.5);   // shoots up, slides back
    const lean = Math.min(WORM_LEAN, room);
    const point = q => new THREE.Vector3(lean * Math.max(0, q) ** 1.6, 0.7 * Math.max(0, q) * Math.sin(t * 3.5 - q * 2.5),
                                         WORM_RISE * (1.2 * q - 0.2 * q * q));
    const place = (o, q) => {
      const p = point(q);
      o.position.copy(p);
      o.quaternion.setFromUnitVectors(UP_Z, point(q + 0.05).sub(p).normalize());
      o.visible = q > -0.12;
    };
    this.segs.forEach((o, i) => {
      place(o, i / (WORM_SEGS - 1) - (1 - out));
      const pulse = 1 + 0.06 * Math.sin(t * 8 - i * 0.9);   // swallowing: a ripple along the body
      o.scale.set(pulse, pulse, 1);
    });
    place(this.head, out + 0.06);
    const open = 0.35 + 0.75 * Math.sin(t * 5.5);            // snapping
    for (const j of this.jaws) j.rotation.y = Math.max(-0.45, open);
    const heap = Math.min(1, t / 0.15) * Math.min(1, left / 0.3);
    this.hole.scale.setScalar(2.5 * heap + 0.01);
    for (const { m, s } of this.clods) m.scale.setScalar(s * heap + 0.001);
    this.flash(flash);
    const p = point(out + 0.06), c = Math.cos(angle), s = Math.sin(angle);
    return [x + p.x * c - p.y * s, y + p.x * s + p.y * c, p.z];
  }

  hide() {
    this.root.visible = false;
  }

  remove() {
    super.remove();
    this.hole.geometry.dispose();
    this.hole.material.dispose();
  }
}

// a stretch of the ridge a worm pushes up as it goes along under the ground, cracked open along the top; along +x
function ridgeTexture() {
  const [c, g] = canvas(128);
  const across = g.createLinearGradient(0, 14, 0, 114);   // one side lit
  across.addColorStop(0, 'rgba(60, 44, 28, 0)');
  across.addColorStop(0.2, 'rgba(150, 118, 80, 0.9)');
  across.addColorStop(0.45, 'rgba(112, 84, 54, 1)');
  across.addColorStop(0.75, 'rgba(58, 42, 27, 0.95)');
  across.addColorStop(1, 'rgba(30, 22, 14, 0)');
  g.fillStyle = across;
  g.fillRect(0, 14, 128, 100);
  for (let i = 0; i < 70; i++) {   // clods and bits of paving, thrown out to both sides
    const y = 64 + (Math.random() + Math.random() - 1) * 54, v = Math.random() * 60;
    g.fillStyle = `rgba(${70 + v}, ${52 + v * 0.85}, ${34 + v * 0.7}, 0.95)`;
    g.beginPath();
    g.arc(6 + Math.random() * 116, y, 2 + Math.random() * 5, 0, Math.PI * 2);
    g.fill();
  }
  g.lineCap = g.lineJoin = 'round';
  g.strokeStyle = 'rgba(18, 11, 6, 0.9)';
  g.lineWidth = 6;
  g.beginPath();   // the crack along the top, meeting the next stretch's at both ends
  g.moveTo(0, 64);
  for (let x = 16; x < 128; x += 16) g.lineTo(x, 64 + (Math.random() - 0.5) * 18);
  g.lineTo(128, 64);
  g.stroke();
  g.lineWidth = 3;
  for (let i = 0; i < 5; i++) {   // side cracks
    const x = 12 + i * 24, s = i % 2 ? 1 : -1;
    g.beginPath();
    g.moveTo(x, 64);
    g.lineTo(x + 8, 64 + s * 22);
    g.lineTo(x + 3, 64 + s * (38 + Math.random() * 14));
    g.stroke();
  }
  const ends = g.createLinearGradient(0, 0, 128, 0);   // soft ends, so stretches run into each other
  for (const [k, a] of [[0, 0], [0.3, 1], [0.7, 1], [1, 0]]) ends.addColorStop(k, `rgba(0, 0, 0, ${a})`);
  g.globalCompositeOperation = 'destination-in';
  g.fillStyle = ends;
  g.fillRect(0, 0, 128, 128);
  return texture(c);
}

const TRAIL_MAX = 240, TRAIL_LIFE = 14, TRAIL_SETTLE = 5, TRAIL_WIDTH = 3.4;
export const TRAIL_STEP = 1.6;   // metres between stretches

// the trail worms leave on whatever surface is above them; after a while the earth settles again
export class Trail {
  constructor(scene, renderOrder) {
    this.mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({ map: ridgeTexture(), transparent: true, depthWrite: false,
                                    side: THREE.DoubleSide }), TRAIL_MAX);
    this.mesh.renderOrder = renderOrder;
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    scene.add(this.mesh);
    this.parts = [];
  }

  add(x, y, z, angle) {
    if (this.parts.length >= TRAIL_MAX) this.parts.shift();
    const off = (Math.random() - 0.5) * 0.6, turn = (Math.random() - 0.5) * 0.35;   // no two stretches alike
    this.parts.push({ x: x - Math.sin(angle) * off, y: y + Math.cos(angle) * off, z, age: 0,
                      long: TRAIL_STEP * (2 + Math.random() * 0.7) * (Math.random() < 0.5 ? -1 : 1),
                      wide: TRAIL_WIDTH * (0.8 + Math.random() * 0.45),
                      q: new THREE.Quaternion().setFromAxisAngle(UP_Z, angle + turn) });
  }

  update(dt) {
    for (const p of this.parts) p.age += dt;
    this.parts = this.parts.filter(p => p.age < TRAIL_LIFE);
    const m = new THREE.Matrix4(), at = new THREE.Vector3(), s = new THREE.Vector3();
    this.parts.forEach((p, i) => {
      const w = Math.min(1, p.age / 0.2 + 0.3, (TRAIL_LIFE - p.age) / TRAIL_SETTLE);
      this.mesh.setMatrixAt(i, m.compose(at.set(p.x, p.y, p.z), p.q, s.set(p.long, p.wide * w, 1)));
    });
    this.mesh.count = this.parts.length;
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  clear() {
    this.parts = [];
    this.mesh.count = 0;
  }
}

// ------------------------------------------------------------------ spider

export function spiderTexture() {
  const [c, g] = canvas(160);
  g.translate(72, 80);
  g.lineJoin = g.lineCap = 'round';
  // abdomen: big, hairy, with an orange pattern
  const abd = g.createRadialGradient(-34, -8, 4, -30, 0, 46);
  abd.addColorStop(0, '#4a3a30');
  abd.addColorStop(1, '#17110d');
  g.fillStyle = abd;
  g.beginPath();
  g.ellipse(-30, 0, 44, 34, 0, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = '#0a0706';
  g.lineWidth = 4;
  g.stroke();
  g.strokeStyle = 'rgba(120, 96, 80, 0.6)';   // hairs
  g.lineWidth = 1.5;
  for (let i = 0; i < 90; i++) {
    const a = Math.random() * 6.3, r = 0.6 + Math.random() * 0.4;
    const x = -30 + Math.cos(a) * 44 * r, y = Math.sin(a) * 34 * r;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + Math.cos(a) * 5, y + Math.sin(a) * 5);
    g.stroke();
  }
  g.fillStyle = '#e8781e';
  for (const [x, w] of [[-12, 9], [-28, 12], [-46, 9]]) {   // chevrons down the back
    g.beginPath();
    g.moveTo(x + 6, 0);
    g.lineTo(x - 4, -w);
    g.lineTo(x - 9, -w + 3);
    g.lineTo(x - 1, 0);
    g.lineTo(x - 9, w - 3);
    g.lineTo(x - 4, w);
    g.closePath();
    g.fill();
  }
  g.fillStyle = '#d02020';   // a red spot at the end
  g.beginPath();
  g.arc(-62, 0, 5, 0, Math.PI * 2);
  g.fill();
  // head and body (cephalothorax), eyes and fangs
  const head = g.createRadialGradient(28, -6, 2, 26, 0, 26);
  head.addColorStop(0, '#5a4636');
  head.addColorStop(1, '#1e1612');
  g.fillStyle = head;
  g.beginPath();
  g.ellipse(24, 0, 26, 22, 0, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = '#0a0706';
  g.lineWidth = 4;
  g.stroke();
  g.fillStyle = '#2a1e18';
  for (const s of [-1, 1]) {   // fangs
    g.beginPath();
    g.moveTo(46, s * 4);
    g.quadraticCurveTo(62, s * 7, 58, s * 14);
    g.quadraticCurveTo(52, s * 10, 44, s * 11);
    g.fill();
  }
  for (const [x, y, r] of [[40, -5, 4], [40, 5, 4], [36, -11, 3], [36, 11, 3], [44, -2, 2.4], [44, 2, 2.4],
                           [32, -15, 2.2], [32, 15, 2.2]]) {
    g.fillStyle = '#ff2a1e';
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = 'rgba(255, 220, 200, 0.9)';
    g.beginPath();
    g.arc(x - r * 0.3, y - r * 0.3, r * 0.35, 0, Math.PI * 2);
    g.fill();
  }
  return texture(c);
}

export const SPIDER_SIZE = 7.5;            // metres across the body texture
const PX = SPIDER_SIZE / 160;
const HEAD_X = 24 * PX + (72 - 80) * PX;  // the head's centre ahead of the body's, metres
const LEGS = [0.45, 1.05, 1.75, 2.45];    // angles from straight ahead, each side
const LEG_REACH = 5.2;                    // metres from the head to where a foot rests
const STRIDE = 2.4;                       // a foot steps once it is this far from its resting spot
const STEP_TIME = 0.16;
const LIFT = 1.4;
const KNEE = 2.6;                         // knees above the higher of hip and foot
const BODY_UP = 2.2;                      // body above the ground (or roof) under it

// one spider's legs: 8 legs of 2 segments, stepping in two alternating groups
export class SpiderRig {
  constructor(scene, renderOrder) {
    this.scene = scene;
    const mat = new THREE.MeshBasicMaterial({ color: 0x231a14 });
    const thick = new THREE.CylinderGeometry(0.34, 0.26, 1, 6), thin = new THREE.CylinderGeometry(0.24, 0.08, 1, 6);
    this.legs = [];
    for (const s of [-1, 1]) {
      LEGS.forEach((a, k) => {
        const upper = new THREE.Mesh(thick, mat), lower = new THREE.Mesh(thin, mat);
        upper.renderOrder = lower.renderOrder = renderOrder;
        scene.add(upper, lower);
        this.legs.push({ angle: a * s, group: (k + (s > 0 ? 0 : 1)) % 2, upper, lower,
                         foot: null, from: null, to: null, t: 1 });
      });
    }
    this.meshes = this.legs.flatMap(l => [l.upper, l.lower]);
  }

  // where leg l rests with the body at (x, y) facing angle, led a little in the direction of travel
  rest(l, x, y, angle, vx, vy) {
    const hx = x + Math.cos(angle) * HEAD_X, hy = y + Math.sin(angle) * HEAD_X, a = angle + l.angle;
    return [hx + Math.cos(a) * LEG_REACH + vx * 0.18, hy + Math.sin(a) * LEG_REACH + vy * 0.18];
  }

  // s: { x, y, angle, z (body height), vx, vy }; ground(x, y): height of the ground or roof there
  update(s, dt, ground) {
    const stepping = [0, 0];
    for (const l of this.legs) if (l.t < 1) stepping[l.group]++;
    for (const l of this.legs) {
      const [rx, ry] = this.rest(l, s.x, s.y, s.angle, s.vx, s.vy);
      if (!l.foot) l.foot = [rx, ry, ground(rx, ry)];
      if (l.t < 1) {
        l.t = Math.min(1, l.t + dt / STEP_TIME);
        const k = l.t * l.t * (3 - 2 * l.t);
        l.foot = [l.from[0] + (l.to[0] - l.from[0]) * k, l.from[1] + (l.to[1] - l.from[1]) * k,
                  l.from[2] + (l.to[2] - l.from[2]) * k + Math.sin(Math.PI * l.t) * LIFT];
      } else if (Math.hypot(l.foot[0] - rx, l.foot[1] - ry) > STRIDE && !stepping[1 - l.group]) {
        l.from = l.foot;
        l.to = [rx, ry, ground(rx, ry)];
        l.t = 0;
        stepping[l.group]++;
      }
      // hip on the rim of the head, knee up between hip and foot
      const hx = s.x + Math.cos(s.angle) * HEAD_X + Math.cos(s.angle + l.angle) * 0.9;
      const hy = s.y + Math.sin(s.angle) * HEAD_X + Math.sin(s.angle + l.angle) * 0.9;
      const hip = new THREE.Vector3(hx, hy, s.z);
      const foot = new THREE.Vector3(...l.foot);
      const knee = hip.clone().lerp(foot, 0.45);
      knee.z = Math.max(hip.z, foot.z) + KNEE;
      bone(l.upper, hip, knee);
      bone(l.lower, knee, foot);
    }
  }

  // highest ground under the feet: the body keeps above it
  feetHeight() {
    return this.legs.reduce((h, l) => (l.foot ? Math.max(h, l.t < 1 ? l.to[2] : l.foot[2]) : h), 0);
  }

  remove() {
    this.scene.remove(...this.meshes);
  }
}

const UP = new THREE.Vector3(0, 1, 0);
function bone(mesh, a, b) {
  const d = b.clone().sub(a), len = d.length() || 1e-3;
  mesh.position.copy(a).addScaledVector(d, 0.5);
  mesh.quaternion.setFromUnitVectors(UP, d.divideScalar(len));
  mesh.scale.set(1, len, 1);
}

export { BODY_UP };

// ------------------------------------------------------------------ blood fountain

const GORE_MAX = 1300;
const FUR_REST = 7;        // seconds tufts of wool lie on the ground
const GRAVITY = 30;

function dropTexture() {
  const [c, g] = canvas(32);
  const grad = g.createRadialGradient(16, 16, 2, 16, 16, 15);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.7, 'rgba(255,255,255,0.95)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 32, 32);
  return new THREE.CanvasTexture(c);
}

// drops thrown up into the air that fall back and leave a splat where they land
export class Gore {
  constructor(scene, renderOrder) {
    this.mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({ map: dropTexture(), transparent: true, depthWrite: false }), GORE_MAX);
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(GORE_MAX * 3), 3);
    this.mesh.renderOrder = renderOrder;
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    scene.add(this.mesh);
    this.drops = [];
    this.m = new THREE.Matrix4();
    this.q = new THREE.Quaternion();
  }

  // a fountain at (x, y): n drops, up to `height`-ish metres
  fountain(x, y, n = 220, height = 1) {
    for (let i = 0; i < n && this.drops.length < GORE_MAX; i++) {
      // a third straight up in a column, the rest arcing out in every direction (seen from above: a spray
      // that keeps spreading while the column rains back down in the middle)
      const column = i % 3 === 0, a = Math.random() * Math.PI * 2;
      const h = (column ? Math.random() * 2 : 3 + Math.random() * 9) * Math.sqrt(height);
      const up = (column ? 16 + Math.random() * 10 : 7 + Math.random() * 12) * height;
      this.drops.push({ x, y, z: 0.6, vx: Math.cos(a) * h, vy: Math.sin(a) * h, vz: up, size: 0.3 + Math.random() * 0.6,
                        shade: 0.45 + Math.random() * 0.4 });
    }
  }

  // n tufts of wool thrown up, drifting down and lying about for a while
  wool(x, y, n = 160) {
    for (let i = 0; i < n && this.drops.length < GORE_MAX; i++) {
      const a = Math.random() * Math.PI * 2, h = 3 + Math.random() * 20;
      this.drops.push({ x, y, z: 1.5, vx: Math.cos(a) * h, vy: Math.sin(a) * h, vz: 8 + Math.random() * 16,
                        size: 0.5 + Math.random() * 0.8, shade: 0.75 + Math.random() * 0.25, fur: true,
                        bloody: Math.random() < 0.25, spin: Math.random() * 6, rest: FUR_REST * (0.6 + Math.random() * 0.4) });
    }
  }

  // land(x, y, size): a drop reached the ground
  update(dt, land) {
    const m = this.m, s = new THREE.Vector3(), p = new THREE.Vector3();
    let k = 0;
    for (const d of this.drops) {
      if (d.fur) {
        this.drift(d, dt);
        if (d.dead) continue;
        this.q.setFromAxisAngle(UP_Z, d.spin);
        const w = d.size * Math.min(1, d.rest / 1.5);
        this.mesh.setMatrixAt(k, m.compose(p.set(d.x, d.y, d.z), this.q, s.set(w * 1.3, w * 0.8, 1)));
        this.mesh.instanceColor.setXYZ(k++, d.shade, d.shade * (d.bloody ? 0.3 : 0.95), d.shade * (d.bloody ? 0.3 : 0.86));
        continue;
      }
      d.vz -= GRAVITY * dt;
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      d.z += d.vz * dt;
      if (d.z <= 0.05) {
        d.dead = true;
        land(d.x, d.y, d.size);
        continue;
      }
      const stretch = 1 + Math.min(2.5, Math.hypot(d.vx, d.vy) * 0.2);   // streaks along the way it flies
      p.set(d.x, d.y, d.z);
      this.q.setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.atan2(d.vy, d.vx));
      s.set(d.size * stretch, d.size, 1);
      m.compose(p, this.q, s);
      this.mesh.setMatrixAt(k, m);
      this.mesh.instanceColor.setXYZ(k, 0.75 * d.shade + 0.1, 0.02, 0.04);
      k++;
    }
    this.drops = this.drops.filter(d => !d.dead);
    this.mesh.count = k;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.instanceColor.needsUpdate = true;
  }

  // a tuft of wool: slowed by the air, then lying where it fell
  drift(d, dt) {
    if (d.z <= 0.12) {
      d.rest -= dt;
      d.dead = d.rest <= 0;
      return;
    }
    const drag = Math.exp(-2.2 * dt);
    d.vx *= drag;
    d.vy *= drag;
    d.vz = Math.max(-3.5, d.vz - 16 * dt);
    d.x += d.vx * dt;
    d.y += d.vy * dt;
    d.z = Math.max(0.12, d.z + d.vz * dt);
    d.spin += dt * 2;
  }

  clear() {
    this.drops = [];
    this.mesh.count = 0;
  }
}
