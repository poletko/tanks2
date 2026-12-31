// The mechanic's workshop in the Franciscan church by Tromostovje (maps.js, `garage`; only on a map that has one). In a battle and
// its lobby the door is open to tanks: while someone is at it or inside, the roof is off and the walls cut low. Inside nobody fires or is
// hurt (Game.hitTank, update), and stopping in one of the bays opens that player's menu (workshop.js). The shell field
// never opens, so no shell flies in. The drivable room is MARGIN smaller than the walls: tools and the mechanic stand there.
import * as THREE from '../vendor/three.module.js';
import { Rig, part, pivot, BALL, BOX, DRUM } from './rig.js';
import { buildingHeight, hideRoof, setBuildingHeight, Z } from './world.js';
import { MAP } from './maps.js';
import { Workshop } from './workshop.js';

const CUT = 2.2;            // height of the walls while the roof is off, metres
const FOLD = 0.35;          // seconds the roof takes to come off
const MARGIN = 1.3;         // metres between a wall and where tanks can drive
const BAY_R = 2.4;          // this near a bay's middle is in it
const SLOW = 1.5;           // m/s: slower than this has stopped
const NEAR = 7;             // metres before the door at which the roof comes off
const GRACE = 2;            // seconds nobody can hurt a tank that has just come out

export class Garage {
  constructor(game) {
    const at = MAP.garage;
    this.game = game;
    this.open = false;
    this.cut = 0;           // 0 the church as it is, 1 the roof off
    this.i = at ? game.map.buildings.findIndex(b => b.id === at.id) : -1;
    this.ok = this.i >= 0;
    if (!this.ok) return;
    this.at = at;
    const [x0, y0, x1, y1] = this.room = at.room, [dx, dy] = at.door, w = at.width / 2;
    this.floor = [x0 + MARGIN, y0 + 0.6, x1 - MARGIN, y1 - MARGIN - 0.5];
    // four rows of two: one for each possible player
    const lx = x0 + 4.8, rx = x1 - 4.8;
    this.bays = [6, 12.6, 19.2, 25.8].flatMap(y => [[lx, y0 + y], [rx, y0 + y]]);
    const f = this.floor;
    this.areas = [[[f[0], f[1]], [f[2], f[1]], [f[2], f[3]], [f[0], f[3]]],
                  [[dx - w, dy - 3], [dx + w, dy - 3], [dx + w, f[1] + 1], [dx - w, f[1] + 1]]].map(pts => ({ kind: 'open', pts }));
    this.build();
  }

  // open ground for the tank field (Game.refreshArea)
  ground() { return this.open ? this.areas : []; }

  inside(t) {
    if (!this.open) return false;
    const [x0, , x1, y1] = this.room;
    return t.x > x0 && t.x < x1 && t.y > this.at.door[1] && t.y < y1;
  }

  // shut: whoever is still in is put outside
  setOpen(on) {
    if (!this.ok || on === this.open) return;
    const g = this.game, [dx, dy] = this.at.door;
    if (!on) {
      g.players.filter(p => p.tank && this.inside(p.tank)).forEach((p, k) => {
        const c = k % 5, side = (c % 2 ? 1 : -1) * Math.ceil(c / 2);   // five side by side, the others before them
        Object.assign(p.tank, { x: dx + side * 3, y: dy - 4 - Math.floor(k / 5) * 3.5, angle: -Math.PI / 2, turret: -Math.PI / 2, go: 0 });
        p.tank.safe = [p.tank.x, p.tank.y];
      });
      for (const p of g.players) if (p.desk instanceof Workshop) p.desk = null;
    }
    this.open = on;
    this.sign.visible = on;
    this.gate.visible = !on;
    const [x0, , x1, y1] = this.room;
    g.refreshArea([x0, dy - 3, x1, y1], { reach: false });
  }

