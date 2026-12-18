// Icons for the shop's items (bank.js ITEMS), drawn on canvas: in the shop's tiles, on the players' chips and
// next to each tank for the special item it has selected (Tank.sync in game.js).
import * as THREE from '../vendor/three.module.js';

const SIZE = 64;
const cache = {};

function path(g, pts, close = true) {
  g.beginPath();
  pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
  if (close) g.closePath();
}

const DRAW = {
  raketa(g) {   // pointing up-right, flame behind
    g.translate(32, 32);
    g.rotate(-Math.PI / 4);
    g.fillStyle = '#ff9a2a';
    path(g, [[-14, -5], [-26, 0], [-14, 5]]);
    g.fill();
    g.fillStyle = '#ffe36a';
    path(g, [[-14, -3], [-21, 0], [-14, 3]]);
    g.fill();
    g.fillStyle = '#e8e8e8';
    g.fillRect(-14, -6, 22, 12);
    g.fillStyle = '#e04030';
    path(g, [[8, -6], [20, 0], [8, 6]]);
    g.fill();
    path(g, [[-14, -6], [-18, -12], [-8, -6]]);
    g.fill();
    path(g, [[-14, 6], [-18, 12], [-8, 6]]);
    g.fill();
  },
  mina(g) {
    for (let i = 0; i < 8; i++) {
      const a = i * Math.PI / 4;
      g.fillStyle = '#4a4a46';
      g.beginPath();
      g.arc(32 + Math.cos(a) * 19, 32 + Math.sin(a) * 19, 4.5, 0, Math.PI * 2);
      g.fill();
    }
    g.fillStyle = '#5c5c56';
    g.beginPath();
    g.arc(32, 32, 16, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#ff3a28';
    g.beginPath();
    g.arc(32, 32, 5, 0, Math.PI * 2);
    g.fill();
  },
  minomet(g) {   // a shell flying a dashed arc over a house
    g.fillStyle = '#9a8c78';
    g.fillRect(24, 38, 16, 14);
    path(g, [[21, 39], [32, 30], [43, 39]]);
    g.fill();
    g.strokeStyle = '#ffd27a';
    g.lineWidth = 3.5;
    g.setLineDash([5, 4]);
    g.beginPath();
    g.moveTo(10, 52);
    g.quadraticCurveTo(32, -4, 52, 46);
    g.stroke();
    g.setLineDash([]);
    g.fillStyle = '#ffb030';
    g.beginPath();
    g.arc(51, 48, 6, 0, Math.PI * 2);
    g.fill();
  },
  tesla(g) {
    g.fillStyle = '#8fd4ff';
    path(g, [[36, 6], [16, 36], [30, 36], [24, 58], [48, 26], [34, 26], [42, 6]]);
    g.fill();
    g.strokeStyle = '#fff';
    g.lineWidth = 2;
    g.stroke();
  },
  laser(g) {
    g.lineCap = 'round';
    g.strokeStyle = 'rgba(255, 70, 70, 0.55)';
    g.lineWidth = 14;
    g.beginPath();
    g.moveTo(10, 54);
    g.lineTo(54, 10);
    g.stroke();
    g.strokeStyle = '#ff4646';
    g.lineWidth = 7;
    g.stroke();
    g.strokeStyle = '#fff';
    g.lineWidth = 2.5;
    g.stroke();
  },
  plamen(g) {   // a flame
    for (const [col, k] of [['#e8401c', 1], ['#ff9a2a', 0.68], ['#ffe98a', 0.38]]) {
      g.save();
      g.translate(32, 56);
      g.scale(k, k);
      g.fillStyle = col;
      g.beginPath();
      g.moveTo(2, -52);
      g.bezierCurveTo(6, -36, 22, -30, 20, -13);
      g.bezierCurveTo(19, -3, 10, 0, 0, 0);
      g.bezierCurveTo(-12, 0, -20, -6, -19, -17);
      g.bezierCurveTo(-18, -26, -12, -28, -11, -38);
      g.bezierCurveTo(-5, -34, -4, -30, -3, -27);
      g.bezierCurveTo(2, -34, 3, -42, 2, -52);
      g.fill();
      g.restore();
    }
  },
  turbo(g) {
    g.fillStyle = '#ff9a2a';
    for (const x of [12, 30]) {
      path(g, [[x, 14], [x + 10, 14], [x + 24, 32], [x + 10, 50], [x, 50], [x + 14, 32]]);
      g.fill();
    }
  },
  shield(g) {
    g.fillStyle = '#4cc8f0';
    path(g, [[32, 8], [52, 16], [50, 34], [32, 56], [14, 34], [12, 16]]);
    g.fill();
    g.strokeStyle = '#e8fbff';
    g.lineWidth = 3;
    g.stroke();
  },
  triple(g) {   // three shells fanning out
    for (const a of [-0.45, 0, 0.45]) {
      const c = Math.cos(a - Math.PI / 2), s = Math.sin(a - Math.PI / 2);
      g.strokeStyle = 'rgba(255, 220, 120, 0.7)';
      g.lineWidth = 3;
      g.beginPath();
      g.moveTo(32, 54);
      g.lineTo(32 + c * 30, 54 + s * 30);
      g.stroke();
      g.fillStyle = '#ffe07a';
      g.beginPath();
      g.arc(32 + c * 38, 54 + s * 38, 6, 0, Math.PI * 2);
      g.fill();
    }
  },
  repair(g) {   // a white cross on green
    g.fillStyle = '#4cc04c';
    g.beginPath();
    g.arc(32, 32, 22, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#fff';
    g.fillRect(27, 16, 10, 32);
    g.fillRect(16, 27, 32, 10);
  },
};

// the icon on a dark round badge, so it reads on any ground
function draw(key) {
  const c = document.createElement('canvas');
  c.width = c.height = SIZE;
  const g = c.getContext('2d');
  g.fillStyle = 'rgba(20, 22, 28, 0.82)';
  g.beginPath();
  g.arc(32, 32, 31, 0, Math.PI * 2);
  g.fill();
  g.save();
  g.translate(32, 32);
  g.scale(0.8, 0.8);
  g.translate(-32, -32);
  DRAW[key]?.(g);
  g.restore();
  return c;
}

function entry(key) {
  if (!cache[key]) {
    const canvas = draw(key);
    cache[key] = { canvas, url: canvas.toDataURL(), tex: null };
  }
  return cache[key];
}

// for HTML: <img src>
export function iconURL(key) {
  return entry(key).url;
}

// for the scene, shared by every tank
export function iconTexture(key) {
  const e = entry(key);
  if (!e.tex) {
    e.tex = new THREE.CanvasTexture(e.canvas);
    e.tex.colorSpace = THREE.SRGBColorSpace;
  }
  return e.tex;
}
