// A building by Tromostovje that tanks can drive into: the mechanic's (garage.js) and the weapon shop (armoury.js), each only on a map that
// has one (maps.js, `garage`, `armoury`). In a battle and its lobby the door is open: while someone is at it or inside, the roof is off and the
// walls cut low. Inside nobody fires or is hurt (Game.hitTank, update), and stopping in one of the bays opens that player's menu there (`serve`). The
// shell field never opens, so no shell flies in. The drivable room is MARGIN smaller than the walls: what stands along them is there.
// A hall adds its looks: `furnish` (what is inside), `floorPaint`, `signTexture`, `animate`.
import * as THREE from '../vendor/three.module.js';
import { Rig, part, pivot, BALL, BOX, DRUM } from './rig.js';
import { buildingHeight, hideRoof, setBuildingHeight, Z } from './world.js';
import { Workshop } from './workshop.js';

const CUT = 2.2;            // height of the walls while the roof is off, metres
const FOLD = 0.35;          // seconds the roof takes to come off
export const MARGIN = 1.3;  // metres between a wall and where tanks can drive
const BAY_R = 2.4;          // this near a bay's middle is in it
const SLOW = 1.5;           // m/s: slower than this has stopped
const NEAR = 7;             // metres before the door at which the roof comes off
const GRACE = 2;            // seconds nobody can hurt a tank that has just come out

export class Hall {
  // at: { id, door: the middle of it, width, room: x0, y0, x1, y1 between the walls, west: the door is in the west wall, not the south one };
  // kind: what its models are kept under
  constructor(game, at, kind) {
    this.game = game;
    this.kind = kind;
    this.open = false;
    this.cut = 0;           // 0 the building as it is, 1 the roof off
    this.i = at ? game.map.buildings.findIndex(b => b.id === at.id) : -1;
    this.ok = this.i >= 0;
    if (!this.ok) return;
    this.at = at;
    this.out = at.west ? [-1, 0] : [0, -1];   // from the door to the street
    const [x0, y0, x1, y1] = this.room = at.room, [dx, dy] = at.door, w = at.width / 2, [ox, oy] = this.out;
    const f = this.floor = at.west ? [x0 + 0.6, y0 + MARGIN + 0.5, x1 - MARGIN, y1 - MARGIN - 0.5] : [x0 + MARGIN, y0 + 0.6, x1 - MARGIN, y1 - MARGIN - 0.5];
    this.bays = this.places();
    const rect = (a, b, c, d) => ({ kind: 'open', pts: [[a, b], [c, b], [c, d], [a, d]] });
    this.areas = [...this.rooms(f).map(r => rect(...r)), at.west ? rect(dx + ox * 3, dy - w, f[0] + 1, dy + w) : rect(dx - w, dy + oy * 3, dx + w, f[1] + 1)];
    this.build();
  }

  // the rectangles of the floor tanks can drive on
  rooms(floor) { return [floor]; }

  // open ground for the tank field (Game.refreshArea)
  ground() { return this.open ? this.areas : []; }

  inside(t) {
    if (!this.open) return false;
    const [x0, y0, x1, y1] = this.room, [dx, dy] = this.at.door;
    return t.x > (this.at.west ? dx : x0) && t.x < x1 && t.y > (this.at.west ? y0 : dy) && t.y < y1;
  }

  // metres out of the door, and to its side
  fromDoor(x, y) {
    const [ox, oy] = this.out, [dx, dy] = this.at.door;
    return [(x - dx) * ox + (y - dy) * oy, (y - dy) * ox - (x - dx) * oy];
  }

