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

// a round stone tower with battlements, its top at y = 30
function tower(g) {
  g.fillStyle = '#cfc8ba';
  g.fillRect(18, 30, 28, 28);
  g.fillStyle = '#8f887b';
  g.fillRect(14, 54, 36, 6);
  for (const x of [18, 28, 38]) g.fillRect(x, 26, 8, 6);
  g.fillStyle = '#b3ab9c';
  for (const [x, y] of [[21, 36], [33, 42], [23, 48]]) g.fillRect(x, y, 9, 3);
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
  letalo(g) {   // a plane from above, nose up
    g.fillStyle = '#7fc4ff';
    g.beginPath();
    g.ellipse(32, 32, 5, 23, 0, 0, Math.PI * 2);
    g.fill();
    path(g, [[6, 30], [28, 22], [36, 22], [58, 30], [58, 35], [6, 35]]);
    g.fill();
    path(g, [[20, 53], [32, 46], [44, 53]]);
    g.fill();
    g.fillStyle = '#ffd23a';
    g.fillRect(20, 7, 24, 4);
  },
  teleport(g) {   // a violet ring with an arrow jumping into it
    g.strokeStyle = '#b07cff';
    g.lineWidth = 6;
    g.beginPath();
    g.ellipse(32, 46, 22, 10, 0, 0, Math.PI * 2);
    g.stroke();
    g.fillStyle = '#e9dcff';
    path(g, [[26, 6], [38, 6], [38, 26], [47, 26], [32, 44], [17, 26], [26, 26]]);
    g.fill();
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
  top(g) {   // a gun on a tripod behind sandbags
    g.fillStyle = '#b9a172';
    for (const x of [14, 26, 38, 50]) {
      g.beginPath();
      g.ellipse(x, 48, 7, 5, 0, 0, Math.PI * 2);
      g.fill();
    }
    g.strokeStyle = '#33372c';
    g.lineWidth = 3;
    path(g, [[22, 46], [32, 30], [42, 46]], false);
    g.stroke();
    g.fillStyle = '#5f6b3a';
    g.fillRect(20, 22, 22, 12);
    g.fillStyle = '#8c939b';
    g.fillRect(40, 24, 18, 3);
    g.fillRect(40, 29, 18, 3);
    g.fillStyle = '#ffd36a';
    g.beginPath();
    g.arc(59, 28, 3.5, 0, Math.PI * 2);
    g.fill();
  },
  // the towers: a stone tower, and what it fights with on top
  strelovod(g) {
    tower(g);
    g.fillStyle = '#c87533';
    for (let i = 0; i < 4; i++) g.fillRect(27, 24 - i * 5, 10, 3);
    g.fillStyle = '#dfe4ea';
    g.beginPath();
    g.arc(32, 8, 5, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = '#9fdcff';
    g.lineWidth = 2.5;
    path(g, [[37, 8], [46, 4], [42, 12], [54, 10]], false);
    g.stroke();
    path(g, [[27, 8], [18, 3], [22, 12], [10, 11]], false);
    g.stroke();
  },
  ogenj(g) {
    tower(g);
    g.fillStyle = '#3d3b38';
    path(g, [[20, 26], [44, 26], [38, 34], [26, 34]]);
    g.fill();
    g.fillStyle = '#ff8a2a';
    path(g, [[21, 26], [24, 12], [28, 20], [32, 4], [36, 20], [40, 12], [43, 26]]);
    g.fill();
    g.fillStyle = '#ffe36a';
    path(g, [[27, 26], [30, 16], [32, 20], [34, 14], [37, 26]]);
    g.fill();
  },
  mozar(g) {
    tower(g);
    g.save();
    g.translate(32, 30);
    g.rotate(-0.6);
    g.fillStyle = '#5f6b3a';
    g.fillRect(-6, -22, 12, 24);
    g.fillStyle = '#3d3b38';
    g.fillRect(-7.5, -24, 15, 4);
    g.restore();
    g.fillStyle = '#222';
    g.beginPath();
    g.arc(52, 8, 4.5, 0, Math.PI * 2);
    g.fill();
  },
  led(g) {
    tower(g);
    g.fillStyle = '#bfe8fb';
    path(g, [[32, 2], [40, 20], [32, 30], [24, 20]]);
    g.fill();
    g.fillStyle = '#7cc3e8';
    path(g, [[32, 2], [32, 30], [24, 20]]);
    g.fill();
    g.strokeStyle = '#e8f7ff';
    g.lineWidth = 2;
    for (const [x, y] of [[12, 14], [52, 14]]) {
      for (let i = 0; i < 3; i++) {
        const a = i * Math.PI / 3;
        g.beginPath();
        g.moveTo(x - Math.cos(a) * 6, y - Math.sin(a) * 6);
        g.lineTo(x + Math.cos(a) * 6, y + Math.sin(a) * 6);
        g.stroke();
      }
    }
  },
  ledmina(g) {   // a pale blue mine with a snowflake
    for (let i = 0; i < 8; i++) {
      const a = i * Math.PI / 4;
      g.fillStyle = '#5d7d96';
      g.beginPath();
      g.arc(32 + Math.cos(a) * 19, 32 + Math.sin(a) * 19, 4.5, 0, Math.PI * 2);
      g.fill();
    }
    g.fillStyle = '#b9e2f7';
    g.beginPath();
    g.arc(32, 32, 17, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = '#2d5d80';
    g.lineWidth = 2.5;
    for (let i = 0; i < 3; i++) {
      const a = i * Math.PI / 3;
      g.beginPath();
      g.moveTo(32 - Math.cos(a) * 11, 32 - Math.sin(a) * 11);
      g.lineTo(32 + Math.cos(a) * 11, 32 + Math.sin(a) * 11);
      g.stroke();
    }
  },
  past(g) {   // open jaws full of teeth
    g.strokeStyle = '#8a8682';
    g.lineWidth = 4;
    g.beginPath();
    g.arc(32, 32, 20, 0, Math.PI * 2);
    g.stroke();
    g.fillStyle = '#e8e5de';
    for (let i = 0; i < 14; i++) {
      const a = i / 14 * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
      path(g, [[32 + c * 18 - s * 3, 32 + s * 18 + c * 3], [32 + c * 10, 32 + s * 10], [32 + c * 18 + s * 3, 32 + s * 18 - c * 3]]);
      g.fill();
    }
    g.fillStyle = '#5a5652';
    g.fillRect(8, 30, 48, 4);
    g.beginPath();
    g.arc(32, 32, 5, 0, Math.PI * 2);
    g.fill();
  },
  jama(g) {   // a dark hole with an earth rim
    g.fillStyle = '#7d6040';
    g.beginPath();
    g.ellipse(32, 34, 26, 18, 0, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#0c0907';
    g.beginPath();
    g.ellipse(32, 35, 19, 12, 0, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#4fbf4f';   // a zombie's hand going down
    g.fillRect(29, 20, 6, 14);
    g.fillRect(26, 16, 3, 7);
    g.fillRect(30, 14, 3, 7);
    g.fillRect(34, 16, 3, 7);
  },
  zica(g) {   // posts and barbed wire
    g.fillStyle = '#6b5134';
    for (const x of [10, 32, 54]) g.fillRect(x - 3, 16, 6, 34);
    g.strokeStyle = '#c4c9ce';
    g.lineWidth = 2;
    for (const y of [24, 40]) {
      g.beginPath();
      g.moveTo(6, y);
      g.lineTo(58, y);
      g.stroke();
      for (let x = 16; x < 56; x += 11) {
        g.beginPath();
        g.moveTo(x - 3, y - 4);
        g.lineTo(x + 3, y + 4);
        g.moveTo(x + 3, y - 4);
        g.lineTo(x - 3, y + 4);
        g.stroke();
      }
    }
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
