// Generic building facades, drawn on a canvas at startup: one atlas of STYLES columns, each with an upper-floor
// bay, a ground-floor shop bay and a ground-floor door bay. The wall shader tiles a bay along every wall and a
// floor up it, fitting whole bays and floors to each wall, so windows sit at real scale whatever the wall's size.
// The atlas has no wall or trim colours in it: those come with every building (facadeColours), so houses that differ
// only in them share a column. Where the wall shows, the atlas is transparent, with only dirt, joints and shadows drawn
// over it. It is drawn twice, trim black and trim white, and the shader picks between the two by the trim's colour.
import * as THREE from '../vendor/three.module.js';
import { MAP } from './maps.js';
import { SNOW_LEVEL } from './snow.js';

const ROWS = 5;            // of a band of the atlas
const COLS = 32;           // styles side by side in a band; more of them go in further bands
const CELL = 128;          // pixels per bay in the drawing (columns are stretched to fill the atlas width)
export const BAY = 3.4;    // metres: width of one window bay
export const FLOOR = 3.2;  // metres: storey height above the ground floor

// old-town plaster in a few colours
const LJUBLJANA = [
  { wall: '#e4d4b4', trim: '#f4ecdc', shutter: null },
  { wall: '#e8c9a0', trim: '#f6ead6', shutter: '#4d6b4a' },
  { wall: '#efe6d6', trim: '#ffffff', shutter: null },
  { wall: '#d9b48c', trim: '#efe0c8', shutter: '#5a4634' },
  { wall: '#e9cfc4', trim: '#f8eee8', shutter: null },
  { wall: '#d8d0b0', trim: '#efeadb', shutter: '#3f5a66' },
];
// Piran: Venetian colours, each style with its own windows (drawn by coastUpper and coastGround). suits: the kind of
// building it is for (world.js); window: 'rect', 'arch' (round top), 'gothic' (pointed) or 'small'; shutter: open
// beside the window, on the alternative bays closed over it; extra: what else those bays have, 'balcony', 'washing',
// 'pots' (flowers on the sill), 'triple' (three narrow windows together) or 'blank' (a bricked-up window);
// bare: rubble stone showing through the plaster, 0 to 1
const PIRAN = [
  { suits: 'house', wall: '#e9c98f', trim: '#f3ecdd', shutter: '#3f6b4c', window: 'rect', extra: 'washing' },
  { suits: 'house', wall: '#d98f6c', trim: '#f0e2d0', shutter: '#4a5f45', window: 'rect', extra: 'pots' },
  { suits: 'house', wall: '#f0e3cb', trim: '#d9cdb8', shutter: '#7a4a2e', window: 'rect', extra: 'blank', bare: 0.25 },
  { suits: 'house', wall: '#c8bca6', trim: '#e6dfd0', shutter: '#5b7f8f', window: 'small', extra: 'pots', bare: 1 },
  { suits: 'house', wall: '#e6b3a0', trim: '#f7ebe2', shutter: '#56705c', window: 'rect', extra: 'balcony' },
  { suits: 'house', wall: '#f2d9a6', trim: '#ffffff', shutter: '#8c3f33', window: 'arch', extra: 'washing' },
  { suits: 'house', wall: '#bfd0c4', trim: '#f2f0e6', shutter: '#e8e2d2', window: 'rect', extra: 'pots' },
  { suits: 'house', wall: '#c9604a', trim: '#efdcc6', shutter: '#3c4f42', window: 'small', extra: 'washing', bare: 0.12 },
  { suits: 'house', wall: '#d8d2c6', trim: '#f4f1ea', shutter: '#3d6480', window: 'rect', extra: 'blank' },
  { suits: 'house', wall: '#e2a95e', trim: '#f4e7cf', shutter: '#5a4030', window: 'arch', extra: 'balcony' },
  { suits: 'palace', wall: '#efe4cc', trim: '#ffffff', shutter: null, window: 'arch', extra: 'triple', cornice: true },
  { suits: 'palace', wall: '#e5bd8a', trim: '#fbf3e4', shutter: '#4d6b4a', window: 'rect', extra: 'balcony', cornice: true },
  { suits: 'palace', wall: '#dfa793', trim: '#f8ece0', shutter: null, window: 'rect', extra: 'triple', cornice: true },
  { suits: 'gothic', wall: '#b8402f', trim: '#f2e8d6', shutter: null, window: 'gothic', extra: 'balcony', cornice: true },
  { suits: 'villa', wall: '#f3eee2', trim: '#ffffff', shutter: '#4f7a5a', window: 'rect', extra: 'balcony' },
  { suits: 'villa', wall: '#ecd3ae', trim: '#fff8ea', shutter: '#8a5a3a', window: 'rect', extra: 'pots' },
  { suits: 'villa', wall: '#e7c3b0', trim: '#ffffff', shutter: '#6d7c80', window: 'arch', extra: 'pots' },
  { suits: 'church', wall: '#ddd3bf', trim: '#f3eddf', shutter: null, window: 'arch', tall: true, extra: 'blank', bare: 0.5 },
];
const COAST = MAP.facades === 'piran', OLD = COAST ? PIRAN : LJUBLJANA;
// what each old-town style is for, or null where any of them goes with any building
export const OLD_KINDS = COAST ? PIRAN.map(s => s.suits) : null;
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

