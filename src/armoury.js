// The weapon shop in the Palača Urbanc by Tromostovje (maps.js, `armoury`): a hall (hall.js) where stopping at one of the counters opens that
// player's menu of special weapons (counter.js). On a map that has it, a battle's weapons are sold only here (Game.toggleDesk).
import * as THREE from '../vendor/three.module.js';
import { part, pivot, BALL, BOX, CONE, DRUM } from './rig.js';
import { Hall, roadSign, texture } from './hall.js';
import { DinoRig } from './monsters.js';
import { MAP } from './maps.js';
import { Counter } from './counter.js';

export class Armoury extends Hall {
  constructor(game) { super(game, MAP.armoury, 'armoury'); }

  // four along the south wall and four along the north one, the way in between them. Numbered like the mechanic's: odd ones left,
  // even ones right, the nearer to the edge first
  places() {
    const [x0, y0, x1, y1] = this.room, out = x0 + 3.7, step = 5.8, far = x1 - 3.6;
    return [y0 + 4.1, y1 - 4.1].flatMap(y => [[out, y], [far, y], [out + step, y], [far - step, y]]);
  }

  // all of the floor but the far end between the bays: that is the shopkeeper's
  rooms([x0, y0, x1, y1]) {
    const mid = this.at.door[1], nook = this.room[2] - 3.3;
    return [[x0, y0, nook, y1], [x0, y0, x1, mid - 3.9], [x0, mid + 3.9, x1, y1]];
  }

  menu(p) { return new Counter(this.game, p); }

  // the shopkeeper turns to whoever is buying and waves a shell about
  animate(busy, dt) {
    const { time } = this.game;
    this.face(this.man, this.manAt, busy, dt);
    this.arm.rotation.y = busy ? -0.6 + Math.sin(time * 5) * 0.35 : Math.sin(time * 1.4) * 0.1;
  }

  // the dinosaur's statue is a rig of its own, as it has joints
  build() {
    super.build();
    const s = this.statue = new DinoRig(this.game.scene, true), [x, y] = this.statueAt, k = 0.46;
    s.update(x, y, Math.PI / 2, 0.6, 0, { gape: 0.7 });
    s.root.position.z = 0.75;
    s.root.scale.setScalar(k);
    s.neck.rotation.z = 0.6;      // it looks at whoever comes in
    s.tail.forEach(o => { o.rotation.z = 0.17; });
    this.inner.root.add(s.root, this.poster);
  }