  // shut: whoever is still in is put outside
  setOpen(on) {
    if (!this.ok || on === this.open) return;
    const g = this.game, [dx, dy] = this.at.door, [ox, oy] = this.out, a = Math.atan2(oy, ox);
    if (!on) {
      g.players.filter(p => p.tank && this.inside(p.tank)).forEach((p, k) => {
        const c = k % 5, side = (c % 2 ? 1 : -1) * Math.ceil(c / 2) * 3, far = 4 + Math.floor(k / 5) * 3.5;   // five side by side, the others before them
        Object.assign(p.tank, { x: dx + ox * far - oy * side, y: dy + oy * far + ox * side, angle: a, turret: a, go: 0 });
        p.tank.safe = [p.tank.x, p.tank.y];
        if (p.desk instanceof Workshop) p.desk = null;
      });
    }
    this.open = on;
    this.sign.visible = on;
    this.gate.visible = !on;
    const [x0, y0, x1, y1] = this.room;
    g.refreshArea([Math.min(x0, dx + ox * 3), Math.min(y0, dy + oy * 3), x1, y1], { reach: false });
  }

  update(dt) {
    if (!this.ok) return;
    const g = this.game;
    this.setOpen(g.mode === 'battle');
    let busy = null, want = 0;
    for (const p of g.players) {
      const t = p.tank;
      if (!t || !t.alive) continue;
      const inside = this.inside(t), [far, side] = this.fromDoor(t.x, t.y);
      if (inside || (this.open && Math.abs(side) < NEAR && far < NEAR && far > -1)) want = 1;
      if (t.housed && t.housed !== this) continue;   // in the other one
      if (t.housed && !inside) t.grace = GRACE;
      t.housed = inside ? this : null;
      const bay = inside ? this.bays.findIndex(b => Math.hypot(t.x - b[0], t.y - b[1]) < BAY_R) : -1;
      if (bay !== t.bay) {
        t.bay = bay;
        t.served = false;    // closed by hand: it opens again in another bay, or after leaving this one
        if (p.desk instanceof Workshop) p.desk = null;
      }
      if (bay >= 0 && !t.served && (t.speedNow || 0) < SLOW && !p.padId.startsWith('demo')) this.serve(p);
      if (inside && p.desk instanceof Workshop) busy = t;
    }
    if (want !== this.cut) this.fold(want, dt);
    if (this.cut) this.animate(busy, dt);
  }

  // open player p's menu (the ordinary questions close)
  serve(p) {
    p.tank.served = true;
    p.desk = this.menu(p);
  }

  fold(want, dt) {
    const g = this.game, city = g.world.city, full = buildingHeight(g.map.buildings[this.i], this.i, g.corrections.heights);
    this.cut = want ? Math.min(1, this.cut + dt / FOLD) : Math.max(0, this.cut - dt / FOLD);
    setBuildingHeight(city, this.i, full + (Math.min(CUT, full) - full) * this.cut, !this.cut);
    this.inner.root.visible = this.floorMesh.visible = this.cut > 0;
    if (this.cut === 1) hideRoof(city, this.i);
  }

  // whoever works there turns to the tank being served
  face(man, [mx, my], busy, dt) {
    const want = busy ? Math.atan2(busy.y - my, busy.x - mx) : Math.atan2(this.out[1], this.out[0]), d = Math.atan2(Math.sin(want - man.rotation.z), Math.cos(want - man.rotation.z));
    man.rotation.z += Math.max(-4 * dt, Math.min(4 * dt, d));
  }

  // ------------------------------------------------------------------ what it looks like