// Real houses: data/facades.json (and data/piran/facades.json) says how a house looks on photos, by OSM id:
//   wall, trim      colours; base: the ground floor's, where it differs
//   shutter         colour, none without it
//   floors          storeys above the ground floor, 0: a low pavilion (also gives the height where nothing better is known: world.js)
//   bay             metres from window to window
//   window          'rect', 'arch', 'gothic', 'small', 'wide' (modern, three panes) or 'blank' (a wall without any)
//   ground          'shop', 'arcade' (shops behind round arches), 'window', 'arch' (a church's portal) or 'plain'; doors come in between
//   extra           on some bays: 'balcony', 'washing', 'pots', 'triple' or 'blank'
//   cornice, tall, bare, awning, stone (brick with pale stones, the National Library)
//   src             the photo it was read from (listed in the file)
//   kind            'glass', 'punched' ...: drawn as that modern style instead
// Those that differ in more than wall, base and trim get a column each after the generated ones; shutters and awnings no
// further apart than SAME count as the same (the atlas has room for 192 columns: 4096 x 4096, what an iPad's canvas can
// take). Returns a style number per building, -1: not known
const SAME = 8;              // of 255
const PAINT = ['shutter', 'awning'];
const rgbOf = c => [1, 3, 5].map(k => parseInt(c.slice(k, k + 2), 16));

function sameLook(a, b) {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  return [...keys].every(k => {
    if (!PAINT.includes(k) || !a[k] || !b[k]) return a[k] === b[k];
    const q = rgbOf(b[k]);
    return rgbOf(a[k]).every((v, i) => Math.abs(v - q[i]) <= SAME);
  });
}

let realStyles = [];
export function useReal(buildings) {
  const seen = [];
  realStyles = [];
  return buildings.map(b => {
    if (!b.real) return -1;
    const { floors, bay, src, wall, base, trim, ...look } = b.real;
    let k = seen.findIndex(o => sameLook(o, look));
    if (k < 0) {
      k = seen.push(look) - 1;
      realStyles.push({ window: 'rect', shutter: null, glass: look.kind === 'glass' ? TEAL : GREY, ...look, real: true });
    }
    return STYLES + k;
  });
}

// a building's own colours, 0-255: of its wall, of its ground floor's wall and of the trim
export function facadeColours(style, real) {
  const s = style >= STYLES ? real : [...OLD, ...MODERN, CASTLE][style];
  return { wall: rgbOf(s.wall), base: rgbOf(s.base || s.wall), trim: rgbOf(s.trim || '#ffffff') };
}

