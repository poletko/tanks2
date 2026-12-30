// The 3D tank, facing +x: hull with running treads, and a turret whose barrel kicks back when it fires. In units of
// Tank Arena's 10 px, as the sprites were (the hull 4 x 4, the barrel reaching 2.9), scaled by the game. Parts from the
// mechanic (parts.js) change it: another vehicle altogether (`BODIES`: a buggy, a heavy tank), wheels, wide tracks, a big engine, a wing for the long gears, twin barrels, a
// sight that aims by itself or a tesla coil, a repair kit, an aerial. The guns won with achievements each look their own way
// (`GUNS`), and a sticker lies on the turret's roof.
import * as THREE from '../vendor/three.module.js';
import { STANDARD, camoOf } from './parts.js';
import { Rig, part, pivot, BALL, BOX, CONE, DRUM } from './rig.js';
import { stickerMesh } from './sticker.js';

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
const HOOP = new THREE.TorusGeometry(1, 0.14, 6, 20);   // lying flat
const RIM = new THREE.TorusGeometry(1, 0.22, 6, 18).rotateX(Math.PI / 2);

const TUB = slab([[-1.75, 0.55], [0.9, 0.42], [2.05, 0.62], [2.0, 0.78], [0.9, 1.12], [-1.2, 1.18], [-1.9, 0.95]], 1.5);
const BULK = slab([[-2.0, 0.38], [1.75, 0.38], [2.2, 0.85], [1.5, 1.34], [-2.05, 1.34], [-2.2, 0.85]], 2.4);
const BIG_TREAD = slab([[-2.15, 0.6], [-1.65, 0.03], [1.65, 0.03], [2.2, 0.62], [1.85, 1.12], [-1.85, 1.12]], 0.95);

