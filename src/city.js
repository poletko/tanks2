// The 3 km maps (maps.js, those with `city`): Želiv, data/zeliv/, and Ljubljana (`ljubljana3`), data/city/, the latter round the same middle and in the same coordinates as the 1 km one, so it runs
// from -1024 to 2048 and the castle, the workshop, corrections and tracks stay where they are. Data from Peter's branch:
// walls and water in squares of 256 m, the houses the small map doesn't have, and a drawn plan. Walls and houses are all
// loaded at the start, as on the other maps. The aerial photos (tools/fetch_photos.py, not in git) are too much for a graphics
// card at once: `Photos` keeps those round the camera, each square always in the same one of SLOTS x SLOTS places, so driving on
// overwrites those left behind. Where there is no photo the plan shows.
import * as THREE from '../vendor/three.module.js';
import { fetchRetry, loadImage } from './load.js';
import { Field, GRID_RES } from './map.js';

const SQ = 256, FIRST = -4, SIDE = 12;   // metres, a square; the first one's number (it begins at SQ * FIRST); squares along the map
const CELLS = SQ / GRID_RES;
const SLOTS = 6, PHOTO_PX = 1024;
const LOADS = 4;                         // photos fetched at a time
const RETRY = 60;                        // seconds until a missing photo is asked for again
const nameOf = (i, j) => `${i - 2}_${j - 2}`;   // files are counted from the middle of the map

// as map.js loadMap; small: what that gives for the 1 km map in the middle, where there is one (else just its credits)
export async function loadCity(base, small) {
  const n = SIDE * CELLS, origin = FIRST * SQ;
  const walls = new Int8Array(n * n), water = new Int8Array(n * n), reach = new Uint8Array(n * n);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = CELLS;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const todo = Array.from({ length: SIDE * SIDE }, (_, k) => [k % SIDE, Math.floor(k / SIDE)]);
  const line = async () => {
    for (let sq = todo.pop(); sq; sq = todo.pop()) {
      const [c0, r0] = sq, img = await loadImage(`${base}field/${nameOf(c0 + FIRST, r0 + FIRST)}.png`);
      ctx.drawImage(img, 0, 0);
      const px = ctx.getImageData(0, 0, CELLS, CELLS).data;
      for (let r = 0; r < CELLS; r++) {   // the picture's row 0 is north
        let s = (CELLS - 1 - r) * CELLS * 4;
        for (let d = (r0 * CELLS + r) * n + c0 * CELLS, e = d + CELLS; d < e; d++, s += 4) {
          walls[d] = px[s] - 128;
          reach[d] = px[s + 1] ? 1 : 0;
          water[d] = px[s + 2] - 128;
        }
      }
    }
  };
  const [plan, more, real] = await Promise.all([loadImage(base + 'plan.png'), fetchRetry(base + 'houses.json').then(r => r.json()),
    fetchRetry(base + 'facades.json').then(r => (r.ok ? r.json() : {}), () => ({})), ...Array.from({ length: 6 }, line)]);
  for (const b of more) if (real.houses?.[b.id]) b.real = real.houses[b.id];   // how a house really looks, as in map.js
  const field = (data, base = null) => Object.assign(new Field(data, n, origin, 10), { base });   // base: map.js applyAreas
  return {
    ...small,
    x0: origin, y0: origin, size: SIDE * SQ,
    buildings: [...(small.buildings || []), ...more],   // the small map's keep their numbers, and with them their looks
    tank: field(walls.slice(), walls), shot: field(walls.slice(), walls), water: field(water), reach,
    photos: new Photos(base + 'photo/', plan, origin, SIDE * SQ),
  };
}

export class Photos {
  constructor(base, plan, origin, size) {
    Object.assign(this, { base, origin, size });
    this.plan = new THREE.Texture(plan);
    this.plan.colorSpace = THREE.SRGBColorSpace;
    this.plan.needsUpdate = true;
    this.slots = Array.from({ length: SLOTS * SLOTS }, () => ({ key: null, busy: null }));
    this.of = this.slots.map(() => new THREE.Vector3(-99, -99, 0));   // whose photo is in a place, and how far faded in
    this.missing = new Map();   // square -> when to ask again
    this.pending = 0;
    this.queue = [];
  }