// the same every time, so that both drawings of the atlas get their dirt and stones in the same places
let seed = 1;
function random() {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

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
    g.fillStyle = random() < 0.5 ? `rgba(0,0,0,${amount})` : `rgba(255,255,255,${amount})`;
    g.fillRect(x + random() * w, y + random() * h, 2 + random() * 3, 2 + random() * 3);
  }
}

// ------------------------------------------------------------------ old town

// one upper-floor bay of an old house: a framed window with a sill, maybe shutters, a faint floor line
function oldUpper(g, x, s) {
  const C = CELL;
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

// ------------------------------------------------------------------ Piran

// rubble stone where the plaster has come off: share of the w x h area
function rubble(g, x, y, w, h, share) {
  if (!share) return;
  for (let i = 0; i < 260 * share; i++) {
    const v = 150 + random() * 65, bw = 9 + random() * 12, bh = 6 + random() * 5;
    g.fillStyle = `rgba(${v}, ${v * 0.94}, ${v * 0.82}, 0.8)`;
    // patches near the corner of the bay when it is only a little
    const px = share < 1 ? random() ** 2 * w * 0.8 : random() * w;
    const py = share < 1 ? h - random() ** 2 * h * 0.7 : random() * h;
    g.fillRect(x + Math.min(px, w - bw), y + Math.min(py, h - bh), bw, bh);
    g.strokeStyle = 'rgba(80, 66, 50, 0.35)';
    g.lineWidth = 1;
    g.strokeRect(x + Math.min(px, w - bw), y + Math.min(py, h - bh), bw, bh);
  }
}

// the outline of an opening with a flat, round or pointed top, its top at y
function opening(g, kind, x, y, w, h) {
  g.beginPath();
  g.moveTo(x, y + h);
  if (kind === 'arch') {
    g.lineTo(x, y + w / 2);
    g.arc(x + w / 2, y + w / 2, w / 2, Math.PI, 0);
  } else if (kind === 'gothic') {   // a Venetian ogee
    g.lineTo(x, y + w * 0.75);
    g.quadraticCurveTo(x, y + w * 0.3, x + w * 0.38, y + w * 0.2);
    g.lineTo(x + w / 2, y - w * 0.12);
    g.lineTo(x + w * 0.62, y + w * 0.2);
    g.quadraticCurveTo(x + w, y + w * 0.3, x + w, y + w * 0.75);
  } else {
    g.lineTo(x, y);
    g.lineTo(x + w, y);
  }
  g.lineTo(x + w, y + h);
  g.closePath();
}

// fill: a colour, 'wall' or none for glass
function framed(g, kind, x, y, w, h, trim, fill) {
  g.fillStyle = trim;
  opening(g, kind, x - 5, y - 6, w + 10, h + 9);
  g.fill();
  if (fill) {
    if (fill === 'wall') g.globalCompositeOperation = 'destination-out';   // the wall shows through again
    else g.fillStyle = fill;
    opening(g, kind, x, y, w, h);
    g.fill();
    g.globalCompositeOperation = 'source-over';
    return;
  }
  g.save();
  opening(g, kind, x, y, w, h);
  g.clip();
  glass(g, x, y - 6, w, h + 6);
  g.fillStyle = trim;
  g.fillRect(x + w / 2 - 1.5, y, 3, h);
  g.fillRect(x, y + h * 0.42, w, 3);
  g.restore();
}

function louvres(g, x, y, w, h, color) {
  g.fillStyle = color;
  g.fillRect(x, y, w, h);
  g.fillStyle = 'rgba(0, 0, 0, 0.22)';
  for (let k = 1; k < 10; k++) g.fillRect(x + 2, y + k * h / 10, w - 4, 2);
  g.strokeStyle = 'rgba(0, 0, 0, 0.3)';
  g.lineWidth = 1.5;
  g.strokeRect(x, y, w, h);
}

// an upper-floor bay; alt: the one that turns up now and then among them
function coastUpper(g, x, s, alt) {
  const C = CELL, kind = s.window === 'small' ? 'rect' : s.window;
  grain(g, x, 0, C, C, 0.04);
  rubble(g, x, 0, C, C, s.bare);
  if (s.stone) stones(g, x, 0, C, C);
  if (s.window === 'blank') return;
  if (s.window === 'wide') return wideWindow(g, x, s, alt && s.extra === 'balcony');
  g.fillStyle = 'rgba(70, 50, 30, 0.05)';   // salt and rain
  for (let i = 0; i < 4; i++) g.fillRect(x + random() * C, 0, 3 + random() * 8, C);
  if (s.cornice) {
    g.fillStyle = s.trim;
    g.fillRect(x, C - 7, C, 5);
    g.fillStyle = 'rgba(0, 0, 0, 0.18)';
    g.fillRect(x, C - 2, C, 2);
  }
  const w = C * (s.window === 'small' ? 0.24 : s.tall ? 0.2 : 0.28), h = C * (s.window === 'small' ? 0.34 : s.tall ? 0.62 : 0.5);
  const wx = x + (C - w) / 2, wy = C * (s.window === 'small' ? 0.3 : 0.2), extra = alt ? s.extra : null;
  if (extra === 'blank') {   // bricked up, its frame still there
    framed(g, kind, wx, wy, w, h, s.trim, 'wall');
    g.fillStyle = 'rgba(0, 0, 0, 0.07)';
    opening(g, kind, wx, wy, w, h);
    g.fill();
    return;
  }
  if (extra === 'triple') {
    for (const k of [-1, 0, 1]) framed(g, kind, x + C / 2 + k * C * 0.25 - C * 0.09, wy, C * 0.18, h, s.trim);
    g.fillStyle = s.trim;
    g.fillRect(x + C * 0.12, wy + h + 4, C * 0.76, 6);
    return;
  }
  const door = extra === 'balcony';
  framed(g, kind, wx, wy, w, door ? C * 0.72 : h, s.trim);
  if (s.shutter) {
    const sw = w * 0.52, top = kind === 'arch' ? wy + w * 0.3 : wy, sh = (door ? C * 0.72 : h) - (top - wy);
    if (extra === 'washing' || extra === 'pots') {   // one leaf closed over half the window
      louvres(g, wx, top, w / 2, sh, s.shutter);
      louvres(g, wx + w + 4, top, sw, sh, s.shutter);
    } else {
      louvres(g, wx - sw - 4, top, sw, sh, s.shutter);
      louvres(g, wx + w + 4, top, sw, sh, s.shutter);
    }
  }
  if (door) {
    g.fillStyle = s.trim;                     // slab, on two brackets
    g.fillRect(x + C * 0.12, C * 0.9, C * 0.76, 7);
    g.fillStyle = 'rgba(0, 0, 0, 0.3)';
    g.fillRect(x + C * 0.12, C * 0.9 + 7, C * 0.76, 3);
    g.fillStyle = s.window === 'gothic' ? s.trim : '#2c2a28';
    g.fillRect(x + C * 0.12, C * 0.64, C * 0.76, 3);
    for (let k = 0; k <= 12; k++) g.fillRect(x + C * 0.12 + k * C * 0.76 / 12 - 1, C * 0.64, s.window === 'gothic' ? 4 : 2, C * 0.26);
    return;
  }
  g.fillStyle = s.trim;
  g.fillRect(wx - 8, wy + h + 3, w + 16, 5);
  if (extra === 'pots') {
    for (let i = 0; i < 26; i++) {
      g.fillStyle = ['#3f7a3a', '#5a9448', '#d8394a', '#ee6a8a', '#2f6331'][i % 5];
      g.beginPath();
      g.arc(wx - 5 + random() * (w + 10), wy + h - 5 + random() * 11, 3.5, 0, 7);
      g.fill();
    }
  } else if (extra === 'washing') {
    const y = wy + h + 13;
    g.fillStyle = 'rgba(40, 40, 40, 0.6)';
    g.fillRect(x + 4, y, C - 8, 1.5);
    ['#ffffff', '#7fa8c9', '#f3e3a0', '#d9705f', '#ffffff'].forEach((c, k) => {
      g.fillStyle = c;
      g.fillRect(x + 10 + k * 22, y + 1, 15, 12 + (k * 7) % 11);
    });
  }
}

// a modern window of three panes, or a door to a balcony
function wideWindow(g, x, s, balcony) {
  const C = CELL, wx = x + C * 0.18, w = C * 0.64, y = C * 0.24, h = C * (balcony ? 0.66 : 0.44);
  g.fillStyle = s.trim;
  g.fillRect(wx - 4, y - 4, w + 8, h + 8);
  glass(g, wx, y, w, h);
  g.fillStyle = s.trim;
  for (const k of [1, 2]) g.fillRect(wx + k * w / 3 - 2, y, 4, h);
  if (!balcony) return;
  g.fillRect(x + C * 0.08, C * 0.6, C * 0.84, C * 0.28);
  g.fillStyle = 'rgba(0, 0, 0, 0.3)';
  g.fillRect(x + C * 0.08, C * 0.88, C * 0.84, 4);
}

// pale stones set all over a brick wall
function stones(g, x, y, w, h) {
  for (let i = 0; i < 46; i++) {
    g.fillStyle = i % 3 ? '#d9d2c4' : '#c2b9a8';
    g.fillRect(x + random() * w, y + Math.floor(random() * h / 6) * 6, 8 + random() * 20, 5);
  }
}

// a real house's ground floor
function realGround(g, x, s, door) {
  const C = CELL;
  grain(g, x, 0, C, C, 0.04);
  rubble(g, x, 0, C, C, s.bare);
  g.fillStyle = 'rgba(0, 0, 0, 0.13)';
  g.fillRect(x, C - 14, C, 14);
  g.fillStyle = s.trim;                       // band under the first floor
  g.fillRect(x, 0, C, 5);
  if (s.ground === 'arch') {
    if (door) framed(g, 'arch', x + C * 0.3, C * 0.16, C * 0.4, C * 0.84, s.trim, '#4a3526');
  } else if (door && s.ground !== 'plain') {
    const arch = s.ground === 'arcade' || s.window === 'arch';
    framed(g, arch ? 'arch' : 'rect', x + C * 0.32, C * 0.2, C * 0.36, C * 0.8, s.trim, '#503a2a');
    g.fillStyle = 'rgba(0, 0, 0, 0.3)';
    g.fillRect(x + C / 2 - 1, C * 0.34, 2, C);
  } else if (s.ground === 'arcade') {
    framed(g, 'arch', x + C * 0.24, C * 0.2, C * 0.52, C * 0.8 - 14, s.trim);
  } else if (s.ground === 'shop') {
    g.fillStyle = s.trim;
    g.fillRect(x + C * 0.1, C * 0.2, C * 0.8, C * 0.8 - 14);
    glass(g, x + C * 0.13, C * 0.26, C * 0.74, C * 0.74 - 14);
    if (s.awning) {
      g.fillStyle = s.awning;
      g.fillRect(x + C * 0.06, C * 0.12, C * 0.88, C * 0.2);
    }
  } else if (s.ground !== 'plain') {
    framed(g, 'rect', x + C * 0.34, C * 0.26, C * 0.32, C * 0.4, s.trim);
  }
}

// the ground floor of a lane: small barred windows and stone doorways, on some houses a shop under an awning
function coastGround(g, x, s, door) {
  const C = CELL;
  grain(g, x, 0, C, C, 0.05);
  rubble(g, x, 0, C, C, Math.min(1, (s.bare || 0) + 0.15));
  g.fillStyle = '#cfc6b4';                    // a course of Istrian stone
  g.fillRect(x, C - 18, C, 18);
  g.fillStyle = 'rgba(60, 50, 40, 0.3)';
  for (let k = 0; k < 4; k++) g.fillRect(x + k * C / 4, C - 18, 1.5, 18);
  const top = s.window === 'gothic' ? 'gothic' : s.window === 'arch' || s.cornice ? 'arch' : 'rect';
  if (door) {
    const w = C * 0.34, y = C * 0.22;
    framed(g, top, x + (C - w) / 2, y, w, C - y, '#e9e3d5', s.shutter || '#5a3b28');
    g.fillStyle = 'rgba(0, 0, 0, 0.25)';
    g.fillRect(x + C / 2 - 1, y + w / 2, 2, C);
    for (const k of [0.45, 0.68]) g.fillRect(x + (C - w) / 2 + 4, C * k, w - 8, 2);
  } else if (s.shop ?? (s.extra === 'balcony' || s.cornice)) {
    glass(g, x + C * 0.14, C * 0.3, C * 0.72, C * 0.7 - 18);
    g.fillStyle = s.trim;
    g.fillRect(x + C * 0.49, C * 0.3, 3, C * 0.7 - 18);
    for (let k = 0; k < 10; k++) {            // striped awning
      g.fillStyle = k % 2 ? '#f6f1e6' : s.shutter || '#a5382f';
      g.beginPath();
      g.moveTo(x + C * (0.1 + k * 0.08), C * 0.14);
      g.lineTo(x + C * (0.18 + k * 0.08), C * 0.14);
      g.lineTo(x + C * (0.18 + k * 0.08), C * 0.36);
      g.lineTo(x + C * (0.1 + k * 0.08), C * 0.36);
      g.fill();
    }
  } else {
    const w = C * 0.28, wx = x + (C - w) / 2, wy = C * 0.28, h = C * 0.34;
    framed(g, 'rect', wx, wy, w, h, '#e2dbcb');
    g.fillStyle = '#33302c';
    for (let k = 0; k <= 4; k++) g.fillRect(wx + k * w / 4 - 1, wy, 2, h);
    g.fillRect(wx, wy + h * 0.5, w, 2);
  }
}

// ------------------------------------------------------------------ modern

function modernUpper(g, x, s) {
  const C = CELL;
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
    g.clearRect(x, 0, 5, C);           // bars in the wall's colour
    g.clearRect(x + C / 2 - 2, 0, 4, C);
    g.clearRect(x, C - 7, C, 7);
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
    for (const fx of [0, 0.5]) g.clearRect(x + C * fx, 0, 14, C);
    g.fillStyle = 'rgba(0,0,0,0.2)';
    for (const fx of [0, 0.5]) g.fillRect(x + C * fx + 14, 0, 4, C);
  } else {                           // ribbon: thick white bands, dark glass between
    glass(g, x, C * 0.18, C, C * 0.5, s.glass);
    g.fillStyle = 'rgba(0,0,0,0.25)';
    g.fillRect(x, C * 0.68, C, 4);
  }
}

