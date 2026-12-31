// The animal that stands for each person: floating over a tank with an aerial (game.js) and in the mechanic's menu (workshop.js).
// Drawn in code, looking out of a ring in the player's colour.
import * as THREE from '../vendor/three.module.js';

const ANIMAL = { Klara: 'fox', 'Žiga': 'bear', Tilen: 'frog', Eva: 'owl', Filip: 'wolf', Fando: 'hedgehog', Boss: 'lion', Biba: 'ladybird' };
const SIZE = 160;

// shapes in a box of 100 x 100, the face about (50, 54)
function painter(g) {
  const oval = (x, y, rx, ry, fill, a = 0) => {
    g.fillStyle = fill;
    g.beginPath();
    g.ellipse(x, y, rx, ry, a, 0, Math.PI * 2);
    g.fill();
  };
  const poly = (fill, ...pts) => {
    g.fillStyle = fill;
    g.beginPath();
    pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
    g.closePath();
    g.fill();
  };
  const both = f => { f(-1); f(1); };
  const eyes = (dx, y, r, white = true) => both(s => {
    if (white) oval(50 + s * dx, y, r * 1.5, r * 1.6, '#fff');
    oval(50 + s * dx, y, r, r * 1.1, '#1c1a1c');
    oval(50 + s * dx + r * 0.35, y - r * 0.4, r * 0.35, r * 0.35, '#fff');
  });
  const smile = (x, y, w, h, color = '#3a2420') => {
    g.strokeStyle = color;
    g.lineWidth = 2.6;
    g.lineCap = 'round';
    g.beginPath();
    g.ellipse(x, y, w, h, 0, 0.15, Math.PI - 0.15);
    g.stroke();
  };
  return { oval, poly, both, eyes, smile };
}

