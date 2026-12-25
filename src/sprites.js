// Sprites drawn in code, ported from Tank Arena's make_tank_sprites. Units are Tank Arena pixels
// (the body is 40 x 40, facing +x) scaled by S for a crisp texture.
import * as THREE from '../vendor/three.module.js';

const S = 5;

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w * S;
  c.height = h * S;
  const ctx = c.getContext('2d');
  ctx.scale(S, S);
  return [c, ctx];
}

function rrect(ctx, x, y, w, h, r, fill) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
}

function circle(ctx, x, y, r, fill) {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = fill;
  ctx.fill();
}

const rgb = (c, k = 1, add = 0) => `rgb(${c.map(v => Math.min(255, Math.round(v * k + add))).join(',')})`;

function texture(c) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function bodyFrame(color, phase) {
  const [c, ctx] = canvas(40, 40);
  for (const ty of [2, 29]) {
    rrect(ctx, 1, ty, 38, 9, 3, 'rgb(28,28,32)');
    ctx.fillStyle = 'rgb(78,78,84)';
    for (let x = -4; x < 44; x += 4) {
      const xx = x - phase;
      if (xx >= 2 && xx <= 37) ctx.fillRect(xx, ty + 1, 1.5, 7);
    }
    ctx.strokeStyle = 'rgb(60,60,66)';
    ctx.lineWidth = 1;
    rrect(ctx, 1.5, ty + 0.5, 37, 8, 3);
    ctx.stroke();
    for (const wx of [6, 14, 22, 30]) circle(ctx, wx + 1, ty + 4.5, 2, 'rgb(50,50,56)');
  }
  rrect(ctx, 4, 7, 32, 26, 5, rgb(color, 0.5));
  rrect(ctx, 5, 8, 30, 24, 5, rgb(color));
  rrect(ctx, 6, 9, 28, 4, 3, rgb(color, 1.2, 35));
  rrect(ctx, 6, 27, 28, 4, 3, rgb(color, 0.75));
  ctx.fillStyle = rgb(color, 0.5);
  for (let i = 0; i < 4; i++) ctx.fillRect(8 + i * 2.5, 14, 1.2, 12);   // engine grille at the back
  rrect(ctx, 31, 11, 3, 18, 1, rgb(color, 1.2, 35));
  circle(ctx, 33, 12, 1, 'rgb(255,245,200)');   // headlights
  circle(ctx, 33, 28, 1, 'rgb(255,245,200)');
  return c;
}

// a copy of src with every opaque pixel washed toward fill (alpha 0..1)
function tinted(src, fill) {
  const c = document.createElement('canvas');
  c.width = src.width;
  c.height = src.height;
  const ctx = c.getContext('2d');
  ctx.drawImage(src, 0, 0);
  ctx.globalCompositeOperation = 'source-atop';
  ctx.fillStyle = fill;
  ctx.fillRect(0, 0, c.width, c.height);
  return c;
}

// flat silhouettes of a tank (the tank itself is 3D, tankmodel.js): its shadow, and what shows through buildings
export function makeTankTextures(color) {
  const body = bodyFrame(color, 0);
  return {
    shadow: texture(tinted(body, 'rgb(0,0,0)')),
    bodyWhite: texture(tinted(body, 'rgba(255,255,255,0.85)')),
    body: texture(body),      // V4: under a roof
    finder: makeFinderTexture(color),
  };
}

// V4: round a tank under a roof: a ring in its colour, cased in white and dark, with four marks pointing in
export function makeFinderTexture(color) {
  const c = document.createElement('canvas'), ctx = c.getContext('2d');
  c.width = c.height = 256;
  ctx.translate(128, 128);
  for (const [w, col] of [[30, 'rgba(20,20,26,0.9)'], [22, '#fff'], [13, rgb(color)]]) {
    ctx.lineWidth = w;
    ctx.strokeStyle = col;
    ctx.beginPath();
    ctx.arc(0, 0, 98, 0, 7);
    ctx.stroke();
    for (let k = 0; k < 4; k++) {
      ctx.rotate(Math.PI / 2);
      ctx.beginPath();
      ctx.moveTo(98, 0);
      ctx.lineTo(74 + (30 - w) / 2, 0);
      ctx.stroke();
    }
  }
  return texture(c);
}

// soft round blob, white, for glows and particles (tinted per instance)
export function makeGlowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.35, 'rgba(255,255,255,0.6)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  return texture(c);
}

// scorch mark left by an explosion
export function makeScorchTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(15,12,10,0.75)');
  g.addColorStop(0.5, 'rgba(25,20,15,0.45)');
  g.addColorStop(1, 'rgba(30,25,20,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  return texture(c);
}
