// The mechanic's workshop in the Franciscan church by Tromostovje (maps.js, `garage`): a hall (hall.js) where stopping in one of the bays opens
// that player's menu of parts (workshop.js).
import * as THREE from '../vendor/three.module.js';
import { part, BOX, DRUM } from './rig.js';
import { Hall, roadSign } from './hall.js';
import { MAP } from './maps.js';
import { Workshop } from './workshop.js';

export class Garage extends Hall {
  constructor(game) { super(game, MAP.garage, 'garage'); }

  // four rows of two: one for each possible player
  places() {
    const [x0, y0, x1] = this.room;
    return [6, 12.6, 19.2, 25.8].flatMap(y => [[x0 + 4.8, y0 + y], [x1 - 4.8, y0 + y]]);
  }

  menu(p) { return new Workshop(this.game, p); }

  // the mechanic turns to whoever he is working for and swings his spanner
  animate(busy, dt) {
    const { time } = this.game;
    this.face(this.man, this.manAt, busy, dt);
    this.arm.rotation.y = busy ? -0.5 + Math.sin(time * 9) * 0.5 : Math.sin(time * 1.6) * 0.12;
    if (busy && Math.random() < dt * 5) this.game.burst(busy.x + (Math.random() - 0.5) * 2, busy.y + (Math.random() - 0.5) * 2, 3, [255, 210, 120], 5, 0.25, 0.7);
  }

  // the cut walls, the bays' lifts, tools along the walls, the mechanic
  furnish(root, look, w) {
    const [x0, y0, x1, y1] = this.room;
    const cream = look('#cdb79a', { grain: 0.08 }), brick = look('#a8543f', { grain: 0.15 }), steel = look('#8a919b', { gloss: 0.4 }), dark = look('#33363d');
    const yellow = look('#f0b41e'), red = look('#c8281e', { gloss: 0.3 }), wood = look('#8a6238', { grain: 0.3 }), rubber = look('#1f1f22', { grain: 0.2 });
    const blue = look('#2f6fb8');
    this.wallParts(root, cream, brick, w);
    this.bays.forEach(([x, y]) => {
      for (const s of [-1, 1]) {
        part(root, BOX, yellow, [x, y + s * 1.2, 0.08], [4.2, 0.75, 0.1]);       // the lift's two rails
        for (const e of [-1, 1]) part(root, BOX, dark, [x + e * 1.9, y + s * 1.2, 0.14], [0.25, 0.75, 0.08]);
        part(root, BOX, red, [x, y + s * 2.25, 0.7], [0.5, 0.35, 1.4]);          // its posts
        part(root, BOX, steel, [x, y + s * 2.25, 1.45], [0.62, 0.5, 0.12]);
      }
    });
    for (const [side, x] of [[1, x0 + 0.55], [-1, x1 - 0.55]]) {
      for (const y of [y0 + 5, y0 + 14, y0 + 23]) {
        part(root, BOX, wood, [x, y, 0.95], [0.9, 3.2, 0.14]);                    // a workbench with tools on it
        for (const e of [-1, 1]) part(root, BOX, dark, [x, y + e * 1.4, 0.45], [0.7, 0.14, 0.9]);
        part(root, BOX, red, [x, y + 0.9, 1.2], [0.6, 0.8, 0.4]);
        part(root, DRUM, steel, [x + side * 0.1, y - 0.5, 1.08], [0.22, 0.22, 0.14]);
        part(root, BOX, steel, [x - side * 0.1, y - 1.1, 1.05], [0.12, 0.8, 0.06]);
      }
      for (let k = 0; k < 3; k++) {
        part(root, new THREE.TorusGeometry(0.42, 0.18, 8, 18), rubber, [x, y0 + 9.6, 0.2 + k * 0.34]);   // tyres
        part(root, DRUM, k === 1 ? yellow : blue, [x, y0 + 18 + k * 0.95, 0.6], [0.42, 0.42, 1.2]);          // oil drums
        part(root, DRUM, dark, [x + 0.15, y0 + 18 + k * 0.95, 1.22], [0.09, 0.09, 0.05]);
      }
    }
    this.manAt = [x0 + 5.8, y1 - 0.95];
    [this.man, this.arm] = this.person(root, look, ...this.manAt, { body: '#2f6fb8', cap: '#c8281e', trim: '#f0b41e', hair: '#4a2c1a' });
    part(this.arm, BOX, steel, [0.95, 0, 0], [0.8, 0.1, 0.08]);
    part(this.arm, new THREE.TorusGeometry(0.14, 0.06, 6, 14, 4.7), steel, [1.42, 0, 0]);
  }

  floorPaint(g, W, H, at) {
    g.fillStyle = '#77787a';
    g.fillRect(0, 0, W, H);
    for (let r = 0; r < H / 2; r++) {
      for (let k = 0; k < W / 2; k++) {
        g.fillStyle = (r + k) % 2 ? '#7f8082' : '#6c6d70';
        g.fillRect(k * 2, r * 2, 2, 2);
      }
    }
    let seed = 11;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let k = 0; k < 26; k++) {   // oil
      g.fillStyle = `rgba(20, 18, 16, ${0.08 + rnd() * 0.16})`;
      g.beginPath();
      g.ellipse(rnd() * W, rnd() * H, 0.2 + rnd() * 0.9, 0.2 + rnd() * 0.6, rnd() * 3, 0, 7);
      g.fill();
    }
    const [ax, ay] = at(this.at.door);   // the way in
    g.strokeStyle = 'rgba(255, 255, 255, 0.5)';
    g.lineWidth = 0.14;
    g.setLineDash([1, 0.8]);
    g.beginPath();
    g.moveTo(ax, ay);
    g.lineTo(ax, 9);
    g.stroke();
  }

  // a plain spanner, as on any workshop's sign
  signTexture() {
    return roadSign(g => {
      g.rotate(Math.PI / 4);
      g.fillRect(-15, -70, 30, 140);
      for (const [y, r] of [[-82, 40], [84, 30]]) {
        g.beginPath();
        g.arc(0, y, r, 0, 7);
        g.fill();
      }
      g.globalCompositeOperation = 'destination-out';
      g.fillRect(-16, -130, 32, 50);   // the open jaw
      g.beginPath();
      g.arc(0, -80, 16, 0, 7);
      g.fill();
      g.beginPath();                 // the ring at the other end
      g.arc(0, 84, 14, 0, 7);
      g.fill();
    });
  }
}