  // on the counters rockets, bombs, mines and shells of every kind; at the far end, where tanks don't get (`areas`), the shopkeeper before a bronze
  // dinosaur, and Santa's poster
  furnish(root, look, w) {
    const [x0, y0, x1, y1] = this.room, mid = this.at.door[1];
    const cream = look('#ded6c2', { grain: 0.08 }), green = look('#3f5a3c', { grain: 0.1 }), wood = look('#7a5230', { grain: 0.3 }), steel = look('#9aa2ac', { gloss: 0.5 });
    const dark = look('#2c2f35'), red = look('#d0342a', { gloss: 0.3 }), brass = look('#e0b040', { gloss: 0.7 }), olive = look('#66703a', { grain: 0.2 }), blue = look('#4fc3ff', { gloss: 0.8 });
    const white = look('#f2f0ea', { gloss: 0.3 }), yellow = look('#f5c518', { gloss: 0.4 }), black = look('#1b1c20', { gloss: 0.7 }), orange = look('#ff8a1e', { gloss: 0.5 }), navy = look('#2a5fb8', { gloss: 0.4 });
    this.wallParts(root, cream, green, w);

    // things that lie, nose towards angle a: l long, r thick
    const lying = (x, y, z, a) => { const o = pivot(root, x, y, z); o.rotation.z = a; return o; };
    const tube = (o, c, x, l, r) => { part(o, DRUM, c, [x, 0, 0], [r, r, l]).rotation.y = Math.PI / 2; };
    const nose = (o, c, x, l, r) => { part(o, CONE, c, [x, 0, 0], [r, r, l]).rotation.y = Math.PI / 2; };
    const fins = (o, c, x, l, r) => { part(o, BOX, c, [x, 0, 0], [l, r * 2, 0.05]); part(o, BOX, c, [x, 0, 0], [l, 0.05, r * 2]); };
    const rocket = (x, y, a, l, r, body, tip, fin, bands = []) => {
      const o = lying(x, y, 1.1 + r * 1.5, a);
      tube(o, body, -l * 0.1, l * 0.7, r);
      nose(o, tip, l * 0.25, l * 0.27, r);
      fins(o, fin, -l * 0.36, l * 0.2, r * 2.1);
      nose(o, dark, -l * 0.5, l * 0.1, r * 0.8);
      bands.forEach(([at, c]) => tube(o, c, at * l, l * 0.07, r * 1.04));
    };
    const bomb = (x, y, a, l, r, body, ring) => {   // dropped from a plane: a fat body, a ring and a boxed tail
      const o = lying(x, y, 1.1 + r, a);
      part(o, BALL, body, [l * 0.1, 0, 0], [l * 0.4, r, r]);
      tube(o, ring, l * 0.25, l * 0.05, r * 0.96);
      nose(o, body, -l * 0.5, l * 0.45, r * 0.5);
      fins(o, body, -l * 0.42, l * 0.18, r);
    };
    const round = (x, y, r) => {                    // as in cartoons: black, a fuse, a spark
      part(root, BALL, black, [x, y, 1.05 + r], [r, r, r]);
      part(root, DRUM, steel, [x, y, 1.05 + r * 2], [r * 0.3, r * 0.3, r * 0.3]);
      part(root, BOX, wood, [x + r * 0.35, y, 1.05 + r * 2.25], [r * 0.9, 0.07, 0.07]);
      part(root, BALL, orange, [x + r * 0.85, y, 1.05 + r * 2.3], [r * 0.24, r * 0.24, r * 0.24]);
      part(root, BALL, yellow, [x + r * 0.85, y, 1.05 + r * 2.5], [r * 0.13, r * 0.13, r * 0.13]);
    };
    const show = [
      // the south wall: four rockets, no two alike; round bombs; the biggest rocket; shells, upright
      (x, y) => {
        rocket(x - 1.7, y, Math.PI / 2, 1.5, 0.2, red, white, white, [[0, white]]);
        rocket(x - 0.6, y, Math.PI / 2, 1.35, 0.27, yellow, black, black, [[-0.1, black], [0.1, black]]);
        rocket(x + 0.55, y, Math.PI / 2, 1.5, 0.15, navy, orange, orange);
        rocket(x + 1.65, y, Math.PI / 2, 1.4, 0.24, olive, red, dark, [[0.15, yellow]]);
      },
      (x, y) => { round(x - 1.6, y, 0.52); round(x - 0.4, y, 0.4); round(x + 0.6, y, 0.3); round(x + 1.6, y, 0.46); },
      (x, y) => rocket(x, y, 0, 4.5, 0.4, white, red, red, [[-0.2, red], [0, red], [0.18, black]]),
      (x, y) => {
        for (let e = -1.8; e < 2; e += 0.45) {
          part(root, DRUM, brass, [x + e, y, 1.35], [0.15, 0.15, 0.55]);
          part(root, CONE, steel, [x + e, y, 1.62], [0.15, 0.15, 0.35]);
        }
      },
      // the north wall: plane's bombs; mines; one huge bomb; tesla coils and dynamite
      (x, y) => { bomb(x - 1.5, y, -Math.PI / 2, 1.5, 0.3, olive, yellow); bomb(x - 0.5, y, -Math.PI / 2, 1.5, 0.3, steel, red); bomb(x + 0.5, y, -Math.PI / 2, 1.5, 0.3, navy, white); bomb(x + 1.5, y, -Math.PI / 2, 1.5, 0.3, orange, black); },
      (x, y) => {
        for (const e of [-1.4, 0, 1.4]) {
          part(root, DRUM, olive, [x + e, y, 1.2], [0.45, 0.45, 0.26]);
          part(root, BALL, red, [x + e, y, 1.36], [0.14, 0.14, 0.12]);
        }
      },
      (x, y) => bomb(x, y, Math.PI, 4.2, 0.6, olive, yellow),
      (x, y) => {
        for (const e of [-1.7, 1.7]) {
          part(root, DRUM, steel, [x + e, y, 1.4], [0.16, 0.16, 0.7]);
          part(root, BALL, blue, [x + e, y, 1.9], [0.32, 0.32, 0.32]);
        }
        for (const e of [-0.5, 0.5]) {
          for (const d of [-0.2, 0, 0.2]) part(root, DRUM, red, [x + e + d, y, 1.22], [0.1, 0.1, 0.9]).rotation.x = Math.PI / 2;
          part(root, BOX, black, [x + e, y, 1.25], [0.64, 0.16, 0.24]);
          part(root, DRUM, white, [x + e, y, 1.4], [0.17, 0.17, 0.06]);
        }
      },
    ];
    this.bays.forEach(([x, by], k) => {
      const y = by < mid ? y0 + 0.75 : y1 - 0.75;
      part(root, BOX, wood, [x, y, 0.5], [4.8, 1.2, 1.0]);                    // a counter for each bay
      part(root, BOX, dark, [x, y, 1.03], [5.0, 1.35, 0.08]);
      show[k](x, y);
    });

    const [sx, sy] = this.statueAt = [x1 - 1.05, mid + 1.5], stone = look('#b9b4a8', { grain: 0.15 });
    part(root, BOX, stone, [sx, sy, 0.3], [1.9, 4.4, 0.6]);
    part(root, BOX, look('#8f8a80', { grain: 0.15 }), [sx, sy, 0.68], [1.6, 4.1, 0.16]);
    part(root, BOX, brass, [sx - 0.97, sy, 0.35], [0.06, 1.4, 0.3]);

    // on an easel leaning back, so it shows from above
    const o = pivot(root, x1 - 1.6, mid - 2.35, 1.1), pw = 2.5, ph = 2.9;
    o.rotation.x = 0.5;
    part(o, BOX, wood, [0, 0, -0.06], [pw + 0.24, ph + 0.24, 0.1]);
    const poster = new THREE.Mesh(new THREE.PlaneGeometry(pw, ph), new THREE.MeshBasicMaterial({ map: santaPoster() }));
    poster.position.copy(o.position).add(new THREE.Vector3(0, 0, 0.03));
    poster.rotation.x = o.rotation.x;
    this.poster = poster;

    this.manAt = [x1 - 2.6, mid + 0.4];
    [this.man, this.arm] = this.person(root, look, ...this.manAt, { body: '#4c5a2e', cap: '#2c3a20', trim: '#e0b040', hair: '#8a8a88' });
    part(this.arm, BOX, brass, [0.9, 0, 0], [0.55, 0.2, 0.2]);
    part(this.arm, CONE, steel, [1.17, 0, 0], [0.1, 0.1, 0.35]).rotation.y = Math.PI / 2;
  }

