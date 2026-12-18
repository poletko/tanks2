// Generic building facades, drawn on a canvas at startup: one atlas of STYLES columns, each with an upper-floor
// bay, a ground-floor shop bay and a ground-floor door bay. The wall shader tiles a bay along every wall and a
// floor up it, fitting whole bays and floors to each wall, so windows sit at real scale whatever the wall's size.
import * as THREE from '../vendor/three.module.js';

const CELL = 128;          // pixels per bay in the drawing (columns are stretched to fill the atlas width)
export const BAY = 3.4;    // metres: width of one window bay
export const FLOOR = 3.2;  // metres: storey height above the ground floor

// old-town plaster in a few colours
const OLD = [
  { wall: '#e4d4b4', trim: '#f4ecdc', shutter: null },
  { wall: '#e8c9a0', trim: '#f6ead6', shutter: '#4d6b4a' },
  { wall: '#efe6d6', trim: '#ffffff', shutter: null },
  { wall: '#d9b48c', trim: '#efe0c8', shutter: '#5a4634' },
  { wall: '#e9cfc4', trim: '#f8eee8', shutter: null },
  { wall: '#d8d0b0', trim: '#efeadb', shutter: '#3f5a66' },
];
// modern ones for tall buildings without a tiled roof; tower: fits a high-rise (GLASS_H in world.js and up)
const BLUE = ['#6d8594', '#324656', '#1c2833'], TEAL = ['#6f9a98', '#2f5552', '#1b302f'];
const BRONZE = ['#8a7a62', '#4a3c2c', '#251d15'], GREY = ['#5b6a73', '#2e3a42', '#1d252b'];
const MODERN = [
  { kind: 'strip', wall: '#bdbab2', glass: GREY },
  { kind: 'glass', wall: '#5d6b74', glass: BLUE, tower: true },
  { kind: 'glass', wall: '#4f6461', glass: TEAL, tower: true },
  { kind: 'glass', wall: '#6b5a44', glass: BRONZE, tower: true },
  { kind: 'punched', wall: '#e8e4da', glass: GREY },
  { kind: 'grid', wall: '#a39e94', glass: GREY },
  { kind: 'fins', wall: '#d6d2c8', glass: BLUE, tower: true },
  { kind: 'ribbon', wall: '#f0efe9', glass: BLUE, tower: true },
];
export const MODERN_FROM = OLD.length;
export const MODERN_STYLES = MODERN.map((s, k) => ({ index: OLD.length + k, tower: !!s.tower }));
export const CASTLE_STYLE = OLD.length + MODERN.length;
export const STYLES = CASTLE_STYLE + 1;
const CASTLE = { wall: '#ebe7de' };   // whitewashed limestone

function glass(g, x, y, w, h, tone = GREY) {
  const grad = g.createLinearGradient(x, y, x + w * 0.6, y + h);
  grad.addColorStop(0, tone[0]);
  grad.addColorStop(0.45, tone[1]);
  grad.addColorStop(1, tone[2]);
  g.fillStyle = grad;
  g.fillRect(x, y, w, h);
}

// light speckle so plaster isn't flat
function grain(g, x, y, w, h, amount) {
  for (let i = 0; i < 260; i++) {
    g.fillStyle = Math.random() < 0.5 ? `rgba(0,0,0,${amount})` : `rgba(255,255,255,${amount})`;
    g.fillRect(x + Math.random() * w, y + Math.random() * h, 2 + Math.random() * 3, 2 + Math.random() * 3);
  }
}

// ------------------------------------------------------------------ old town

// one upper-floor bay of an old house: a framed window with a sill, maybe shutters, a faint floor line
function oldUpper(g, x, s) {
  const C = CELL;
  g.fillStyle = s.wall;
  g.fillRect(x, 0, C, C);
  grain(g, x, 0, C, C, 0.035);
  g.fillStyle = 'rgba(0,0,0,0.08)';          // cornice line between floors
  g.fillRect(x, C - 6, C, 6);
  const wx = x + C * 0.34, wy = C * 0.2, ww = C * 0.32, wh = C * 0.5;
  if (s.shutter) {
    g.fillStyle = s.shutter;
    g.fillRect(wx - ww * 0.5, wy, ww * 0.46, wh);
    g.fillRect(wx + ww * 1.04, wy, ww * 0.46, wh);
    g.fillStyle = 'rgba(0,0,0,0.25)';
    for (let k = 0; k < 8; k++) {
      g.fillRect(wx - ww * 0.5, wy + k * wh / 8, ww * 0.46, 2);
      g.fillRect(wx + ww * 1.04, wy + k * wh / 8, ww * 0.46, 2);
    }
  }
  g.fillStyle = s.trim;                       // frame and sill
  g.fillRect(wx - 6, wy - 8, ww + 12, wh + 14);
  g.fillRect(wx - 10, wy + wh + 4, ww + 20, 7);
  glass(g, wx, wy, ww, wh);
  g.fillStyle = s.trim;                       // glazing bars
  g.fillRect(wx + ww / 2 - 2, wy, 4, wh);
  g.fillRect(wx, wy + wh * 0.38, ww, 4);
}