const DRAW = {
  lion({ oval, both, eyes, smile }) {
    for (let k = 0; k < 14; k++) oval(50 + Math.cos(k * 0.449) * 30, 54 + Math.sin(k * 0.449) * 29, 11, 11, k % 2 ? '#8a4a1c' : '#a35c24');   // the mane
    both(s => { oval(50 + s * 20, 32, 8, 8, '#e0a040'); oval(50 + s * 20, 33, 4, 4, '#8a4a1c'); });
    oval(50, 54, 27, 26, '#f0b850');
    both(s => oval(50 + s * 7, 66, 9.5, 7.5, '#fff0d0'));
    eyes(12, 49, 4.2, false);
    oval(50, 60, 6, 4.2, '#5a2a1a');
    smile(50, 66, 8, 6);
  },
  ladybird({ oval, poly, both, eyes, smile }) {
    both(s => { poly('#1c1a1c', [50 + s * 9, 34], [50 + s * 22, 14], [50 + s * 24, 16], [50 + s * 13, 36]); oval(50 + s * 23, 15, 4.5, 4.5, '#1c1a1c'); });
    oval(50, 60, 35, 30, '#d8281e');   // wing cases, their spots
    poly('#1c1a1c', [49, 60], [51, 60], [51, 90], [49, 90]);
    both(s => { oval(50 + s * 25, 62, 5.5, 6, '#1c1a1c'); oval(50 + s * 14, 79, 5, 5, '#1c1a1c'); });
    oval(50, 46, 25, 21, '#2a272b');
    both(s => oval(50 + s * 17, 55, 4.5, 3, '#f08a8a'));
    eyes(10, 44, 4.8);
    smile(50, 53, 7, 6, '#fff');
  },
  hedgehog({ oval, poly, both, eyes, smile }) {
    for (let k = 0; k <= 12; k++) {   // spines all round but the chin
      const a = Math.PI * (0.9 + k / 12 * 1.2), c = Math.cos(a), s = Math.sin(a);
      poly('#5a4030', [50 + c * 28 - s * 7, 54 + s * 28 + c * 7], [50 + c * 45, 54 + s * 43], [50 + c * 28 + s * 7, 54 + s * 28 - c * 7]);
    }
    oval(50, 54, 33, 31, '#76553d');
    both(s => oval(50 + s * 23, 36, 6.5, 6.5, '#e8c39a'));
    oval(50, 62, 26, 21, '#f0d3ac');
    eyes(12, 55, 4.2, false);
    oval(50, 66, 5.5, 4.6, '#2a1a1a');
    smile(50, 70, 7, 6);
  },
  fox({ oval, poly, both, eyes, smile }) {
    both(s => {
      poly('#d9641e', [50 + s * 10, 34], [50 + s * 37, 8], [50 + s * 35, 48]);
      poly('#3b2320', [50 + s * 22, 28], [50 + s * 34, 15], [50 + s * 33, 38]);
    });
    oval(50, 54, 33, 28, '#ee7a2b');
    both(s => oval(50 + s * 17, 65, 17, 14, '#fff4e6'));
    poly('#ee7a2b', [38, 40], [62, 40], [50, 74]);
    eyes(14, 52, 4.6, false);
    oval(50, 73, 5.5, 4.2, '#2a1a1a');
    smile(50, 76, 7, 6);
  },
  bear({ oval, both, eyes, smile }) {
    both(s => { oval(50 + s * 25, 27, 12, 12, '#7a4a28'); oval(50 + s * 25, 28, 6.5, 6.5, '#d8a878'); });
    oval(50, 54, 33, 31, '#8d5932');
    oval(50, 66, 17, 14, '#e2bb8e');
    eyes(14, 48, 4.4, false);
    oval(50, 59, 6.5, 4.6, '#2a1a14');
    smile(50, 64, 7, 6.5);
  },
  frog({ oval, both, smile }) {
    both(s => { oval(50 + s * 19, 29, 14, 14, '#4fa83a'); });
    oval(50, 58, 36, 27, '#63c249');
    oval(50, 69, 27, 14, '#c9efa2');
    both(s => {
      oval(50 + s * 19, 28, 9.5, 9.5, '#fff');
      oval(50 + s * 18, 29, 5, 6, '#1c1a1c');
      oval(50 + s * 18 + 2, 26, 1.8, 1.8, '#fff');
      oval(50 + s * 27, 62, 5, 3.4, '#f29a9a');
      oval(50 + s * 4, 52, 1.6, 1.2, '#2f6d22');
    });
    smile(50, 59, 19, 11, '#2f6d22');
  },
  owl({ oval, poly, both, eyes }) {
    both(s => poly('#6b4a36', [50 + s * 8, 28], [50 + s * 33, 9], [50 + s * 34, 44]));
    oval(50, 56, 33, 32, '#8a6248');
    oval(50, 74, 20, 13, '#e6cfae');
    both(s => oval(50 + s * 15, 49, 16.5, 16.5, '#f4e4c8'));
    eyes(15, 49, 7);
    poly('#f2a324', [44, 58], [56, 58], [50, 70]);
  },
  wolf({ oval, poly, both, eyes, smile }) {
    both(s => {
      poly('#5f6b7a', [50 + s * 9, 34], [50 + s * 31, 6], [50 + s * 36, 48]);
      poly('#c8a9ae', [50 + s * 20, 30], [50 + s * 29, 16], [50 + s * 31, 38]);
      poly('#e9eef3', [50 + s * 22, 50], [50 + s * 41, 62], [50 + s * 20, 80]);
    });
    oval(50, 54, 31, 28, '#7d8a9b');
    oval(50, 69, 16, 14, '#eef2f6');
    poly('#5f6b7a', [43, 28], [57, 28], [50, 54]);
    eyes(14, 50, 4.4);
    oval(50, 64, 6, 4.4, '#20222a');
    smile(50, 69, 7, 6);
  },
};

const drawn = new Map();   // 'name:colour' -> { url, tex }
function draw(name, color) {
  const key = name + color;
  if (drawn.has(key)) return drawn.get(key);
  const c = document.createElement('canvas');
  c.width = c.height = SIZE;
  const g = c.getContext('2d');
  g.scale(SIZE / 100, SIZE / 100);
  const p = painter(g);
  p.oval(50, 50, 49, 49, '#14161a');
  p.oval(50, 50, 46.5, 46.5, `rgb(${color})`);
  p.oval(50, 50, 40, 40, '#f7f1df');
  DRAW[ANIMAL[name] || 'bear'](p);
  const out = { canvas: c, tex: null, url: null };
  drawn.set(key, out);
  return out;
}

export function avatarURL(name, color) {
  const d = draw(name, color);
  return d.url || (d.url = d.canvas.toDataURL());
}

export function avatarTexture(name, color) {
  const d = draw(name, color);
  if (!d.tex) {
    d.tex = new THREE.CanvasTexture(d.canvas);
    d.tex.colorSpace = THREE.SRGBColorSpace;
    d.tex.anisotropy = 4;
  }
  return d.tex;
}
