// V3: the tank of Tank Arena V4 (its tools/make_art.py `tanks`, drawn here on a canvas), facing +x: a hull with running
// tracks and a turret, two flat pictures one above the other. In units of Tank Arena's 10 px (the hull 4 x 4), scaled by
// the game. Everything is outlined in the same dark ink as the monsters (rig.js).
import * as THREE from '../vendor/three.module.js';

const S = 2, EDGE = 6;          // canvas pixels per unit of make_art.py; room around for the outline
const PHASES = 4;               // of the running tracks
const INK = '#1e1c2c';
const GROW = 1.12;              // drawn a little bigger than it is, to be seen well from high up
const HULL_Z = 1.1, TURRET_Z = 1.75;

const mix = (c, to, k) => c.map((v, i) => v + (to[i] - v) * k);
const css = (c, a = 1) => `rgba(${c.map(v => Math.round(v)).join(',')},${a})`;
const BLACK = [0, 0, 0], WHITE = [255, 255, 255];

function sheet(n) {
  const c = document.createElement('canvas');
  c.width = c.height = (n + 2 * EDGE) * S;
  const g = c.getContext('2d');
  g.scale(S, S);
  g.translate(EDGE, EDGE);
  g.lineJoin = 'round';
  return [c, g];
}
function rr(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}
function lin(g, x0, y0, x1, y1, ...stops) {
  const l = g.createLinearGradient(x0, y0, x1, y1);
  for (const [k, c] of stops) l.addColorStop(k, c);
  return l;
}
function shape(g, pts) {
  g.beginPath();
  pts.forEach(p => g.lineTo(...p));
  g.closePath();
}
function dot(g, x, y, r, fill) {
  g.beginPath();
  g.arc(x, y, r, 0, Math.PI * 2);
  g.fillStyle = fill;
  g.fill();
}