// the ground floor: a darker plinth, a shop window or a door
function oldGround(g, x, s, door) {
  const C = CELL;
  g.fillStyle = s.wall;
  g.fillRect(x, 0, C, C);
  grain(g, x, 0, C, C, 0.04);
  g.fillStyle = 'rgba(0,0,0,0.16)';           // rusticated plinth: horizontal joints
  for (let k = 0; k < 6; k++) g.fillRect(x, 10 + k * 20, C, 3);
  g.fillStyle = 'rgba(0,0,0,0.12)';
  g.fillRect(x, C - 16, C, 16);
  const ox = x + C * (door ? 0.3 : 0.14), ow = C * (door ? 0.4 : 0.72), oy = C * 0.22, oh = C * 0.78 - 16;
  g.fillStyle = s.trim;
  g.fillRect(ox - 6, oy - 6, ow + 12, oh + 6);
  if (door) {
    g.fillStyle = '#4a3526';
    g.fillRect(ox, oy, ow, oh);
    g.fillStyle = 'rgba(255,255,255,0.12)';
    g.fillRect(ox + ow / 2 - 1, oy, 2, oh);
  } else {
    glass(g, ox, oy, ow, oh);
    g.fillStyle = s.trim;
    g.fillRect(ox + ow / 2 - 2, oy, 4, oh);
  }
}

// ------------------------------------------------------------------ modern

function modernUpper(g, x, s) {
  const C = CELL;
  g.fillStyle = s.wall;
  g.fillRect(x, 0, C, C);
  if (s.kind === 'strip') {          // concrete bands with a strip of windows
    grain(g, x, 0, C, C, 0.03);
    glass(g, x, C * 0.28, C, C * 0.46, s.glass);
    g.fillStyle = '#9a978f';
    g.fillRect(x + C / 2 - 3, C * 0.28, 6, C * 0.46);
    g.fillRect(x, C * 0.28, 4, C * 0.46);
  } else if (s.kind === 'glass') {   // curtain wall: two panes a bay, a sheen on the upper half
    glass(g, x, 0, C, C, s.glass);
    g.fillStyle = 'rgba(200,220,230,0.22)';
    g.fillRect(x, 0, C, C * 0.45);
    g.fillStyle = s.wall;
    g.fillRect(x, 0, 5, C);
    g.fillRect(x + C / 2 - 2, 0, 4, C);
    g.fillRect(x, C - 7, C, 7);
  } else if (s.kind === 'punched') { // light render, two square windows a bay
    grain(g, x, 0, C, C, 0.025);
    for (const wx of [0.14, 0.56]) {
      g.fillStyle = 'rgba(0,0,0,0.18)';
      g.fillRect(x + C * wx - 3, C * 0.26 - 3, C * 0.3 + 6, C * 0.42 + 6);
      glass(g, x + C * wx, C * 0.26, C * 0.3, C * 0.42, s.glass);
    }
  } else if (s.kind === 'grid') {    // brutalist concrete frame with deep-set windows
    grain(g, x, 0, C, C, 0.05);
    g.fillStyle = 'rgba(0,0,0,0.35)';
    g.fillRect(x + 14, 14, C - 28, C - 34);
    glass(g, x + 20, 20, C - 40, C - 46, s.glass);
    g.fillStyle = 'rgba(0,0,0,0.12)';
    g.fillRect(x, C - 10, C, 10);
  } else if (s.kind === 'fins') {    // full-height glass between pale vertical fins
    glass(g, x, 0, C, C, s.glass);
    g.fillStyle = 'rgba(0,0,0,0.25)';
    g.fillRect(x, C - 5, C, 5);
    g.fillStyle = s.wall;
    for (const fx of [0, 0.5]) g.fillRect(x + C * fx, 0, 14, C);
    g.fillStyle = 'rgba(0,0,0,0.2)';
    for (const fx of [0, 0.5]) g.fillRect(x + C * fx + 14, 0, 4, C);
  } else {                           // ribbon: thick white bands, dark glass between
    g.fillStyle = s.wall;
    g.fillRect(x, 0, C, C);
    glass(g, x, C * 0.18, C, C * 0.5, s.glass);
    g.fillStyle = 'rgba(0,0,0,0.25)';
    g.fillRect(x, C * 0.68, C, 4);
  }
}