function modernGround(g, x, s, door) {
  const C = CELL;
  if (s.kind === 'strip' || s.kind === 'grid') {
    g.fillStyle = '#8e8b84';
    g.fillRect(x, 0, C, C);
  }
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
      const v = Math.floor(random() * 30) - 15;
      g.fillStyle = v > 0 ? `rgba(255,255,250,${v / 140})` : `rgba(60,50,40,${-v / 260})`;
      g.fillRect(x + c * 36 + off, y + r * course, 36, course);
    }
    g.fillStyle = 'rgba(90,80,70,0.16)';   // mortar
    g.fillRect(x, y + r * course, w, 2);
    for (let c = -1; c * 36 < w; c++) g.fillRect(x + c * 36 + off, y + r * course, 2, course);
  }
  g.fillStyle = 'rgba(60,40,20,0.04)';      // weathering streaks
  for (let i = 0; i < 6; i++) g.fillRect(x + random() * w, y, 3 + random() * 5, h);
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

// rows top to bottom in the canvas: alternative upper bay, upper bay, ground-floor shop, ground-floor door, plain wall
// (the canvas is flipped on upload, so in the shader the upper bay is row 3 and the door row 1;
// only Piran's old houses and real ones have an alternative bay that differs)
// Returns the atlas with black trim and the one with white trim
export function facadeTextures(renderer) {
  return ['#000000', '#ffffff'].map(trim => {
    const tex = new THREE.CanvasTexture(drawAtlas(trim));
    tex.colorSpace = THREE.NoColorSpace;   // colours are put together as the canvas would, then made linear in the shader
    tex.premultiplyAlpha = true;
    tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    return tex;
  });
}