  // the stack of photos on the graphics card, filled by hand: three.js would keep a copy of all of them in memory
  init(renderer) {
    this.renderer = renderer;
    const gl = renderer.getContext(), id = gl.createTexture();
    this.stack = new THREE.DataArrayTexture();
    renderer.state.bindTexture(gl.TEXTURE_2D_ARRAY, id);
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, gl.SRGB8_ALPHA8, PHOTO_PX, PHOTO_PX, SLOTS * SLOTS);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
                          [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D_ARRAY, k, v);
    Object.assign(renderer.properties.get(this.stack), { __webglTexture: id, __webglInit: true });
    this.uniforms = { photos: { value: this.stack }, plan: { value: this.plan }, photoOf: { value: this.of } };
  }

  // GLSL: the ground's colour at a spot in metres
  glsl() {
    const half = (0.5 / PHOTO_PX).toFixed(6);
    return `
  uniform highp sampler2DArray photos;
  uniform sampler2D plan;
  uniform vec3 photoOf[${SLOTS * SLOTS}];
  vec3 groundAt(vec2 at) {
    vec2 sq = floor(at / ${SQ}.0), part = at / ${SQ}.0 - sq, m = mod(sq, ${SLOTS}.0);
    int slot = int(m.y + 0.5) * ${SLOTS} + int(m.x + 0.5);
    vec3 who = photoOf[slot], col = texture2D(plan, (at - ${this.origin.toFixed(1)}) / ${this.size.toFixed(1)}).rgb;
    vec2 uv = clamp(vec2(part.x, 1.0 - part.y), ${half}, 1.0 - ${half});
    vec3 photo = textureLod(photos, vec3(uv, float(slot)), 0.0).rgb;
    return who.xy == sq ? mix(col, photo, who.z) : col;
  }`;
  }

  // every frame: what the camera at (x, y) showing hw x hh metres to each side needs now and soon
  update(x, y, hw, hh, dt) {
    const most = SLOTS * SQ / 2 - SQ / 2 - 1, near = [];   // no more squares than places, so two can't want the same one
    const rx = Math.min(hw + 230, most), ry = Math.min(hh + 230, most), end = FIRST + SIDE - 1;
    for (let j = Math.max(FIRST, Math.floor((y - ry) / SQ)); j <= Math.min(end, Math.floor((y + ry) / SQ)); j++) {
      for (let i = Math.max(FIRST, Math.floor((x - rx) / SQ)); i <= Math.min(end, Math.floor((x + rx) / SQ)); i++) {
        near.push([i, j, Math.hypot((i + 0.5) * SQ - x, (j + 0.5) * SQ - y)]);
      }
    }
    near.sort((a, b) => a[2] - b[2]);
    for (const [i, j] of near) {
      const key = nameOf(i, j), k = ((j + SLOTS * 9) % SLOTS) * SLOTS + (i + SLOTS * 9) % SLOTS, s = this.slots[k];
      if (s.key === key) this.of[k].z = Math.min(1, this.of[k].z + dt * 4);
      else if (s.busy !== key && this.pending < LOADS && !(this.missing.get(key) > performance.now())) this.load(key, i, j, k);
    }
    const done = this.queue.shift();   // one a frame goes to the graphics card
    if (done) this.show(...done);
  }

  async load(key, i, j, k) {
    const s = this.slots[k];
    s.busy = key;
    this.pending++;
    try {
      const r = await fetch(`${this.base}${key}.jpg`);
      if (!r.ok) throw new Error(r.status);
      this.queue.push([key, i, j, k, await createImageBitmap(await r.blob())]);
    } catch (e) {   // not there: the plan stays
      this.missing.set(key, performance.now() + RETRY * 1000);
      if (s.busy === key) s.busy = null;
    }
    this.pending--;
  }

  show(key, i, j, k, bmp) {
    const s = this.slots[k], gl = this.renderer.getContext();
    if (s.busy === key) {   // else the camera has moved on
      this.renderer.state.bindTexture(gl.TEXTURE_2D_ARRAY, this.renderer.properties.get(this.stack).__webglTexture);
      for (const [p, v] of [[gl.UNPACK_FLIP_Y_WEBGL, false], [gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false], [gl.UNPACK_ALIGNMENT, 4],
                            [gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE]]) gl.pixelStorei(p, v);
      gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, k, PHOTO_PX, PHOTO_PX, 1, gl.RGBA, gl.UNSIGNED_BYTE, bmp);
      s.key = key;
      s.busy = null;
      this.of[k].set(i, j, 0);
    }
    bmp.close();
  }
}