function modernGround(g, x, s, door) {
  const C = CELL;
  g.fillStyle = s.kind === 'strip' || s.kind === 'grid' ? '#8e8b84' : s.wall;
  g.fillRect(x, 0, C, C);
  g.fillStyle = 'rgba(0,0,0,0.25)';
  g.fillRect(x, 0, C, 6);
  if (door) {
    glass(g, x + C * 0.25, C * 0.2, C * 0.5, C * 0.8, GREY);
    g.fillStyle = 'rgba(255,255,255,0.3)';
    g.fillRect(x + C / 2 - 1, C * 0.2, 2, C * 0.8);
  } else {
    glass(g, x + 6, C * 0.15, C - 12, C * 0.85 - 10, s.glass);
  }
  g.fillStyle = 'rgba(255,255,255,0.18)';
  g.fillRect(x + 6, C * 0.15, C - 12, 3);
}

// ------------------------------------------------------------------ castle

// ashlar: courses of stone blocks, each a slightly different tone
function stone(g, x, y, w, h) {
  g.fillStyle = CASTLE.wall;
  g.fillRect(x, y, w, h);
  const course = 16;
  for (let r = 0; r * course < h; r++) {
    const off = r % 2 ? 0 : 18;
    for (let c = -1; c * 36 < w; c++) {
      const v = Math.floor(Math.random() * 30) - 15;
      g.fillStyle = v > 0 ? `rgba(255,255,250,${v / 140})` : `rgba(60,50,40,${-v / 260})`;
      g.fillRect(x + c * 36 + off, y + r * course, 36, course);
    }
    g.fillStyle = 'rgba(90,80,70,0.16)';   // mortar
    g.fillRect(x, y + r * course, w, 2);
    for (let c = -1; c * 36 < w; c++) g.fillRect(x + c * 36 + off, y + r * course, 2, course);
  }
  g.fillStyle = 'rgba(60,40,20,0.04)';      // weathering streaks
  for (let i = 0; i < 6; i++) g.fillRect(x + Math.random() * w, y, 3 + Math.random() * 5, h);
}

// a dark opening with a round top, in a lighter stone surround
function arch(g, cx, top, w, h, fill) {
  for (const [grow, style] of [[7, '#f7f5ef'], [0, fill]]) {
    g.fillStyle = style;
    g.beginPath();
    const r = w / 2 + grow;
    g.moveTo(cx - r, top + h + grow);
    g.lineTo(cx - r, top + w / 2);
    g.arc(cx, top + w / 2, r, Math.PI, 0);
    g.lineTo(cx + r, top + h + grow);
    g.closePath();
    g.fill();
  }
}

function castleUpper(g, x) {
  stone(g, x, 0, CELL, CELL);
  arch(g, x + CELL / 2, CELL * 0.22, CELL * 0.16, CELL * 0.44, '#1e1a16');   // narrow arched window
}

function castleGround(g, x, gate) {
  stone(g, x, 0, CELL, CELL);
  g.fillStyle = 'rgba(30,20,10,0.1)';       // battered base
  g.fillRect(x, CELL - 22, CELL, 22);
  if (gate) {
    arch(g, x + CELL / 2, CELL * 0.18, CELL * 0.52, CELL * 0.82, '#4a3220');
    g.fillStyle = 'rgba(0,0,0,0.3)';        // planks
    for (let k = 1; k < 5; k++) g.fillRect(x + CELL * (0.24 + k * 0.104), CELL * 0.3, 3, CELL * 0.7);
  } else {
    arch(g, x + CELL / 2, CELL * 0.3, CELL * 0.08, CELL * 0.26, '#1e1a16');   // arrow slit
  }
}

// ------------------------------------------------------------------ atlas

