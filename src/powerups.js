// Mystery boxes along a race track. Driving over one gives a random power-up; players further behind draw
// the stronger ones more often. A box taken comes back after RESPAWN seconds.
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
  ammo:   { label: 'NABOJI',       lead: 3, back: 1 },
};

function boxTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  // V3: a flat crate in the look of the figures: two tones, a dark outline
  const box = (x, y, w, h, r) => {
    g.beginPath();
    g.moveTo(x + r, y);
    g.arcTo(x + w, y, x + w, y + h, r);
    g.arcTo(x + w, y + h, x, y + h, r);
    g.arcTo(x, y + h, x, y, r);
    g.arcTo(x, y, x + w, y, r);
    g.closePath();
  };
  for (const [col, x, y, w, r] of [['#1e1c2c', 5, 5, 118, 24], ['#c9761c', 13, 13, 102, 17], ['#ffb52e', 13, 13, 94, 17], ['#ffd467', 23, 23, 74, 11]]) {
    box(x, y, w, w, r);
    g.fillStyle = col;
    g.fill();
  }
  g.fillStyle = '#ffffff';
  g.strokeStyle = '#1e1c2c';
  g.lineJoin = 'round';
  g.lineWidth = 12;
  g.font = '900 78px system-ui, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.strokeText('?', 61, 66);
  g.fillText('?', 61, 66);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class PowerUps {
  constructor(scene, renderOrder, z) {
    this.scene = scene;
    this.renderOrder = renderOrder;
    this.z = z;
    this.tex = boxTexture();
    this.boxes = [];
    this.picked = 0;   // for the browser test
  }

  // rows of boxes across the track every SPACING metres, as many abreast as the street has room for
  show(track, clearAt) {
    for (const b of this.boxes) {
      this.scene.remove(b.mesh);
      b.mesh.material.dispose();
    }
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
        const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1.9, 1.9),
                                    new THREE.MeshBasicMaterial({ map: this.tex, transparent: true, depthWrite: false }));
        mesh.position.set(bx, by, this.z);
        mesh.renderOrder = this.renderOrder;
        this.scene.add(mesh);
        this.boxes.push({ x: bx, y: by, wait: 0, mesh, phase: Math.random() * 6 });
      }
    }
  }

  reset() {
    for (const b of this.boxes) b.wait = 0;
  }

  // spin the boxes, bring taken ones back, and return [tank, type, box] for every box driven over
  update(dt, time, tanks, boostOf) {
    const got = [];
    for (const b of this.boxes) {
      if (b.wait > 0) b.wait -= dt;
      const on = b.wait <= 0;
      b.mesh.visible = on;
      if (!on) continue;
      b.mesh.rotation.z = Math.sin(time * 2 + b.phase) * 0.35;
      b.mesh.scale.setScalar(1 + 0.08 * Math.sin(time * 5 + b.phase));
      for (const t of tanks) {
        if (Math.hypot(t.x - b.x, t.y - b.y) > PICK_R) continue;
        b.wait = RESPAWN;
        this.picked++;
        got.push([t, draw(boostOf(t)), b]);
        break;
      }
    }
    return got;
  }
}

// a random power-up, the weights sliding from the leader's to the last one's with boost (0-1)
function draw(boost) {
  const entries = Object.entries(POWERUPS).map(([k, v]) => [k, v.lead + (v.back - v.lead) * boost]);
  let r = Math.random() * entries.reduce((s, e) => s + e[1], 0);
  for (const [k, w] of entries) {
    if ((r -= w) <= 0) return k;
  }
  return entries[0][0];
}