  build() {
    const scene = this.game.scene, [x0, y0, x1, y1] = this.room, [dx, dy] = this.at.door, w = this.at.width / 2;
    const box = this.box = this.at.west ? [dx, y0, x1, y1] : [x0, dy, x1, y1];   // the floor, to the door's sill
    this.floorMesh = new THREE.Mesh(new THREE.PlaneGeometry(box[2] - box[0], box[3] - box[1]), new THREE.MeshBasicMaterial({ map: this.floorTexture() }));
    this.floorMesh.position.set((box[0] + box[2]) / 2, (box[1] + box[3]) / 2, Z.overlay + 0.006);

    const rig = this.inner = new Rig(scene);
    rig.material.side = THREE.DoubleSide;
    this.furnish(rig.root, (c, o) => rig.look(c, o), w);
    rig.bake(this.kind);

    // outside: the portal, shut or open, and the way in painted on the street while it is. Built for a door to the south, then turned
    const front = new THREE.Group();
    front.position.set(dx, dy, 0);
    if (this.at.west) front.rotation.z = -Math.PI / 2;
    const porch = this.porch = new Rig(scene), pr = porch.root, stone = porch.look('#e6dcc8', { grain: 0.08 }), roof = porch.look('#5d4a3e');
    for (const s of [-1, 1]) {
      part(pr, BOX, stone, [s * (w + 0.35), -0.35, 1.9], [0.7, 0.9, 3.8]);
      part(pr, BOX, roof, [s * (w + 0.35), -0.35, 3.9], [0.95, 1.15, 0.2]);
    }
    part(pr, BOX, stone, [0, -0.3, 4.1], [w * 2 + 1.4, 0.7, 0.6]);
    porch.bake(this.kind + 'porch');
    const gate = this.gate = new THREE.Mesh(new THREE.PlaneGeometry(w * 2, 3.8), new THREE.MeshBasicMaterial({ map: gateTexture() }));
    gate.rotation.x = Math.PI / 2;
    gate.position.set(0, -0.25, 1.9);
    const hole = new THREE.Mesh(new THREE.PlaneGeometry(w * 2, 3.8), new THREE.MeshBasicMaterial({ color: 0x17130f }));
    hole.rotation.x = Math.PI / 2;
    hole.position.set(0, -0.2, 1.9);
    this.sign = new THREE.Mesh(new THREE.PlaneGeometry(6, 7.5), new THREE.MeshBasicMaterial({ map: this.signTexture(), transparent: true, opacity: 0.7, depthWrite: false }));
    this.sign.position.set(0, -5.6, Z.marks + 0.004);
    this.sign.renderOrder = 1.6;
    front.add(pr, gate, hole, this.sign);
    scene.add(this.floorMesh, front);
    this.sign.visible = this.floorMesh.visible = this.inner.root.visible = false;
  }

  // the walls cut at CUT: their top, following the building's outline outside and the room inside, and their inner faces
  wallParts(root, top, face, w) {
    const ring = this.game.map.buildings[this.i].o[0].slice(0, -1), [x0, y0, x1, y1] = this.room, [dx, dy] = this.at.door, { west } = this.at;
    // clockwise round the outline (whichever way it is listed), from the door's one side to its other
    const cw = ring.reduce((s, [x, y], k) => { const [u, v] = ring[(k + 1) % ring.length]; return s + x * v - u * y; }, 0) < 0 ? ring : [...ring].reverse();
    const legs = cw.map((p, k) => Math.hypot(cw[(k + 1) % cw.length][0] - p[0], cw[(k + 1) % cw.length][1] - p[1])), all = legs.reduce((a, b) => a + b);
    const along = ([x, y]) => {   // metres along the outline of the spot nearest (x, y)
      let best = 1e9, at = 0, s = 0;
      cw.forEach((p, k) => {
        const q = cw[(k + 1) % cw.length], u = Math.max(0, Math.min(1, ((x - p[0]) * (q[0] - p[0]) + (y - p[1]) * (q[1] - p[1])) / (legs[k] ** 2 || 1)));
        const d = Math.hypot(p[0] + (q[0] - p[0]) * u - x, p[1] + (q[1] - p[1]) * u - y);
        if (d < best) { best = d; at = s + u * legs[k]; }
        s += legs[k];
      });
      return at;
    };
    const jambs = west ? [[dx, dy + w], [dx, dy - w]] : [[dx - w, dy], [dx + w, dy]], from = along(jambs[0]), to = (along(jambs[1]) - from + all) % all;
    let s = 0;
    const out = cw.map((p, k) => { const at = (s - from + all) % all; s += legs[k]; return [at, p]; }).filter(([at]) => at > 0.01 && at < to - 0.01).sort((a, b) => a[0] - b[0]).map(([, p]) => p);
    const inner = west ? [jambs[1], [x0, dy - w], [x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, dy + w], jambs[0]]
      : [jambs[1], [dx + w, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0], [dx - w, y0], jambs[0]];
    const shape = new THREE.Shape([...out, ...inner].map(p => new THREE.Vector2(...p)));
    part(root, new THREE.ShapeGeometry(shape), top, [0, 0, CUT + 0.01]);
    for (let k = 0; k < inner.length - 1; k++) {
      const [ax, ay] = inner[k], [bx, by] = inner[k + 1], len = Math.hypot(bx - ax, by - ay), a = Math.atan2(by - ay, bx - ax);
      const wall = part(root, BOX, face, [(ax + bx) / 2, (ay + by) / 2, CUT / 2], [len, 0.06, CUT]);
      wall.rotation.z = a;
    }
  }