// The other vehicles: all under the turret. p(geometry, look, place, size): a part of the hull; fit: `under` still shows; k: the looks
const BODIES = {
  // a low tub on four big wheels, a frame of tubes, the engine open at the back
  buggy(p, fit, k) {
    const { main, light, dark, steel, black, tread, lamp, tail, chrome, orange } = k, wide = fit.under === 'wide', wheels = fit.under === 'wheels';
    p(TUB, main, [0, 0, 0]);
    p(BOX, light, [1.35, 0, 0.99], [0.95, 0.34, 0.05]).rotation.y = 0.3;   // a stripe down the nose
    p(BOX, black, [2.05, 0, 0.6], [0.12, 1.9, 0.14]);                   // bull bar
    for (const s of [-1, 1]) {
      for (const [x, r] of [[1.35, 0.68], [-1.35, 0.8]]) {
        const w = wide ? 0.95 : 0.62, y = s * (wide ? 1.68 : 1.58);
        p(WHEEL, tread, [x, y, r], [r, w, r]);
        for (let i = 0; i < 9; i++) {   // knobs
          const a = i / 9 * Math.PI * 2;
          p(BOX, black, [x + Math.cos(a) * r, y, r + Math.sin(a) * r], [0.17, w * 0.96, 0.17]).rotation.y = -a;
        }
        p(WHEEL, wheels ? orange : chrome, [x, y + s * w * 0.5, r], [r * 0.52, 0.06, r * 0.52]);
        p(WHEEL, steel, [x, y + s * (w * 0.5 + 0.03), r], [r * 0.18, 0.08, r * 0.18]);
        p(BOX, steel, [x, s * 0.95, r], [0.14, 0.7, 0.14]);              // axle, and a spring in orange
        p(TUBE, orange, [x - 0.3 * Math.sign(x), s * 0.98, 1.05], [0.62, 0.12, 0.12]);
      }
      // the frame: along the sides, down to the nose and over the engine
      p(TUBE, light, [-0.1, s * 1.18, 1.3], [2.9, 0.075, 0.075]);
      p(TUBE, light, [1.62, s * 0.95, 1.06], [0.95, 0.075, 0.075]).rotation.set(0, 0.5, -s * 0.5);
      p(TUBE, light, [-1.7, s * 0.95, 1.5], [0.8, 0.075, 0.075]).rotation.set(0, 0.6, s * 0.4);
      p(BALL, lamp, [1.72, s * 0.5, 0.98], [0.2, 0.22, 0.2]);
      p(BOX, tail, [-1.98, s * 0.55, 1.05], [0.08, 0.3, 0.14]);
      p(TUBE, chrome, [-1.95, s * 0.36, 1.42], [0.8, 0.13, 0.13]);        // pipes
      p(TUBE, black, [-2.36, s * 0.36, 1.42], [0.04, 0.09, 0.09]);
    }
    p(BOX, light, [-1.95, 0, 1.72], [0.1, 1.6, 0.1]);
    p(BOX, steel, [-1.6, 0, 1.24], [0.62, 0.7, 0.34]);
    p(BOX, black, [-1.6, 0, 1.43], [0.42, 0.5, 0.06]);
  },
  // long and broad, side skirts, blocks of extra armour, a plough of teeth in front
  heavy(p, fit, k) {
    const { main, light, dark, steel, black, tread, lamp, tail } = k, wide = fit.under === 'wide', wheels = fit.under === 'wheels';
    p(BULK, main, [0, 0, 0]);
    for (const s of [-1, 1]) {
      if (wheels) for (const x of [-1.65, -0.55, 0.55, 1.65]) {
        p(WHEEL, tread, [x, s * 1.72, 0.62], [0.6, 0.85, 0.62]);
        p(WHEEL, steel, [x, s * 2.16, 0.62], [0.34, 0.08, 0.34]);
      } else p(BIG_TREAD, tread, [0, s * 1.72, 0], [1, wide ? 1.35 : 1, 1]);
      const y = s * (wide && !wheels ? 2.4 : 2.24);
      for (const x of [-1.4, -0.47, 0.47, 1.4]) {   // skirt plates, a bolt on each
        p(BOX, main, [x, y, 0.86], [0.86, 0.12, 0.62]);
        p(BALL, steel, [x, y + s * 0.07, 1.0], [0.08, 0.05, 0.08]);
      }
      p(BOX, dark, [0, s * 1.75, 1.18], [3.9, 1.0, 0.12]);
      for (const x of [-1.5, -0.75, 0, 0.75, 1.5]) p(BOX, light, [x, s * 1.78, 1.3], [0.6, 0.72, 0.18]);   // blocks of armour along the fenders
      p(BALL, lamp, [2.02, s * 0.8, 1.12], [0.17, 0.2, 0.17]);
      p(BOX, tail, [-2.2, s * 0.9, 1.05], [0.08, 0.32, 0.16]);
      p(DRUM, steel, [-1.85, s * 0.6, 1.6], [0.17, 0.17, 0.62]);          // upright exhausts
      p(DRUM, black, [-1.85, s * 0.6, 1.92], [0.12, 0.12, 0.03]);
    }
    for (const y of [-0.8, -0.27, 0.27, 0.8]) p(BOX, light, [1.78, y, 1.2], [0.5, 0.44, 0.16]).rotation.y = 0.68;
    p(BOX, steel, [2.32, 0, 0.55], [0.16, 3.6, 0.42]);                    // the plough
    for (let i = -3; i <= 3; i++) p(CONE, steel, [2.36, i * 0.52, 0.5], [0.15, 0.15, 0.4]).rotation.y = Math.PI / 2;
    for (let i = 0; i < 4; i++) p(BOX, black, [-1.5 + i * 0.15, 0, 1.36], [0.07, 0.8, 0.05]);
  },
};