  update(dt) {
    if (!this.ok) return;
    const g = this.game, [dx, dy] = this.at.door;
    this.setOpen(g.mode === 'battle');
    let busy = null, want = 0;
    for (const p of g.players) {
      const t = p.tank;
      if (!t || !t.alive) continue;
      const inside = this.inside(t);
      if (t.housed && !inside) t.grace = GRACE;
      t.housed = inside;
      if (inside || (this.open && Math.abs(t.x - dx) < NEAR && t.y > dy - NEAR && t.y < dy + 1)) want = 1;
      const bay = inside ? this.bays.findIndex(b => Math.hypot(t.x - b[0], t.y - b[1]) < BAY_R) : -1;
      if (bay !== t.bay) {
        t.bay = bay;
        t.served = false;    // closed by hand: it opens again in another bay, or after leaving this one
        if (p.desk instanceof Workshop) p.desk = null;
      }
      if (bay >= 0 && !t.served && (t.speedNow || 0) < SLOW && !p.padId.startsWith('demo')) this.serve(p);
      if (p.desk instanceof Workshop) busy = t;
    }
    if (want !== this.cut) this.fold(want, dt);
    if (this.cut) this.animate(busy, dt);
  }

  // open player p's menu (the ordinary shop closes)
  serve(p) {
    p.tank.served = true;
    p.desk = new Workshop(this.game, p);
  }

  fold(want, dt) {
    const g = this.game, city = g.world.city, full = buildingHeight(g.map.buildings[this.i], this.i, g.corrections.heights);
    this.cut = want ? Math.min(1, this.cut + dt / FOLD) : Math.max(0, this.cut - dt / FOLD);
    setBuildingHeight(city, this.i, full + (Math.min(CUT, full) - full) * this.cut, !this.cut);
    this.inner.root.visible = this.floorMesh.visible = this.cut > 0;
    if (this.cut === 1) hideRoof(city, this.i);
  }

  // the mechanic turns to whoever he is working for and swings his spanner
  animate(busy, dt) {
    const time = this.game.time, m = this.man, [mx, my] = this.manAt;
    const want = busy ? Math.atan2(busy.y - my, busy.x - mx) : -Math.PI / 2, d = Math.atan2(Math.sin(want - m.rotation.z), Math.cos(want - m.rotation.z));
    m.rotation.z += Math.max(-4 * dt, Math.min(4 * dt, d));
    this.arm.rotation.y = busy ? -0.5 + Math.sin(time * 9) * 0.5 : Math.sin(time * 1.6) * 0.12;
    if (busy && Math.random() < dt * 5) this.game.burst(busy.x + (Math.random() - 0.5) * 2, busy.y + (Math.random() - 0.5) * 2, 3, [255, 210, 120], 5, 0.25, 0.7);
  }

  // ------------------------------------------------------------------ what it looks like

