// Mystery boxes along a race track. Driving over one gives a random power-up; players further behind draw
// the stronger ones more often. Boxes of shells (`ammo`) look different and give just that. A box taken comes back after RESPAWN seconds.
import * as THREE from '../vendor/three.module.js';

const SPACING = 190;     // metres of track between rows of boxes
const RESPAWN = 6;
const PICK_R = 2.2;      // tank centre to box centre, metres
const ACROSS = 2.8;      // metres between boxes of a row

// name on screen, and draw weights for the leader and for someone far behind (boost 1)
export const POWERUPS = {
  turbo:  { label: 'TURBO',        lead: 1, back: 5 },
  triple: { label: 'TROJNI STREL', lead: 2, back: 2 },
  shield: { label: 'ŠČIT',         lead: 2, back: 2 },
  repair: { label: 'POPRAVILO',    lead: 2, back: 1 },
  ammo:   { label: 'NABOJI' },   // in boxes of their own
};

const AMMO_SHARE = 0.2;  // of the boxes: shells
const SIZE = 1.75;       // metres along a box's edge
const TILT = 0.5;        // it leans over, so its sides show from above

// a side of a box: a frame with rivets round a panel, and on it what `mark` draws
function boxTexture({ frame, edge, panel, rivet }, mark) {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d'), grad = ([from, to]) => { const k = g.createLinearGradient(0, 0, 256, 256); k.addColorStop(0, from); k.addColorStop(1, to); return k; };
  g.fillStyle = grad(frame);
  g.fillRect(0, 0, 256, 256);
  g.strokeStyle = edge;
  g.lineWidth = 6;
  g.strokeRect(3, 3, 250, 250);
  g.fillStyle = edge;
  g.fillRect(34, 34, 188, 188);
  g.fillStyle = grad(panel);
  g.fillRect(40, 40, 176, 176);
  g.fillStyle = 'rgba(255, 255, 255, 0.16)';   // a gleam across the panel
  g.beginPath();
  g.moveTo(40, 40); g.lineTo(150, 40); g.lineTo(40, 150);
  g.fill();
  for (const x of [19, 237]) {
    for (const y of [19, 237]) {
      for (const [r, css] of [[11, edge], [8, rivet]]) {
        g.fillStyle = css;
        g.beginPath();
        g.arc(x, y, r, 0, 7);
        g.fill();
      }
    }
  }
  mark(g);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

// a surprise: red and gold, a white question mark
const mysteryTexture = () => boxTexture({ frame: ['#ffe27a', '#e8920f'], edge: '#8a4a08', panel: ['#ff6a4a', '#b81f2e'], rivet: '#fff3c0' }, g => {
  g.font = '900 168px sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineJoin = 'round';
  g.strokeStyle = '#5c0f16';
  g.lineWidth = 20;
  g.strokeText('?', 128, 138);
  g.fillStyle = '#fff';
  g.fillText('?', 128, 138);
});

// shells for the gun: an army crate, green, three brass shells on it
const ammoTexture = () => boxTexture({ frame: ['#8fa04e', '#55632c'], edge: '#232a12', panel: ['#4b5a2a', '#2d381a'], rivet: '#d8dcc0' }, g => {
  g.lineJoin = 'round';
  g.lineWidth = 9;
  for (const x of [78, 128, 178]) {
    const shell = () => { g.beginPath(); g.moveTo(x - 18, 196); g.lineTo(x - 18, 112); g.quadraticCurveTo(x - 16, 74, x, 58); g.quadraticCurveTo(x + 16, 74, x + 18, 112); g.lineTo(x + 18, 196); g.closePath(); };
    shell();
    g.strokeStyle = '#151a0a';
    g.stroke();
    g.save();
    g.clip();
    const k = g.createLinearGradient(x - 18, 0, x + 18, 0);
    k.addColorStop(0, '#d99a1c'); k.addColorStop(0.4, '#fff0a0'); k.addColorStop(1, '#c07d10');
    g.fillStyle = k;
    g.fillRect(x - 20, 50, 40, 150);
    g.fillStyle = '#e8552e';   // its tip
    g.fillRect(x - 20, 50, 40, 58);
    g.fillStyle = '#8a5a0c';
    g.fillRect(x - 20, 178, 40, 7);
    g.restore();
  }
});

// one cube for all boxes, its sides darker than its top
function boxGeometry() {
  const geo = new THREE.BoxGeometry(SIZE, SIZE, SIZE), light = [0.72, 0.6, 0.8, 0.5, 1, 0.5], shade = [];   // +x -x +y -y +z -z
  for (const k of light) for (let v = 0; v < 4; v++) shade.push(k, k, k);
  geo.setAttribute('color', new THREE.Float32BufferAttribute(shade, 3));
  return geo;
}

function shadowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d'), k = g.createRadialGradient(32, 32, 8, 32, 32, 32);
  k.addColorStop(0, 'rgba(0, 0, 0, 0.6)');
  k.addColorStop(1, 'rgba(0, 0, 0, 0)');
  g.fillStyle = k;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

export class PowerUps {
  constructor(scene, renderOrder, z) {
    this.scene = scene;
    this.renderOrder = renderOrder;
    this.z = z;
    this.geometry = boxGeometry();
    this.material = new THREE.MeshBasicMaterial({ map: mysteryTexture(), vertexColors: true });
    this.ammoMaterial = new THREE.MeshBasicMaterial({ map: ammoTexture(), vertexColors: true });
    this.flat = new THREE.PlaneGeometry(SIZE * 2, SIZE * 2);
    this.shade = new THREE.MeshBasicMaterial({ map: shadowTexture(), transparent: true, depthWrite: false });
    this.boxes = [];
    this.picked = 0;   // for the browser test
  }

  // rows of boxes across the track every SPACING metres, as many abreast as the street has room for
  show(track, clearAt) {
    for (const b of this.boxes) this.scene.remove(b.mesh);
    this.boxes = [];
    if (!track) return;
    const gap = Math.round(SPACING / track.step), n = track.n;
    for (let i = Math.round(90 / track.step); i < n - 40 / track.step; i += gap) {
      const [x, y] = track.pts[i], [dx, dy] = track.dir[i];
      const count = track.clear[i] > 5.5 ? 3 : track.clear[i] > 3.6 ? 2 : 1;
      for (let k = 0; k < count; k++) {
        const off = (k - (count - 1) / 2) * ACROSS;
        const bx = x - dy * off, by = y + dx * off;
        if (clearAt(bx, by) < 1.4) continue;
        this.add(bx, by);
      }
    }
  }

  add(x, y) {
    const mesh = new THREE.Group(), shadow = new THREE.Mesh(this.flat, this.shade), box = new THREE.Mesh(this.geometry, this.material);
    shadow.position.set(0.35, -0.35, 0);
    shadow.renderOrder = this.renderOrder;
    mesh.add(shadow, box);
    mesh.position.set(x, y, this.z);
    this.scene.add(mesh);
    const b = { x, y, wait: 0, mesh, box, ammo: false, phase: Math.random() * 6 };
    this.boxes.push(b);
    this.fill(b, Math.random() < AMMO_SHARE);
  }

  // what kind of box it is, for all to see: shells, or a surprise
  fill(b, ammo) {
    b.ammo = ammo;
    b.box.material = ammo ? this.ammoMaterial : this.material;
    b.box.scale.set(...(ammo ? [1.25, 1, 0.75] : [1, 1, 1]));
  }

  reset() {
    for (const b of this.boxes) b.wait = 0;
  }

  // spin the boxes, bring taken ones back, and return [tank, type, box] for every box driven over
  update(dt, time, tanks, boostOf) {
    const got = [];
    for (const b of this.boxes) {
      if (b.wait > 0 && (b.wait -= dt) <= 0) this.fill(b, Math.random() < AMMO_SHARE);
      const on = b.wait <= 0;
      b.mesh.visible = on;
      if (!on) continue;
      b.mesh.position.z = this.z + (this.ground ? this.ground(b.x, b.y) : 0);   // on a heap of rubble
      b.box.position.z = SIZE * 0.95 + 0.25 * Math.sin(time * 3 + b.phase);   // it floats and sways, its question mark up
      b.box.rotation.set(TILT * Math.cos(time * 1.3 + b.phase), TILT * Math.sin(time * 1.3 + b.phase), Math.sin(time * 2 + b.phase) * 0.3);
      for (const t of tanks) {
        if (Math.hypot(t.x - b.x, t.y - b.y) > PICK_R) continue;
        b.wait = RESPAWN;
        this.picked++;
        got.push([t, b.ammo ? 'ammo' : draw(boostOf(t)), b]);
        break;
      }
    }
    return got;
  }
}

// a random power-up but shells, which have their own boxes, the weights sliding from the leader's to the last one's with boost (0-1)
function draw(boost) {
  const entries = Object.entries(POWERUPS).filter(([k]) => k !== 'ammo').map(([k, v]) => [k, v.lead + (v.back - v.lead) * boost]);
  let r = Math.random() * entries.reduce((s, e) => s + e[1], 0);
  for (const [k, w] of entries) {
    if ((r -= w) <= 0) return k;
  }
  return entries[0][0];
}

// ------------------------------------------------------------------ boxes strewn around town

const LOOT_GAP = 22;         // metres between boxes, if there is room
const LOOT_WAIT = 5;         // seconds until a taken one turns up somewhere else
const ROUTE_GAP = 32;        // metres of the co-op route from one box to the next, give or take a third
const ROUTE_WAIT = 60;       // there a taken one is back for the camera's next lap

// what a loot box gives besides the power-ups above: coins, or items for the bank (bank.js), kept like bought ones
export const LOOT = {
  coins: { label: '+3 CEKINI', coins: 3, weight: 2 },
  raketa: { label: 'RAKETA', item: 'raketa', weight: 1.5 },
  mina: { label: 'MINA', item: 'mina', weight: 1.5 },
};

// Boxes at random spots around the middle of the map in battle (maps.js `loot`), where a taken one comes back elsewhere,
// or along the route in co-op.
export class Loot extends PowerUps {
  // spots: () -> a random [x, y] a tank can get to, or null
  scatter(count, spot) {
    this.show(null);
    this.spot = spot;
    for (let i = 0; i < count; i++) {
      const at = this.place();
      if (at) this.add(...at);
    }
  }

  // one after another along the route, each somewhere across the street; free: may a box lie at (x, y)
  along(track, free) {
    this.show(null);
    this.spot = null;
    const L = track.n * track.step;
    for (let d = 50; d < L - 15; d += ROUTE_GAP * (0.67 + Math.random() * 0.66)) {
      const i = Math.floor(d / track.step) % track.n, [x, y] = track.pts[i], [dx, dy] = track.dir[i];
      const wide = Math.max(0, Math.min(7, track.clear[i] - 1.8));
      for (let k = 0; k < 8; k++) {   // nearer the middle with every try
        const off = (Math.random() * 2 - 1) * wide * (1 - k / 7), bx = x - dy * off, by = y + dx * off;
        if (!free(bx, by)) continue;
        this.add(bx, by);
        break;
      }
    }
  }

  // a spot as far from the other boxes as LOOT_GAP, or the best of a few tries
  place(own = null) {
    let best = null, bestD = -1;
    for (let k = 0; k < 40; k++) {
      const p = this.spot();
      if (!p) continue;
      const d = Math.min(1e9, ...this.boxes.filter(b => b !== own).map(b => Math.hypot(b.x - p[0], b.y - p[1])));
      if (d > bestD) { bestD = d; best = p; }
      if (d > LOOT_GAP) break;
    }
    return best;
  }

  update(dt, time, tanks) {
    const got = super.update(dt, time, tanks, () => 0.3);
    return got.map(([t, type, b]) => {
      b.wait = this.spot ? LOOT_WAIT : ROUTE_WAIT;
      const at = this.spot && this.place(b);
      if (at) {
        [b.x, b.y] = at;
        b.mesh.position.set(at[0], at[1], this.z);
      }
      if (type === 'ammo') return [t, type, b];
      const extra = Object.entries(LOOT), total = extra.reduce((s, [, v]) => s + v.weight, 0);
      let r = Math.random() * total * 2.2;   // rather less than half of them
      for (const [k, v] of extra) if ((r -= v.weight) <= 0) return [t, k, b];
      return [t, type, b];
    });
  }
}