// The barrels of the guns won with achievements (parts.js). p(geometry, look, place, size) adds a part, along x from the turret's front
// at about 0.8 to at most 3; L(colour, gloss): a look, burnt on a wreck; w: the usual ones
const GUNS = {
  // a white column with its flutes, base and capital
  plecnik(p, L, w) {
    const stone = L('#e9e2cf', 0.15), shade = L('#b3a88e'), gold = L('#d8a935', 0.6);
    p(TUBE, stone, [1.8, 0, 0], [1.7, 0.24, 0.24]);
    for (let i = 0; i < 8; i++) p(BOX, shade, [1.8, Math.cos(i * 0.785) * 0.235, Math.sin(i * 0.785) * 0.235], [1.6, 0.05, 0.05]);
    p(TUBE, shade, [1.02, 0, 0], [0.22, 0.4, 0.4]);
    p(TUBE, stone, [1.18, 0, 0], [0.12, 0.33, 0.33]);
    p(TUBE, gold, [2.62, 0, 0], [0.09, 0.32, 0.32]);
    p(BOX, stone, [2.75, 0, 0], [0.2, 0.86, 0.6]);
    p(TUBE, w.black, [2.86, 0, 0], [0.03, 0.19, 0.19]);
  },
  // striped like a candy cane, icicles under the muzzle, a ball of snow behind
  ledomet(p, L, w) {
    const white = L('#f6fbff', 0.4), red = L('#d8232f', 0.4), ice = L('#9fe4ff', 0.8);
    for (let i = 0; i < 8; i++) p(TUBE, i % 2 ? red : white, [0.95 + i * 0.22, 0, 0], [0.22, 0.21, 0.21]);
    p(TUBE, ice, [2.74, 0, 0], [0.3, 0.32, 0.32]);
    p(TUBE, w.black, [2.9, 0, 0], [0.02, 0.2, 0.2]);
    for (const a of [0, 1.26, 2.51, 3.77, 5.03]) p(CONE, ice, [2.6, Math.cos(a) * 0.32, Math.sin(a) * 0.32], [0.09, 0.09, 0.5]).rotation.set(-a + Math.PI / 2, 0, 0);
    p(BALL, white, [1.0, 0, 0.42], [0.38, 0.38, 0.34]);
  },
  // two wide barrels side by side in a wooden stock
  dvocevka(p, L, w) {
    const wood = L('#7a4520', 0.25), brass = L('#d6a23c', 0.6);
    p(BOX, wood, [1.25, 0, -0.05], [0.9, 0.92, 0.42]);
    for (const s of [-1, 1]) {
      p(TUBE, w.steel, [1.95, s * 0.23, 0.06], [1.5, 0.22, 0.22]);
      p(TUBE, brass, [1.75, s * 0.23, 0.06], [0.1, 0.25, 0.25]);
      p(TUBE, brass, [2.66, s * 0.23, 0.06], [0.12, 0.27, 0.27]);
      p(TUBE, w.black, [2.73, s * 0.23, 0.06], [0.02, 0.18, 0.18]);
    }
  },
  // pink and swollen, ring after ring
  gumi(p, L, w) {
    const pink = L('#ff5fc4', 0.5), blue = L('#3fc7ff', 0.5);
    for (let i = 0; i < 6; i++) p(BALL, i % 2 ? blue : pink, [1.05 + i * 0.3, 0, 0], [0.22, 0.34 - i * 0.012, 0.34 - i * 0.012]);
    p(RIM, pink, [2.78, 0, 0], [0.3, 0.45, 0.3]).rotation.z = Math.PI / 2;
    p(TUBE, w.black, [2.76, 0, 0], [0.05, 0.22, 0.22]);
  },
  // long and thin with a telescope on it
  ostro(p, L, w) {
    const green = L('#4d5b34'), glass = L('#7fe3ff', 0.9);
    p(TUBE, green, [1.25, 0, 0], [0.7, 0.2, 0.2]);
    p(TUBE, w.steel, [2.2, 0, 0], [2.2, 0.1, 0.1]);
    for (const s of [-1, 1]) p(BOX, w.black, [3.25, s * 0.13, 0], [0.34, 0.12, 0.16]);
    p(TUBE, w.black, [1.55, 0, 0.36], [1.0, 0.15, 0.15]);
    p(TUBE, w.black, [2.06, 0, 0.36], [0.16, 0.22, 0.22]);
    p(TUBE, glass, [2.15, 0, 0.36], [0.03, 0.18, 0.18]);
  },
  // six golden barrels in a ring, and a drum
  strojnica(p, L, w) {
    const gold = L('#f3c22c', 0.8), deep = L('#a87812', 0.5);
    for (let i = 0; i < 6; i++) p(TUBE, gold, [1.95, Math.cos(i * 1.047) * 0.22, Math.sin(i * 1.047) * 0.22], [1.8, 0.085, 0.085]);
    for (const x of [1.35, 2.0, 2.65]) p(TUBE, deep, [x, 0, 0], [0.12, 0.34, 0.34]);
    p(TUBE, gold, [1.0, 0, 0], [0.45, 0.44, 0.44]);
    p(BOX, deep, [0.95, 0.52, 0.02], [0.45, 0.42, 0.4]);
  },
  // short, very wide, iron bands
  havbica(p, L, w) {
    const iron = L('#3a3d44', 0.35), band = L('#c0762f', 0.5);
    p(TUBE, iron, [1.65, 0, 0.05], [1.5, 0.42, 0.42]);
    for (const x of [1.1, 1.65, 2.15]) p(TUBE, band, [x, 0, 0.05], [0.12, 0.47, 0.47]);
    p(TUBE, iron, [2.45, 0, 0.05], [0.24, 0.52, 0.52]);
    p(TUBE, w.black, [2.58, 0, 0.05], [0.02, 0.36, 0.36]);
  },
  // a violet ray gun: rings growing smaller, a green glowing tip
  vesoljski(p, L, w) {
    const violet = L('#7a3cf0', 0.6), glow = L('#8dff9a', 0.9), silver = L('#cfd6e2', 0.8);
    p(BALL, violet, [1.15, 0, 0.02], [0.5, 0.42, 0.38]);
    p(TUBE, silver, [1.95, 0, 0], [1.4, 0.1, 0.1]);
    [0.42, 0.34, 0.26].forEach((r, i) => p(TUBE, silver, [1.7 + i * 0.32, 0, 0], [0.07, r, r]));
    p(BALL, glow, [2.75, 0, 0], [0.24, 0.24, 0.24]);
    for (const s of [-1, 1]) p(BOX, violet, [0.95, s * 0.5, 0.05], [0.7, 0.1, 0.3]);
  },
  // one barrel forward and one back
  dvosmerni(p, L, w) {
    const white = L('#f2f2f2', 0.4), dark = L('#23242a', 0.4);
    for (const s of [-1, 1]) {
      p(TUBE, s > 0 ? white : dark, [s * 1.8, 0, 0.12], [1.7, 0.17, 0.17]);
      p(TUBE, s > 0 ? dark : white, [s * 1.4, 0, 0.12], [0.3, 0.23, 0.23]);
      p(TUBE, s > 0 ? dark : white, [s * 2.62, 0, 0.12], [0.36, 0.25, 0.25]);
      p(CONE, L('#ff8a1f', 0.3), [s * 1.0, 0, 0.36], [0.2, 0.2, 0.4]).rotation.y = s * Math.PI / 2;
    }
  },
  // a green dragon's neck and head, jaws open round the muzzle
  zmajev(p, L, w) {
    const green = L('#2f9e4a', 0.3), pale = L('#a8d66a', 0.3), bone = L('#f4ecd0', 0.3), eye = L('#ffd21f', 0.9);
    p(TUBE, green, [1.55, 0, 0], [1.4, 0.24, 0.24]);
    for (const x of [1.1, 1.45, 1.8]) p(CONE, pale, [x, 0, 0.2], [0.14, 0.09, 0.34]);
    p(BOX, green, [2.45, 0, 0.17], [0.85, 0.56, 0.24]);
    p(BOX, pale, [2.4, 0, -0.2], [0.7, 0.46, 0.13]);
    p(TUBE, w.black, [2.5, 0, 0], [0.5, 0.15, 0.15]);
    for (const s of [-1, 1]) {
      p(BALL, eye, [2.3, s * 0.24, 0.33], [0.12, 0.1, 0.1]);
      p(CONE, bone, [2.05, s * 0.2, 0.26], [0.09, 0.09, 0.55]).rotation.y = -0.9;
      p(CONE, bone, [2.8, s * 0.2, 0.08], [0.05, 0.05, 0.2]).rotation.x = Math.PI;
    }
  },
};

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
    const other = BODIES[fit.body];
    if (other) other((...a) => part(hull, ...a), fit, { main, light, dark, steel, black, tread, lamp, tail, chrome, orange });
    else part(hull, HULL, main, [0, 0, 0]);
    if (!other) for (const s of [-1, 1]) {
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
    if (!other) for (let i = 0; i < 4; i++) part(hull, BOX, black, [-1.55 + i * 0.16, 0, 1.22], [0.08, 0.85, 0.05]);   // engine grille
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
    if (!other) part(hull, BOX, dark, [1.42, 0, 1.08], [0.1, 1.7, 0.14]);   // splash board on the nose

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
    if (fit.body === 'heavy') {   // thick plates round the turret
      for (const s of [-1, 1]) {
        part(top, BOX, main, [0.15, s * 1.12, 1.48], [1.3, 0.24, 0.46]);
        part(top, BOX, light, [0.72, s * 0.78, 1.52], [0.5, 0.42, 0.5]).rotation.z = -s * 0.55;
      }
      part(top, BOX, main, [-1.32, 0, 1.52], [0.36, 1.5, 0.44]);
    }
    const badge = !burnt && fit.sticker && fit.sticker !== 'std';
    if (badge) part(top, DRUM, black, [-0.12, fit.extra === 'aim' ? 0.18 : 0, 1.85], [0.86, 0.86, 0.06]);   // the sticker's rim, in place of the hatch
    else {
      part(top, DRUM, dark, [-0.25, 0.32, 1.85], [0.34, 0.34, 0.1]);   // hatch
      part(top, DRUM, main, [-0.25, 0.32, 1.9], [0.25, 0.25, 0.08]);
    }
    if (fit.extra === 'aim') {   // a big sight with a red eye, on a ring
      const eye = this.look(burnt ? '#222222' : '#ff2a1c', { gloss: 0.7 });
      part(top, DRUM, black, [0.3, -0.42, 1.86], [0.36, 0.36, 0.1]);
      part(top, BOX, steel, [0.3, -0.42, 2.08], [0.62, 0.46, 0.36]);
      part(top, BALL, eye, [0.62, -0.42, 2.08], [0.16, 0.18, 0.16]);
      part(top, BOX, eye, [0.24, -0.42, 2.27], [0.3, 0.12, 0.03]);   // seen from above
    } else if (!badge) part(top, BOX, steel, [0.3, -0.4, 1.86], [0.22, 0.2, 0.14]);     // sight
    if (fit.extra === 'tesla') {   // a coil with a glowing ball
      const copper = this.look(burnt ? '#1d1b1a' : '#c8743a', { gloss: 0.6 }), spark = this.look(burnt ? '#222222' : '#9fe0ff', { gloss: 0.7 });
      part(top, DRUM, black, [-1.08, 0.22, 1.7], [0.42, 0.42, 0.16]);
      for (const k of [0, 1, 2]) part(top, DRUM, copper, [-1.08, 0.22, 1.92 + k * 0.24], [0.34 - k * 0.05, 0.34 - k * 0.05, 0.13]);
      part(top, DRUM, steel, [-1.08, 0.22, 2.1], [0.13, 0.13, 0.7]);
      part(top, BALL, spark, [-1.08, 0.22, 2.66], [0.3, 0.3, 0.3]);
    }
    if (fit.extra === 'teleport') {   // a ring round a glowing violet ball
      const glow = this.look(burnt ? '#222222' : '#b07cff', { gloss: 0.9 });
      part(top, DRUM, black, [-1.08, 0.22, 1.7], [0.46, 0.46, 0.16]);
      part(top, DRUM, steel, [-1.08, 0.22, 1.95], [0.1, 0.1, 0.5]);
      part(top, BALL, glow, [-1.08, 0.22, 2.35], [0.28, 0.28, 0.28]);
      part(top, HOOP, chrome, [-1.08, 0.22, 2.35], [0.55, 0.55, 0.55]);
    }
    if (fit.extra === 'letalo') {   // a little plane on a stand, nose forward
      part(top, DRUM, black, [-1.0, 0.1, 1.7], [0.42, 0.42, 0.14]);
      part(top, DRUM, steel, [-1.0, 0.1, 1.95], [0.08, 0.08, 0.5]);
      part(top, TUBE, light, [-1.0, 0.1, 2.25], [1.5, 0.15, 0.15]);
      part(top, BOX, light, [-0.8, 0.1, 2.25], [0.4, 1.9, 0.07]);
      part(top, BOX, light, [-1.65, 0.1, 2.28], [0.25, 0.75, 0.07]);
      part(top, BOX, orange, [-0.22, 0.1, 2.25], [0.06, 0.75, 0.12]);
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
    } else if (GUNS[fit.gun]) {
      GUNS[fit.gun]((...a) => part(gun, ...a), (color, gloss = 0) => this.look(burnt ? '#23201e' : color, { gloss: burnt ? 0 : gloss }), { steel, black });
    } else {
      part(gun, TUBE, steel, [1.75, 0, 0], [1.9, 0.17, 0.17]);
      part(gun, TUBE, main, [1.3, 0, 0], [0.5, 0.21, 0.21]);
      part(gun, TUBE, black, [2.65, 0, 0], [0.45, 0.25, 0.25]);
    }
    this.bake(`tank:${burnt}:${fit.body},${fit.under},${fit.engine},${fit.gear},${fit.gun},${fit.extra},${fit.repair},${fit.aerial},${badge}`);
    if (badge) {
      const s = stickerMesh(fit.sticker);
      s.position.set(-0.12, fit.extra === 'aim' ? 0.18 : 0, 1.89);
      s.scale.setScalar(0.8);
      top.add(s);
    }
    this.coat(color, fit);
  }

  // its colour and camouflage (rig.js)
  coat(color, fit) {
    this.material.uniforms.paint.value.set(...color.map(v => v / 255));
    this.material.uniforms.camo.value = camoOf(fit);
  }

  // turret: its angle on the map; k: 1, down to 0 as it goes under water; kick: 1 just fired, down to 0
  pose(x, y, angle, turret, { k = 1, dirt = 0, kick = 0, rolled = 0, flash = false } = {}) {
    this.root.position.set(x, y, -(1 - k) * 1.8);
    this.root.rotation.set(0, 0, angle);
    if (k < 1) this.root.rotateY((1 - k) * 0.5);   // nose first
    this.turret.rotation.z = turret - angle;
    this.gun.position.x = -0.45 * kick;
    this.material.uniforms.scroll.value = rolled % 2;   // a whole number of cleats, so it never jumps
    if (dirt > 0 || this.mess) this.soil(dirt);
    this.flash(flash);
  }

  // lumps of dung on it, drying up and falling off in the last seconds
  soil(left) {
    if (!this.mess) {
      const brown = this.look('#5f3c1c', { grain: 0.7 }), dark = this.look('#3d2611', { grain: 0.7 });
      this.mess = [this.root, this.turret].map((on, k) => {
        const g = pivot(on, 0, 0, k ? 1.72 : 1.02);
        for (let i = 0; i < (k ? 7 : 13); i++) {
          const a = i * 2.4 + k, r = (k ? 0.85 : 1.9) * Math.sqrt((i + 0.6) / (k ? 7 : 13)), s = 0.24 + 0.2 * ((i * 0.618) % 1);
          part(g, BALL, i % 3 ? brown : dark, [Math.cos(a) * r, Math.sin(a) * r * 0.95, 0], [s * 1.3, s, k ? 0.16 : 0.24]).rotation.z = a;
        }
        return g;
      });
      this.bake('mess');
    }
    for (const g of this.mess) {
      g.visible = left > 0;
      g.scale.z = Math.min(1, 0.15 + left / 3);
    }
  }
}