function drawAtlas(trim) {
  const c = document.createElement('canvas');
  const all = [...OLD, ...MODERN, CASTLE, ...realStyles];
  c.width = CELL * COLS;
  c.height = CELL * ROWS * Math.ceil(all.length / COLS);
  const g = c.getContext('2d');
  all.forEach((look, k) => {
    const x = (k % COLS) * CELL, y = Math.floor(k / COLS) * CELL * ROWS, castle = look === CASTLE, s = { ...look, trim };
    const upper = alt => (castle ? castleUpper(g, x) : s.kind ? modernUpper(g, x, s) : COAST || s.real ? coastUpper(g, x, s, alt) : oldUpper(g, x, s));
    const ground = door => (castle ? castleGround : s.kind ? modernGround : s.real ? realGround : COAST ? coastGround : oldGround)(g, x, castle ? door : s, door);
    const plain = () => castle && stone(g, x, 0, CELL, CELL);   // so nothing odd bleeds in at small mipmaps
    seed = k + 1;
    [() => upper(true), () => upper(false), () => ground(false), () => ground(true), plain].forEach((draw, row) => {
      g.save();
      g.beginPath();   // nothing spills into the bays around it
      g.rect(x, y + row * CELL, CELL, CELL);
      g.clip();
      g.translate(0, y + row * CELL);
      draw();
      g.restore();
    });
  });
  return c;
}