// one even dark line around the whole picture, and the wreck's soot
function finish(c, burnt) {
  const out = document.createElement('canvas'), ink = document.createElement('canvas');
  out.width = out.height = ink.width = ink.height = c.width;
  if (burnt) {
    const g = c.getContext('2d');
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalCompositeOperation = 'source-atop';
    g.fillStyle = 'rgba(38, 33, 30, 0.8)';
    g.fillRect(0, 0, c.width, c.height);
  }
  const k = ink.getContext('2d'), g = out.getContext('2d');
  k.drawImage(c, 0, 0);
  k.globalCompositeOperation = 'source-in';
  k.fillStyle = INK;
  k.fillRect(0, 0, c.width, c.height);
  for (let i = 0; i < 20; i++) g.drawImage(ink, Math.cos(i / 20 * 6.2832) * 2.2 * S, Math.sin(i / 20 * 6.2832) * 2.2 * S);
  g.drawImage(c, 0, 0);
  const t = new THREE.CanvasTexture(out);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

function hull(col, phase) {
  const [c, g] = sheet(80);
  const deep = mix(col, BLACK, 0.62), light = mix(col, WHITE, 0.4);
  for (const side of [-1, 1]) {
    const y = 40 + side * 27;
    rr(g, 2, y - 10.5, 76, 21, 8);
    g.fillStyle = lin(g, 0, y - 10.5, 0, y + 10.5, [0, '#828d97'], [0.35, '#4c555e'], [1, '#30363c']);
    g.fill();
    for (let k = -1; k < 11; k++) {   // links of the track
      const a = k * 8 - phase * 2 + 3;
      if (a <= 3 || a >= 73) continue;
      g.fillStyle = 'rgba(0,0,0,0.55)';
      g.fillRect(a, y - 9.5, 2.4, 19);
      g.fillStyle = 'rgba(255,255,255,0.2)';
      g.fillRect(a + 2.4, y - 9.5, 1.3, 19);
    }
  }
  rr(g, 4, 14, 72, 52, 10);   // a little wider than in V4: tanks are small here, and their colour says whose they are
  g.fillStyle = lin(g, 0, 14, 0, 66, [0, css(light)], [0.16, css(col)], [0.8, css(mix(col, BLACK, 0.05))], [1, css(mix(col, BLACK, 0.32))]);
  g.fill();
  g.strokeStyle = css(mix(col, BLACK, 0.72));
  g.lineWidth = 1.5;
  g.stroke();
  shape(g, [[56, 20], [72, 27], [72, 53], [56, 60]]);   // sloped front armour
  g.fillStyle = lin(g, 56, 0, 73, 0, [0, 'rgba(255,255,255,0.08)'], [1, 'rgba(255,255,255,0.45)']);
  g.fill();
  rr(g, 9, 27, 14, 26, 4);   // engine deck
  g.fillStyle = css(mix(deep, col, 0.35));
  g.fill();
  for (let k = 0; k < 4; k++) {
    rr(g, 11, 30 + k * 5.6, 10, 2.8, 1.3);
    g.fillStyle = '#12161a';
    g.fill();
  }
  for (const y of [20.5, 57]) {   // lit strips along the sides
    rr(g, 30, y, 24, 2.6, 1.3);
    g.fillStyle = css(mix(col, WHITE, 0.72));
    g.fill();
  }
  for (const y of [27, 53]) {
    dot(g, 70, y, 3.8, 'rgba(255,242,178,0.45)');
    dot(g, 70, y, 2.4, '#fffbe6');
  }
  return c;
}

function turret(col) {
  const [c, g] = sheet(120);
  const deep = mix(col, BLACK, 0.55), light = mix(col, WHITE, 0.42);
  rr(g, 64, 54.5, 42, 11, 3);   // barrel
  g.fillStyle = lin(g, 0, 54, 0, 66, [0, css(mix(col, WHITE, 0.5))], [0.35, css(mix(col, BLACK, 0.15))], [1, css(mix(col, BLACK, 0.65))]);
  g.fill();
  rr(g, 82, 53.5, 7, 13, 2);
  g.fillStyle = css(mix(col, BLACK, 0.42));
  g.fill();
  rr(g, 100, 51.5, 12, 17, 3.5);   // muzzle brake
  g.fillStyle = lin(g, 0, 52, 0, 68, [0, '#b9c2ca'], [0.4, '#59636c'], [1, '#2a3036']);
  g.fill();
  g.fillStyle = 'rgba(0,0,0,0.6)';
  for (const a of [103.5, 107.5]) g.fillRect(a, 54, 1.6, 12);
  shape(g, [[36, 50], [44, 41], [66, 41], [79, 51], [79, 69], [66, 79], [44, 79], [36, 70]]);
  g.fillStyle = lin(g, 48, 38, 66, 82, [0, css(light)], [0.3, css(mix(col, WHITE, 0.12))], [0.75, css(mix(col, BLACK, 0.06))], [1, css(mix(col, BLACK, 0.34))]);
  g.fill();
  g.strokeStyle = css(mix(col, BLACK, 0.74));
  g.lineWidth = 1.7;
  g.stroke();
  shape(g, [[45, 44], [64, 44], [73, 53], [73, 58], [45, 58], [41, 53]]);   // its upper plate
  g.fillStyle = lin(g, 0, 44, 0, 58, [0, 'rgba(255,255,255,0.42)'], [1, 'rgba(255,255,255,0)']);
  g.fill();
  dot(g, 53.7, 64, 8.4, css(mix(col, BLACK, 0.6)));   // hatch
  dot(g, 53, 63, 7.4, css(mix(col, WHITE, 0.25)));
  rr(g, 67, 56.5, 8, 7, 2);   // sight
  g.fillStyle = '#10202a';
  g.fill();
  rr(g, 68.5, 58, 5, 4, 1.5);
  g.fillStyle = '#8df0ff';
  g.fill();
  return c;
}

const drawn = new Map();   // the pictures by colour, shared
function pictures(color, burnt) {
  color = mix(color, WHITE, 0.06);
  const key = `${color}:${burnt}`;
  if (!drawn.has(key)) {
    const phases = burnt ? 1 : PHASES;
    drawn.set(key, { hulls: Array.from({ length: phases }, (_, p) => finish(hull(color, p), burnt)), turret: finish(turret(color), burnt) });
  }
  return drawn.get(key);
}

const plane = n => new THREE.PlaneGeometry((n + 2 * EDGE) / 20, (n + 2 * EDGE) / 20);
const HULL = plane(80), TURRET = plane(120);

export class TankModel {
  // color: [r, g, b] 0-255; burnt: the wreck, under everything that drives
  constructor(scene, color, scale, burnt = false) {
    this.scene = scene;
    this.look = pictures(color, burnt);
    this.root = new THREE.Group();
    this.root.scale.setScalar(scale * GROW);
    const mesh = (geo, map, z, order) => {
      const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false }));
      m.position.z = z;
      m.renderOrder = burnt ? order - 2 : order;
      this.root.add(m);
      return m;
    };
    this.hull = mesh(HULL, this.look.hulls[0], HULL_Z, 6);
    this.turret = mesh(TURRET, this.look.turret, TURRET_Z, 7);
    scene.add(this.root);
  }

  // turret: its angle on the map; k: 1, down to 0 as it goes under water; kick: 1 just fired, down to 0
  pose(x, y, angle, turret, { k = 1, kick = 0, rolled = 0, flash = false } = {}) {
    this.root.position.set(x, y, -(1 - k) * 1.8);
    this.root.rotation.set(0, 0, angle);
    if (k < 1) this.root.rotateY((1 - k) * 0.5);   // nose first
    const a = turret - angle;
    this.turret.rotation.z = a;
    this.turret.position.x = -0.35 * kick * Math.cos(a);   // the shot pushes it back
    this.turret.position.y = -0.35 * kick * Math.sin(a);
    const n = this.look.hulls.length, phase = Math.floor(rolled * 10) % n;   // a link passes every 0.4 units
    this.hull.material.map = this.look.hulls[(phase + n) % n];
    for (const m of [this.hull, this.turret]) m.material.color.setScalar(flash ? 3 : 1);
  }

  remove() {
    this.scene.remove(this.root);
    this.hull.material.dispose();
    this.turret.material.dispose();
  }
}
