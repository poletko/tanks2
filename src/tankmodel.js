// The 3D tank, facing +x: hull with running treads, and a turret whose barrel kicks back when it fires. In units of
// Tank Arena's 10 px, as the sprites were (the hull 4 x 4, the barrel reaching 2.9), scaled by the game. Parts from the
// mechanic (parts.js) change it: wheels, wide tracks, a big engine, a wing for the long gears, twin barrels, a
// sight that aims by itself or a tesla coil, a repair kit, an aerial.
import * as THREE from '../vendor/three.module.js';
import { STANDARD, camoOf } from './parts.js';
import { Rig, part, pivot, BALL, BOX, DRUM } from './rig.js';

// a side view (x, z) given a width across y
function slab(points, width) {
  const s = new THREE.Shape(points.map(p => new THREE.Vector2(...p)));
  return new THREE.ExtrudeGeometry(s, { depth: width, bevelEnabled: false }).rotateX(Math.PI / 2).translate(0, width / 2, 0);
}

const HULL = slab([[-1.7, 0.4], [1.6, 0.4], [1.95, 0.75], [1.15, 1.2], [-1.75, 1.2], [-1.9, 0.8]], 2.4);
const TREAD = slab([[-1.95, 0.5], [-1.5, 0.03], [1.5, 0.03], [1.97, 0.5], [1.65, 0.95], [-1.65, 0.95]], 0.8);
const TURRET = new THREE.CylinderGeometry(0.92, 1.14, 0.46, 12).rotateX(Math.PI / 2);
const CAP = new THREE.CylinderGeometry(0.66, 0.92, 0.12, 12).rotateX(Math.PI / 2);
const TUBE = new THREE.CylinderGeometry(1, 1, 1, 10).rotateZ(Math.PI / 2);   // along x, 1 long

const WHEEL = new THREE.CylinderGeometry(1, 1, 1, 18);   // axle across, along y
const RIM = new THREE.TorusGeometry(1, 0.22, 6, 18).rotateX(Math.PI / 2);