// Wall material. Per vertex: uv = (bays along the wall, metres up), wall = (style, building height,
// plain: 1 on walls too short for a window, below 0 a real house's storeys above the ground floor), shade = sun, ground darkening
// and a per-building tint; paint, paintBase, paintTrim = facadeColours.
export function facadeMaterial([black, white]) {
  const bands = Math.ceil((STYLES + realStyles.length) / COLS);
  return new THREE.ShaderMaterial({
    uniforms: { atlas: { value: black }, atlasWhite: { value: white }, snowLevel: SNOW_LEVEL },
    side: THREE.DoubleSide,
    vertexShader: `
      attribute vec3 wall;
      attribute vec3 shade;
      attribute float damage;
      attribute vec3 paint;
      attribute vec3 paintBase;
      attribute vec3 paintTrim;
      varying vec2 vUv;
      varying vec3 vWall;
      varying vec3 vShade;
      varying float vDamage;
      varying vec3 vPaint;
      varying vec3 vBase;
      varying vec3 vTrim;
      void main() {
        vUv = uv;
        vPaint = paint;
        vBase = paintBase;
        vTrim = paintTrim;
        vDamage = damage;
        vWall = wall;
        vShade = shade;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `
      uniform sampler2D atlas;        // trim black
      uniform sampler2D atlasWhite;   // trim white
      uniform float snowLevel;
      varying vec2 vUv;
      varying vec3 vWall;
      varying vec3 vShade;
      varying float vDamage;
      varying vec3 vPaint;
      varying vec3 vBase;
      varying vec3 vTrim;
      const float ROWS = ${ROWS.toFixed(1)};   // atlas rows: plain, door, shop, upper, alternative upper (bottom to top)
      const float COLS = ${COLS.toFixed(1)}, BANDS = ${bands.toFixed(1)};
      void main() {
        float h = vWall.y, z = vUv.y;
        float style = floor(vWall.x + 0.5);   // interpolated: not quite whole, which would speckle what is picked by it
        bool castle = abs(vWall.x - ${CASTLE_STYLE.toFixed(1)}) < 0.5;
        float ground = h < 6.5 ? 0.0 : min(4.3, h * 0.3);
        float top = h < 6.5 ? 0.0 : castle ? 1.4 : 0.7;        // plain band under the roof
        // battlements: cut every other third of a bay out of the castle's top 0.9 m
        if (castle && z > h - 0.9 && fract(vUv.x * 3.0) > 0.5) discard;
        float upper = max(h - ground - top, 0.1);
        float floors = vWall.z < -0.5 ? floor(0.5 - vWall.z) : max(1.0, floor(upper / ${FLOOR.toFixed(1)} + 0.5));
        float fh = upper / floors;
        float bay = floor(vUv.x);
        // which atlas row and where in the bay
        float row; float ly;
        if (z < ground) {
          // a door now and then, picked from the bay number so it stays put
          row = fract(sin(bay * 12.9898 + style * 78.233) * 43758.5453) < (castle ? 0.07 : 0.22) ? 1.0 : 2.0;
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
        // now and then the alternative bay, picked from the bay, the storey and the wall's height so it stays put
        else if (row == 3.0 && (style > ${STYLES.toFixed(1)} - 0.5 || (${COAST} && style < ${OLD.length.toFixed(1)} - 0.5))
                 && fract(sin(bay * 41.17 + storey * 17.31 + style * 7.7 + floors * 3.3) * 24634.6345) < 0.3) row = 4.0;
        lx = clamp(lx, 0.02, 0.98);
        ly = clamp(ly, 0.02, 0.98);
        float band = floor(style / COLS);   // the first is at the top
        vec2 a = vec2((style - band * COLS + lx) / COLS, (BANDS - 1.0 - band + (row + ly) / ROWS) / BANDS);
        // gradients of the unwrapped coordinates, so mipmaps don't seam at every bay and floor edge
        vec2 g = vec2(vUv.x / COLS, z / fh / ROWS / BANDS);
        vec2 gx = dFdx(g), gy = dFdy(g);
        vec4 dark = textureGrad(atlas, a, gx, gy), pale = textureGrad(atlasWhite, a, gx, gy);
        // the trim's share of the pixel is how far the two are apart; the wall is behind it all
        vec3 col = mix(dark.rgb, pale.rgb, vTrim) + (row > 0.5 && row < 2.5 ? vBase : vPaint) * (1.0 - dark.a);
        col = mix(col / 12.92, pow((col + 0.055) / 1.055, vec3(2.4)), step(0.04045, col));   // sRGB to linear
        // shell damage (destruction.js): darker, and cracked in patches that spread as it wears down
        col *= 1.0 - 0.45 * vDamage;
        if (fract(sin(dot(floor(vec2(vUv.x * 6.0, z * 2.0)), vec2(12.9898, 78.233))) * 43758.5453) < vDamage * 0.5) col *= 0.5;
        col *= vShade;
        // snow on the edge of the roof, hanging down a little unevenly
        float hang = snowLevel * (0.28 + 0.12 * sin(vUv.x * 9.0) + 0.08 * sin(vUv.x * 23.0));
        if (z > h - hang) col = vec3(0.76, 0.81, 0.88);
        gl_FragColor = vec4(col, 1.0);
        #include <colorspace_fragment>
      }`,
  });
}
