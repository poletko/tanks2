// The stickers won with achievements (parts.js STICKERS): a round badge with a picture, for a turret's roof (tankmodel.js) and the
// list of achievements (trophies.js).
import * as THREE from '../vendor/three.module.js';
import { stickerOf } from './parts.js';

const SIZE = 128;
const kept = new Map(), looks = new Map();

function badge(id) {
  if (kept.has(id)) return kept.get(id);
  const [icon, back] = stickerOf({ sticker: id }), c = document.createElement('canvas'), g = c.getContext('2d'), m = SIZE / 2;
  c.width = c.height = SIZE;
  const disc = (r, color) => { g.fillStyle = color; g.beginPath(); g.arc(m, m, r, 0, Math.PI * 2); g.fill(); };
  disc(m, '#fffdf2');
  disc(m * 0.86, back);
  g.font = `${Math.round(SIZE * 0.58)}px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = '#fff';
  g.fillText(icon, m, m * 1.07);
  kept.set(id, c);
  return c;
}

const urls = new Map();
export function stickerURL(id) {
  if (!urls.has(id)) urls.set(id, badge(id).toDataURL());
  return urls.get(id);
}

const DISC = new THREE.CircleGeometry(1, 28).rotateZ(-Math.PI / 2);   // the picture upright for a barrel pointing up the screen

// the badge to put on a tank, 1 in radius, facing up; the material is shared by all tanks with it
export function stickerMesh(id) {
  if (!looks.has(id)) {
    const map = new THREE.CanvasTexture(badge(id));
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 4;
    looks.set(id, new THREE.MeshBasicMaterial({ map }));
  }
  return new THREE.Mesh(DISC, looks.get(id));
}