  // floorboards, and a red carpet from the door
  floorPaint(g, W, H, at) {
    g.fillStyle = '#8d6a45';
    g.fillRect(0, 0, W, H);
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let y = 0; y < H; y += 0.6) {
      for (let x = -rnd() * 4; x < W; x += 4) {
        g.fillStyle = ['#8a6641', '#94714b', '#7f5d3a', '#8f6b45'][Math.floor(rnd() * 4)];
        g.fillRect(x + 0.03, y + 0.03, 3.94, 0.54);
      }
    }
    const [, y] = at(this.at.door);
    g.fillStyle = '#d8a93a';
    g.fillRect(0, y - 1.6, W - 2, 3.2);
    g.fillStyle = '#9c2430';
    g.fillRect(0, y - 1.4, W - 2.2, 2.8);
  }

  // cross hairs
  signTexture() {
    return roadSign(g => {
      g.lineWidth = 17;
      g.beginPath();
      g.arc(0, 0, 62, 0, 7);
      g.stroke();
      for (let k = 0; k < 4; k++) {
        g.rotate(Math.PI / 2);
        g.fillRect(-8, 30, 16, 66);
      }
      g.beginPath();
      g.arc(0, 0, 11, 0, 7);
      g.fill();
    });
  }
}

// bad Santa (coop.js) as the shop would have him: in dark glasses
const santaPoster = () => texture(500, 580, g => {
  const ball = (x, y, rx, ry, css, a = 0) => { g.fillStyle = css; g.beginPath(); g.ellipse(x, y, rx, ry, a, 0, 7); g.fill(); };
  const sky = g.createRadialGradient(250, 270, 30, 250, 270, 380);
  sky.addColorStop(0, '#ffd75a');
  sky.addColorStop(1, '#e0621e');
  g.fillStyle = sky;
  g.fillRect(0, 0, 500, 580);
  g.fillStyle = 'rgba(255, 240, 170, 0.45)';   // rays
  for (let k = 0; k < 12; k++) {
    g.beginPath();
    g.moveTo(250, 270);
    g.arc(250, 270, 480, k * Math.PI / 6, k * Math.PI / 6 + 0.24);
    g.fill();
  }
  ball(250, 520, 190, 130, '#c3202c');                       // shoulders
  ball(250, 345, 135, 145, '#f7f4ee');                       // beard
  for (const [x, y] of [[140, 380], [185, 440], [250, 468], [315, 440], [360, 380]]) ball(x, y, 46, 46, '#f7f4ee');
  ball(250, 265, 105, 95, '#f0b48c');
  g.fillStyle = '#d3222f';                                   // cap
  g.beginPath();
  g.moveTo(135, 205); g.quadraticCurveTo(170, 50, 300, 62); g.quadraticCurveTo(400, 80, 420, 190); g.quadraticCurveTo(375, 140, 345, 150); g.lineTo(365, 205);
  g.fill();
  ball(422, 205, 33, 33, '#fff');
  g.fillStyle = '#fff';
  g.beginPath();
  g.roundRect(118, 180, 264, 50, 25);
  g.fill();
  g.fillStyle = '#15161a';                                   // dark glasses
  g.beginPath();
  g.roundRect(152, 244, 88, 54, 16); g.roundRect(260, 244, 88, 54, 16); g.rect(235, 250, 30, 12);
  g.fill();
  g.strokeStyle = 'rgba(255, 255, 255, 0.75)';
  g.lineWidth = 7;
  for (const x of [170, 278]) { g.beginPath(); g.moveTo(x, 284); g.lineTo(x + 24, 256); g.stroke(); }
  ball(250, 312, 25, 21, '#e5705c');
  ball(205, 340, 54, 22, '#fff', -0.25);
  ball(295, 340, 54, 22, '#fff', 0.25);
  ball(250, 382, 32, 15, '#7c1a20');
  g.fillStyle = '#8f1420';
  g.fillRect(0, 486, 500, 94);
  g.font = '900 74px sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = '#ffe27a';
  g.fillText('HO HO HO!', 250, 536, 460);
  g.strokeStyle = '#fff';
  g.lineWidth = 14;
  g.strokeRect(7, 7, 486, 566);
});