  build() {
    const g = this.game, scene = g.scene, [x0, y0, x1, y1] = this.room, [dx, dy] = this.at.door, w = this.at.width / 2;
    this.floorMesh = new THREE.Mesh(new THREE.PlaneGeometry(x1 - x0, y1 - dy), new THREE.MeshBasicMaterial({ map: this.floorTexture() }));
    this.floorMesh.position.set((x0 + x1) / 2, (dy + y1) / 2, Z.overlay + 0.006);

    // inside: the cut walls, the bays' lifts, tools along the walls, the mechanic
    const rig = this.inner = new Rig(scene), root = rig.root;
    rig.material.side = THREE.DoubleSide;
    const look = (c, o) => rig.look(c, o);
    const cream = look('#cdb79a', { grain: 0.08 }), brick = look('#a8543f', { grain: 0.15 }), steel = look('#8a919b', { gloss: 0.4 }), dark = look('#33363d');
    const yellow = look('#f0b41e'), red = look('#c8281e', { gloss: 0.3 }), wood = look('#8a6238', { grain: 0.3 }), rubber = look('#1f1f22', { grain: 0.2 });
    const blue = look('#2f6fb8'), skin = look('#eab892'), hair = look('#4a2c1a');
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
    const [mx, my] = this.manAt = [x0 + 5.8, y1 - 0.95], m = this.man = pivot(root, mx, my, 0);
    m.scale.setScalar(1.35);
    for (const s of [-1, 1]) {
      part(m, DRUM, blue, [0, s * 0.2, 0.4], [0.17, 0.17, 0.8]);
      part(m, BOX, rubber, [0.1, s * 0.2, 0.08], [0.45, 0.24, 0.16]);
      part(m, BALL, hair, [0.32, s * 0.09, 1.62], [0.07, 0.13, 0.06]);   // moustache
      part(m, BALL, dark, [0.29, s * 0.1, 1.76], [0.035, 0.035, 0.05]);
    }
    part(m, BALL, blue, [0, 0, 1.05], [0.36, 0.44, 0.48]);
    part(m, BOX, yellow, [0.3, 0, 1.2], [0.1, 0.34, 0.26]);
    part(m, BALL, skin, [0, 0, 1.7], [0.3, 0.29, 0.31]);
    part(m, BALL, skin, [0.32, 0, 1.69], [0.08, 0.08, 0.08]);
    part(m, BALL, red, [-0.03, 0, 1.86], [0.33, 0.32, 0.2]);             // cap
    part(m, BOX, red, [0.33, 0, 1.85], [0.32, 0.4, 0.05]);
    part(m, BALL, skin, [0.2, 0.55, 0.95], [0.11, 0.11, 0.11]);
    part(m, DRUM, blue, [0.08, 0.5, 1.15], [0.12, 0.12, 0.45]);
    const arm = this.arm = pivot(m, 0, -0.48, 1.3);
    part(arm, BOX, blue, [0.25, 0, 0], [0.55, 0.22, 0.22]);
    part(arm, BALL, skin, [0.58, 0, 0], [0.12, 0.12, 0.12]);
    part(arm, BOX, steel, [0.95, 0, 0], [0.8, 0.1, 0.08]);
    part(arm, new THREE.TorusGeometry(0.14, 0.06, 6, 14, 4.7), steel, [1.42, 0, 0]);
    rig.bake('garage');

    // outside: the portal, shut or open, and the way in painted on the square while it is
    const porch = this.porch = new Rig(scene), pr = porch.root, stone = porch.look('#e6dcc8', { grain: 0.08 }), roof = porch.look('#5d4a3e');
    pr.position.set(dx, dy, 0);
    for (const s of [-1, 1]) {
      part(pr, BOX, stone, [s * (w + 0.35), -0.35, 1.9], [0.7, 0.9, 3.8]);
      part(pr, BOX, roof, [s * (w + 0.35), -0.35, 3.9], [0.95, 1.15, 0.2]);
    }
    part(pr, BOX, stone, [0, -0.3, 4.1], [w * 2 + 1.4, 0.7, 0.6]);
    porch.bake('garageporch');
    const gate = this.gate = new THREE.Mesh(new THREE.PlaneGeometry(w * 2, 3.8), new THREE.MeshBasicMaterial({ map: gateTexture() }));
    gate.rotation.x = Math.PI / 2;
    gate.position.set(dx, dy - 0.25, 1.9);
    const hole = new THREE.Mesh(new THREE.PlaneGeometry(w * 2, 3.8), new THREE.MeshBasicMaterial({ color: 0x17130f }));
    hole.rotation.x = Math.PI / 2;
    hole.position.set(dx, dy - 0.2, 1.9);
    this.sign = new THREE.Mesh(new THREE.PlaneGeometry(6, 7.5), new THREE.MeshBasicMaterial({ map: signTexture(), transparent: true, opacity: 0.7, depthWrite: false }));
    this.sign.position.set(dx, dy - 5.6, Z.marks + 0.004);
    this.sign.renderOrder = 1.6;
    scene.add(this.floorMesh, gate, hole, this.sign);
    this.sign.visible = this.floorMesh.visible = this.inner.root.visible = false;
  }