// rows top to bottom in the canvas: upper bay, ground-floor shop, ground-floor door, plain wall
// (the canvas is flipped on upload, so in the shader the upper bay is row 3 and the door row 1)
export function facadeTexture(renderer) {
  const c = document.createElement('canvas');
  c.width = 2048;
  c.height = 512;
  const g = c.getContext('2d');
  g.scale(c.width / (STYLES * CELL), 1);
  const all = [...OLD, ...MODERN, CASTLE];
  all.forEach((s, k) => {
    const x = k * CELL, castle = s === CASTLE;
    g.save();
    if (castle) castleUpper(g, x); else if (s.kind) modernUpper(g, x, s); else oldUpper(g, x, s);
    g.translate(0, CELL);
    if (castle) castleGround(g, x, false); else if (s.kind) modernGround(g, x, s, false); else oldGround(g, x, s, false);
    g.translate(0, CELL);
    if (castle) castleGround(g, x, true); else if (s.kind) modernGround(g, x, s, true); else oldGround(g, x, s, true);
    g.translate(0, CELL);   // last row: plain wall, so nothing odd bleeds in at small mipmaps
    if (castle) stone(g, x, 0, CELL, CELL);
    else {
      g.fillStyle = s.wall;
      g.fillRect(x, 0, CELL, CELL);
    }
    g.restore();
  });
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  return tex;
}

// Wall material. Per vertex: uv = (bays along the wall, metres up), wall = (style, building height,
// plain: 1 on walls too short for a window), shade = sun, ground darkening and a per-building tint.
export function facadeMaterial(tex) {
  return new THREE.ShaderMaterial({
    uniforms: { atlas: { value: tex } },
    side: THREE.DoubleSide,
    vertexShader: `
      attribute vec3 wall;
      attribute vec3 shade;
      attribute float damage;
      varying vec2 vUv;
      varying vec3 vWall;
      varying vec3 vShade;
      varying float vDamage;
      void main() {
        vUv = uv;
        vDamage = damage;
        vWall = wall;
        vShade = shade;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `
      uniform sampler2D atlas;
      varying vec2 vUv;
      varying vec3 vWall;
      varying vec3 vShade;
      varying float vDamage;
      const float ROWS = 4.0;   // atlas rows: plain, door, shop, upper (bottom to top)
      const float STYLES = ${STYLES.toFixed(1)};
      void main() {
        float h = vWall.y, z = vUv.y;
        bool castle = abs(vWall.x - ${CASTLE_STYLE.toFixed(1)}) < 0.5;
        float ground = h < 6.5 ? 0.0 : min(4.3, h * 0.3);
        float top = h < 6.5 ? 0.0 : castle ? 1.4 : 0.7;        // plain band under the roof
        // battlements: cut every other third of a bay out of the castle's top 0.9 m
        if (castle && z > h - 0.9 && fract(vUv.x * 3.0) > 0.5) discard;
        float upper = max(h - ground - top, 0.1);
        float floors = max(1.0, floor(upper / ${FLOOR.toFixed(1)} + 0.5));
        float fh = upper / floors;
        float bay = floor(vUv.x);
        // which atlas row and where in the bay
        float row; float ly;
        if (z < ground) {
          // a door now and then, picked from the bay number so it stays put
          row = fract(sin(bay * 12.9898 + vWall.x * 78.233) * 43758.5453) < (castle ? 0.07 : 0.22) ? 1.0 : 2.0;
          ly = z / ground;
        } else {
          row = 3.0;
          ly = fract((z - ground) / fh);
        }
        float lx = fract(vUv.x);
        // the castle's windows are few: one bay in three, every other floor; arrow slits one bay in three
        float storey = floor((z - ground) / fh);
        bool bare = castle && ((row == 3.0 && (abs(mod(bay, 3.0) - 1.0) > 0.5 || mod(storey, 2.0) > 0.5)) || (row == 2.0 && abs(mod(bay, 3.0) - 1.0) > 0.5));
        if (vWall.z > 0.5 || z > h - top || bare) {   // plain wall
          row = 0.0;
          ly = fract(z / 3.2);
        }
        lx = clamp(lx, 0.02, 0.98);
        ly = clamp(ly, 0.02, 0.98);
        vec2 a = vec2((vWall.x + lx) / STYLES, (row + ly) / ROWS);
        // gradients of the unwrapped coordinates, so mipmaps don't seam at every bay and floor edge
        vec2 g = vec2(vUv.x / STYLES, z / fh / ROWS);
        vec3 col = textureGrad(atlas, a, dFdx(g), dFdy(g)).rgb;
        // shell damage (destruction.js): darker, and cracked in patches that spread as it wears down
        col *= 1.0 - 0.45 * vDamage;
        if (fract(sin(dot(floor(vec2(vUv.x * 6.0, z * 2.0)), vec2(12.9898, 78.233))) * 43758.5453) < vDamage * 0.5) col *= 0.5;
        gl_FragColor = vec4(col * vShade, 1.0);
        #include <colorspace_fragment>
      }`,
  });
}