export class TankModel extends Rig {
  // color: [r, g, b] 0-255; burnt: the wreck; fit: the parts on it
  constructor(scene, color, scale, burnt = false, fit = STANDARD) {
    super(scene);
    const paint = (k, add = 0) => this.look('#ffffff', { grain: burnt ? 0.6 : 0.06, coat: [k, add / 255, burnt ? 1 : 0] });
    const main = paint(1), light = paint(1.15, 40), dark = paint(0.55), steel = this.look(burnt ? '#1d1b1a' : '#4a4a52', { gloss: 0.4 });
    const black = this.look('#1b1b1f'), tread = this.look('#2e2e33', { tread: !burnt });
    const lamp = this.look(burnt ? '#222222' : '#fff3c0', { gloss: 0.6 }), tail = this.look(burnt ? '#222222' : '#ff3020');
    const chrome = this.look(burnt ? '#1d1b1a' : '#b9c0c9', { gloss: 0.7 }), orange = this.look(burnt ? '#222222' : '#ff8a1f', { gloss: 0.3 });
    const hull = this.root;
    hull.scale.setScalar(scale);
    part(hull, HULL, main, [0, 0, 0]);
    for (const s of [-1, 1]) {
      if (fit.under === 'wheels') {
        for (const x of [-1.3, 0, 1.3]) {
          part(hull, WHEEL, tread, [x, s * 1.62, 0.58], [0.6, 0.66, 0.6]);
          part(hull, WHEEL, steel, [x, s * 1.95, 0.58], [0.34, 0.08, 0.34]);
          part(hull, RIM, light, [x, s * 1.97, 0.58], [0.36, 0.3, 0.36]);
        }
        part(hull, BOX, steel, [0, s * 1.2, 0.5], [3, 0.2, 0.2]);
      } else if (fit.under === 'wide') {
        part(hull, TREAD, tread, [0, s * 1.78, 0], [1.04, 1.6, 1.05]);
        for (const x of [-1.2, -0.4, 0.4, 1.2]) part(hull, BOX, steel, [x, s * 2.43, 0.55], [0.5, 0.08, 0.34]);   // side plates
      } else part(hull, TREAD, tread, [0, s * 1.58, 0]);
      part(hull, BOX, dark, [0, s * 1.22, 1.0], [3.3, 0.12, 0.2]);         // fender edge
      part(hull, BOX, dark, [-0.2, s * 1.62, 1.0], [1.0, 0.5, 0.2]);       // a box on the fender
      part(hull, BOX, light, [-0.1, s * 1.06, 1.22], [2.4, 0.1, 0.04]);    // stripe along the deck
      part(hull, BALL, lamp, [1.6, s * 0.85, 1.02], [0.16, 0.16, 0.14]);
      part(hull, BOX, tail, [-1.86, s * 0.95, 1.0], [0.1, 0.22, 0.14]);
      if (fit.engine === 'strong') {   // chrome pipes sweeping out at the back
        for (const k of [0, 1]) part(hull, TUBE, chrome, [-1.95 - k * 0.12, s * (0.5 + k * 0.42), 1.3], [1.3, 0.17, 0.17]);
        for (const k of [0, 1]) part(hull, TUBE, black, [-2.62 - k * 0.12, s * (0.5 + k * 0.42), 1.3], [0.06, 0.12, 0.12]);
      } else part(hull, TUBE, steel, [-1.75, s * 0.62, 1.22], [0.7, 0.13, 0.13]);   // exhausts
    }
    for (let i = 0; i < 4; i++) part(hull, BOX, black, [-1.55 + i * 0.16, 0, 1.22], [0.08, 0.85, 0.05]);   // engine grille
    if (fit.engine === 'strong') {
      part(hull, BOX, steel, [-1.6, 0, 1.32], [0.75, 0.8, 0.34]);
      part(hull, DRUM, black, [-1.6, 0, 1.52], [0.33, 0.33, 0.08]);   // its fan
      for (const a of [0, 1.05, 2.1]) part(hull, BOX, orange, [-1.6, 0, 1.57], [0.6, 0.09, 0.03]).rotation.z = a;
    }
    if (fit.gear === 'long') {   // a racing wing over the back, high enough for the barrel to pass under
      for (const s of [-1, 1]) {
        part(hull, BOX, dark, [-1.85, s * 1.05, 1.5], [0.24, 0.1, 0.95]);
        part(hull, BOX, dark, [-2.05, s * 1.5, 2.02], [0.72, 0.1, 0.34]);
      }
      part(hull, BOX, main, [-2.05, 0, 2.0], [0.62, 3, 0.1]);
      part(hull, BOX, light, [-2.29, 0, 2.07], [0.14, 3, 0.08]);
      part(hull, BOX, light, [1.3, 0, 1.14], [0.5, 0.3, 0.05]);
    }
    part(hull, BOX, dark, [1.42, 0, 1.08], [0.1, 1.7, 0.14]);   // splash board on the nose

    if (fit.repair === 'auto') {   // a first-aid box with a green cross on the fender
      const white = this.look(burnt ? '#2a2826' : '#f2f2ee'), green = this.look(burnt ? '#222222' : '#1fae4a');
      part(hull, BOX, white, [-1.15, 1.62, 1.32], [0.78, 0.74, 0.36]);
      part(hull, BOX, green, [-1.15, 1.62, 1.52], [0.54, 0.17, 0.05]);
      part(hull, BOX, green, [-1.15, 1.62, 1.52], [0.17, 0.54, 0.05]);
    }

    const top = this.turret = pivot(hull, 0, 0, 0);
    part(top, DRUM, black, [0, 0, 1.22], [0.98, 0.98, 0.08]);
    part(top, TURRET, main, [0, 0, 1.47]);
    part(top, CAP, light, [0, 0, 1.76]);
    part(top, BOX, dark, [-1.1, 0, 1.46], [0.5, 1.1, 0.32]);    // stowage at the back
    part(top, BOX, dark, [0.95, 0, 1.46], [0.4, 0.8, 0.36]);    // mantlet
    part(top, DRUM, dark, [-0.25, 0.32, 1.85], [0.34, 0.34, 0.1]);   // hatch
    part(top, DRUM, main, [-0.25, 0.32, 1.9], [0.25, 0.25, 0.08]);
    if (fit.extra === 'aim') {   // a big sight with a red eye, on a ring
      const eye = this.look(burnt ? '#222222' : '#ff2a1c', { gloss: 0.7 });
      part(top, DRUM, black, [0.3, -0.42, 1.86], [0.36, 0.36, 0.1]);
      part(top, BOX, steel, [0.3, -0.42, 2.08], [0.62, 0.46, 0.36]);
      part(top, BALL, eye, [0.62, -0.42, 2.08], [0.16, 0.18, 0.16]);
      part(top, BOX, eye, [0.24, -0.42, 2.27], [0.3, 0.12, 0.03]);   // seen from above
    } else part(top, BOX, steel, [0.3, -0.4, 1.86], [0.22, 0.2, 0.14]);     // sight
    if (fit.extra === 'tesla') {   // a coil with a glowing ball
      const copper = this.look(burnt ? '#1d1b1a' : '#c8743a', { gloss: 0.6 }), spark = this.look(burnt ? '#222222' : '#9fe0ff', { gloss: 0.7 });
      part(top, DRUM, black, [-1.08, 0.22, 1.7], [0.42, 0.42, 0.16]);
      for (const k of [0, 1, 2]) part(top, DRUM, copper, [-1.08, 0.22, 1.92 + k * 0.24], [0.34 - k * 0.05, 0.34 - k * 0.05, 0.13]);
      part(top, DRUM, steel, [-1.08, 0.22, 2.1], [0.13, 0.13, 0.7]);
      part(top, BALL, spark, [-1.08, 0.22, 2.66], [0.3, 0.3, 0.3]);
    }
    if (fit.aerial === 'avatar') {   // a mast with a dish; the avatar over it is a sprite of the game's (Tank)
      part(top, DRUM, steel, [-0.8, -0.45, 2.3], [0.06, 0.06, 1.3]);
      part(top, DRUM, light, [-0.8, -0.45, 2.98], [0.42, 0.42, 0.07]);
      part(top, BALL, orange, [-0.8, -0.45, 3.1], [0.13, 0.13, 0.13]);
    } else part(top, DRUM, black, [-0.85, -0.5, 2.0], [0.03, 0.03, 0.9]).rotation.y = -0.35;   // aerial

    const gun = this.gun = pivot(top, 0, 0, 1.46);
    if (fit.gun === 'quick') {   // twin barrels with a drum of shells
      for (const s of [-1, 1]) {
        part(gun, TUBE, steel, [1.7, s * 0.27, 0], [1.9, 0.14, 0.14]);
        for (const x of [1.5, 1.85, 2.2]) part(gun, TUBE, dark, [x, s * 0.27, 0], [0.12, 0.2, 0.2]);
        part(gun, TUBE, black, [2.62, s * 0.27, 0], [0.3, 0.19, 0.19]);
      }
      part(gun, TUBE, orange, [1.18, 0, 0.12], [0.42, 0.4, 0.4]);
    } else {
      part(gun, TUBE, steel, [1.75, 0, 0], [1.9, 0.17, 0.17]);
      part(gun, TUBE, main, [1.3, 0, 0], [0.5, 0.21, 0.21]);
      part(gun, TUBE, black, [2.65, 0, 0], [0.45, 0.25, 0.25]);
    }
    this.bake(`tank:${burnt}:${fit.under},${fit.engine},${fit.gear},${fit.gun},${fit.extra},${fit.repair},${fit.aerial}`);
    this.coat(color, fit);
  }

  // its colour and camouflage (rig.js)
  coat(color, fit) {
    this.material.uniforms.paint.value.set(...color.map(v => v / 255));
    this.material.uniforms.camo.value = camoOf(fit);
  }

  // turret: its angle on the map; k: 1, down to 0 as it goes under water; kick: 1 just fired, down to 0
  pose(x, y, angle, turret, { k = 1, kick = 0, rolled = 0, flash = false } = {}) {
    this.root.position.set(x, y, -(1 - k) * 1.8);
    this.root.rotation.set(0, 0, angle);
    if (k < 1) this.root.rotateY((1 - k) * 0.5);   // nose first
    this.turret.rotation.z = turret - angle;
    this.gun.position.x = -0.45 * kick;
    this.material.uniforms.scroll.value = rolled % 2;   // a whole number of cleats, so it never jumps
    this.flash(flash);
  }
}