  // somebody who works there, facing +x; what they wear: body, cap, trim, hair. Their right arm is a pivot of its own
  person(root, look, x, y, { body, cap, trim, hair }) {
    const m = pivot(root, x, y, 0), cloth = look(body), hat = look(cap, { gloss: 0.3 }), skin = look('#eab892'), dark = look('#33363d'), boot = look('#1f1f22', { grain: 0.2 }), tash = look(hair);
    m.scale.setScalar(1.35);
    for (const s of [-1, 1]) {
      part(m, DRUM, cloth, [0, s * 0.2, 0.4], [0.17, 0.17, 0.8]);
      part(m, BOX, boot, [0.1, s * 0.2, 0.08], [0.45, 0.24, 0.16]);
      part(m, BALL, tash, [0.32, s * 0.09, 1.62], [0.07, 0.13, 0.06]);   // moustache
      part(m, BALL, dark, [0.29, s * 0.1, 1.76], [0.035, 0.035, 0.05]);
    }
    part(m, BALL, cloth, [0, 0, 1.05], [0.36, 0.44, 0.48]);
    part(m, BOX, look(trim), [0.3, 0, 1.2], [0.1, 0.34, 0.26]);
    part(m, BALL, skin, [0, 0, 1.7], [0.3, 0.29, 0.31]);
    part(m, BALL, skin, [0.32, 0, 1.69], [0.08, 0.08, 0.08]);
    part(m, BALL, hat, [-0.03, 0, 1.86], [0.33, 0.32, 0.2]);             // cap
    part(m, BOX, hat, [0.33, 0, 1.85], [0.32, 0.4, 0.05]);
    part(m, BALL, skin, [0.2, 0.55, 0.95], [0.11, 0.11, 0.11]);
    part(m, DRUM, cloth, [0.08, 0.5, 1.15], [0.12, 0.12, 0.45]);
    const arm = pivot(m, 0, -0.48, 1.3);
    part(arm, BOX, cloth, [0.25, 0, 0], [0.55, 0.22, 0.22]);
    part(arm, BALL, skin, [0.58, 0, 0], [0.12, 0.12, 0.12]);
    return [m, arm];
  }

  // floorPaint(g, W, H, at) paints what is under the bays; then the bays, numbered as their places on the screen are (main.js, drawDesks)
  floorTexture() {
    const [x0, y0, x1, y1] = this.box, S = 24, W = x1 - x0, H = y1 - y0, at = ([x, y]) => [x - x0, y1 - y];
    return texture(Math.round(W * S), Math.round(H * S), g => {
      g.scale(Math.round(W * S) / W, Math.round(H * S) / H);
      this.floorPaint(g, W, H, at);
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
    });
  }
}

export function texture(w, h, draw) {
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

// a sign painted on the street, worn white: an arrow to the door, and under it what draw(g) paints round (128, 192)
export const roadSign = draw => texture(256, 320, g => {
  g.fillStyle = g.strokeStyle = '#f4f2ea';
  g.lineWidth = 15;
  g.beginPath();
  g.moveTo(88, 58);
  g.lineTo(128, 22);
  g.lineTo(168, 58);
  g.stroke();
  g.save();
  g.translate(128, 192);
  draw(g);
  g.restore();
  g.globalCompositeOperation = 'destination-out';
  let seed = 5;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let k = 0; k < 260; k++) {   // wear
    g.fillStyle = `rgba(0, 0, 0, ${0.2 + rnd() * 0.5})`;
    g.fillRect(rnd() * 256, rnd() * 320, 1 + rnd() * 5, 1 + rnd() * 4);
  }
});