  // the walls cut at CUT: their top, following the church's outline outside and the room inside, and their inner faces
  wallParts(root, top, face, w) {
    const ring = this.game.map.buildings[this.i].o[0].slice(0, -1), [x0, y0, x1, y1] = this.room, [dx] = this.at.door;
    const south = ([, y]) => y < this.at.door[1] + 1;
    // the outline from the door's left corner round the church (whichever way it is listed) to its right one
    const cw = ring.reduce((s, [x, y], k) => { const [u, v] = ring[(k + 1) % ring.length]; return s + x * v - u * y; }, 0) < 0 ? ring : [...ring].reverse();
    const start = cw.findIndex((p, k) => south(p) && p[0] < dx - w && !(south(cw[(k + cw.length - 1) % cw.length]) && cw[(k + cw.length - 1) % cw.length][0] < dx - w));
    const out = [...cw.slice(start), ...cw.slice(0, start)].filter(p => !(south(p) && Math.abs(p[0] - dx) <= w));
    const y = this.at.door[1];
    const inner = [[dx + w, y], [dx + w, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0], [dx - w, y0], [dx - w, y]];
    const shape = new THREE.Shape([...out, ...inner].map(p => new THREE.Vector2(...p)));
    part(root, new THREE.ShapeGeometry(shape), top, [0, 0, CUT + 0.01]);
    for (let k = 0; k < inner.length - 1; k++) {
      const [ax, ay] = inner[k], [bx, by] = inner[k + 1], len = Math.hypot(bx - ax, by - ay), a = Math.atan2(by - ay, bx - ax);
      const wall = part(root, BOX, face, [(ax + bx) / 2, (ay + by) / 2, CUT / 2], [len, 0.06, CUT]);
      wall.rotation.z = a;
    }
  }

  floorTexture() {
    const [x0, , x1, y1] = this.room, y0 = this.at.door[1], S = 24, W = x1 - x0, H = y1 - y0;
    const c = document.createElement('canvas');
    c.width = Math.round(W * S);
    c.height = Math.round(H * S);
    const g = c.getContext('2d');
    g.scale(c.width / W, c.height / H);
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
    const at = ([x, y]) => [x - x0, y1 - y];
    this.bays.forEach((b, k) => {
      const [x, y] = at(b);
      g.fillStyle = 'rgba(30, 32, 36, 0.55)';
      g.fillRect(x - 2.7, y - 2.7, 5.4, 5.4);
      g.strokeStyle = '#ffc928';
      g.lineWidth = 0.18;
      g.strokeRect(x - 2.7, y - 2.7, 5.4, 5.4);
      g.fillStyle = '#ffc928';
      g.font = 'bold 1.5px sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(k + 1, x, y);
    });
    const [ax, ay] = at(this.at.door);   // the way in
    g.strokeStyle = 'rgba(255, 255, 255, 0.5)';
    g.lineWidth = 0.14;
    g.setLineDash([1, 0.8]);
    g.beginPath();
    g.moveTo(ax, ay);
    g.lineTo(ax, 9);
    g.stroke();
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    return tex;
  }
}

function texture(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'));
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

const gateTexture = () => texture(256, 176, g => {
  g.fillStyle = '#5a3c22';
  g.fillRect(0, 0, 256, 176);
  for (let k = 0; k < 8; k++) {
    g.fillStyle = k % 2 ? '#6b4829' : '#614124';
    g.fillRect(k * 32 + 1, 0, 30, 176);
  }
  g.fillStyle = '#2b2320';
  g.fillRect(126, 0, 4, 176);
  for (const y of [28, 130]) g.fillRect(6, y, 244, 9);
});

// a plain spanner, as on any workshop's sign, and a small arrow to the door: worn white road paint
const signTexture = () => texture(256, 320, g => {
  g.fillStyle = g.strokeStyle = '#f4f2ea';
  g.lineWidth = 15;
  g.beginPath();                 // the arrow
  g.moveTo(88, 58);
  g.lineTo(128, 22);
  g.lineTo(168, 58);
  g.stroke();
  g.save();
  g.translate(128, 192);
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
  g.restore();
  g.globalCompositeOperation = 'destination-out';
  let seed = 5;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let k = 0; k < 260; k++) {   // wear
    g.fillStyle = `rgba(0, 0, 0, ${0.2 + rnd() * 0.5})`;
    g.fillRect(rnd() * 256, rnd() * 320, 1 + rnd() * 5, 1 + rnd() * 4);
  }
});
