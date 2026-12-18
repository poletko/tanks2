// The 3D tank, facing +x: hull with running treads, and a turret whose barrel kicks back when it fires. In units of
// Tank Arena's 10 px, as the sprites were (the hull 4 x 4, the barrel reaching 2.9), scaled by the game.
import * as THREE from '../vendor/three.module.js';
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

export class TankModel extends Rig {
  // color: [r, g, b] 0-255; burnt: the wreck
  constructor(scene, color, scale, burnt = false) {
    super(scene);
    const paint = (k, add = 0, o) => {
      const c = color.map(v => Math.min(255, v * k + add) / 255), soot = [0.16, 0.14, 0.12];
      const mix = burnt ? c.map((v, i) => v * 0.16 + soot[i]) : c;
      return this.look(new THREE.Color().setRGB(...mix, THREE.SRGBColorSpace), { grain: burnt ? 0.6 : 0.06, ...o });
    };
    const main = paint(1), light = paint(1.15, 40), dark = paint(0.55), steel = this.look(burnt ? '#1d1b1a' : '#4a4a52', { gloss: 0.4 });
    const black = this.look('#1b1b1f'), tread = this.look('#2e2e33', { tread: !burnt });
    const lamp = this.look(burnt ? '#222222' : '#fff3c0', { gloss: 0.6 }), tail = this.look(burnt ? '#222222' : '#ff3020');
    const hull = this.root;
    hull.scale.setScalar(scale);
    part(hull, HULL, main, [0, 0, 0]);
    for (const s of [-1, 1]) {
      part(hull, TREAD, tread, [0, s * 1.58, 0]);
      part(hull, BOX, dark, [0, s * 1.22, 1.0], [3.3, 0.12, 0.2]);         // fender edge
      part(hull, BOX, dark, [-0.2, s * 1.62, 1.0], [1.0, 0.5, 0.2]);       // a box on the fender
      part(hull, BOX, light, [-0.1, s * 1.06, 1.22], [2.4, 0.1, 0.04]);    // stripe along the deck
      part(hull, BALL, lamp, [1.6, s * 0.85, 1.02], [0.16, 0.16, 0.14]);
      part(hull, BOX, tail, [-1.86, s * 0.95, 1.0], [0.1, 0.22, 0.14]);
      part(hull, TUBE, steel, [-1.75, s * 0.62, 1.22], [0.7, 0.13, 0.13]);   // exhausts
    }
    for (let i = 0; i < 4; i++) part(hull, BOX, black, [-1.55 + i * 0.16, 0, 1.22], [0.08, 0.85, 0.05]);   // engine grille
    part(hull, BOX, dark, [1.42, 0, 1.08], [0.1, 1.7, 0.14]);   // splash board on the nose

    const top = this.turret = pivot(hull, 0, 0, 0);
    part(top, DRUM, black, [0, 0, 1.22], [0.98, 0.98, 0.08]);
    part(top, TURRET, main, [0, 0, 1.47]);
    part(top, CAP, light, [0, 0, 1.76]);
    part(top, BOX, dark, [-1.1, 0, 1.46], [0.5, 1.1, 0.32]);    // stowage at the back
    part(top, BOX, dark, [0.95, 0, 1.46], [0.4, 0.8, 0.36]);    // mantlet
    part(top, DRUM, dark, [-0.25, 0.32, 1.85], [0.34, 0.34, 0.1]);   // hatch
    part(top, DRUM, main, [-0.25, 0.32, 1.9], [0.25, 0.25, 0.08]);
    part(top, BOX, steel, [0.3, -0.4, 1.86], [0.22, 0.2, 0.14]);     // sight
    part(top, DRUM, black, [-0.85, -0.5, 2.0], [0.03, 0.03, 0.9]).rotation.y = -0.35;   // aerial

    const gun = this.gun = pivot(top, 0, 0, 1.46);
    part(gun, TUBE, steel, [1.75, 0, 0], [1.9, 0.17, 0.17]);
    part(gun, TUBE, main, [1.3, 0, 0], [0.5, 0.21, 0.21]);
    part(gun, TUBE, black, [2.65, 0, 0], [0.45, 0.25, 0.25]);
    this.bake(`tank:${color}:${burnt}`);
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
