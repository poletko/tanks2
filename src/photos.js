// The aerial photos the ground and the roofs are made of, where they are too fine for a graphics card to hold all at once (Ljubljana,
// 0.125 m a pixel, and the 3 km maps). `Photos` keeps the squares round the camera, each always in the same one of SLOTS x SLOTS
// places, so driving on overwrites those left behind. Until a photo is there, and where there is none, the plan shows.
import * as THREE from '../vendor/three.module.js';

const SLOTS = 6, PHOTO_PX = 1024;
const LEVELS = 3;                        // each photo also at a half and a quarter of its size, for a camera high up
const MIDDLE = 512;                      // metres: files are counted from the middle of the map, on both axes
const LOADS = 4;                         // photos fetched at a time
const RETRY = 60;                        // seconds until a missing photo is asked for again

export class Photos {
  // from: the photos' folder, metres a square and how files end (maps.js, `photo`); plan: a picture of the whole map, which
  // begins at `origin` and is `size` metres wide
  constructor(from, plan, origin, size) {
    Object.assign(this, { ...from, origin, size });
    this.first = origin / this.square;
    this.last = this.first + size / this.square - 1;
    this.middle = MIDDLE / this.square;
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
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY, LEVELS, gl.SRGB8_ALPHA8, PHOTO_PX, PHOTO_PX, SLOTS * SLOTS);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
                          [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D_ARRAY, k, v);
    this.smaller = Array.from({ length: LEVELS - 1 }, (_, k) => {
      const c = document.createElement('canvas');
      c.width = c.height = PHOTO_PX >> (k + 1);
      return c.getContext('2d', { alpha: false });
    });
    Object.assign(renderer.properties.get(this.stack), { __webglTexture: id, __webglInit: true });
    this.uniforms = { photos: { value: this.stack }, plan: { value: this.plan }, photoOf: { value: this.of } };
  }

  // GLSL: the ground's colour at a spot in metres
  glsl() {
    const half = (0.5 / PHOTO_PX).toFixed(6), SQ = this.square;
    return `
  uniform highp sampler2DArray photos;
  uniform sampler2D plan;
  uniform vec3 photoOf[${SLOTS * SLOTS}];
  vec3 groundAt(vec2 at) {
    vec2 sq = floor(at / ${SQ}.0), part = at / ${SQ}.0 - sq, m = mod(sq, ${SLOTS}.0);
    int slot = int(m.y + 0.5) * ${SLOTS} + int(m.x + 0.5);
    vec3 who = photoOf[slot], col = texture2D(plan, (at - ${this.origin.toFixed(1)}) / ${this.size.toFixed(1)}).rgb;
    vec2 uv = clamp(vec2(part.x, 1.0 - part.y), ${half}, 1.0 - ${half});
    vec2 px = fwidth(at) * ${(PHOTO_PX / SQ).toFixed(2)};   // of the photo to one of the screen; by the spot, which has no seams
    vec3 photo = textureLod(photos, vec3(uv, float(slot)), log2(max(max(px.x, px.y), 1.0))).rgb;
    return who.xy == sq ? mix(col, photo, who.z) : col;
  }`;
  }

  // every frame: what the camera at (x, y) showing hw x hh metres to each side needs now and soon
  update(x, y, hw, hh, dt) {
    const SQ = this.square, most = SLOTS * SQ / 2 - SQ / 2 - 1, near = [];   // no more squares than places, so two can't want the same one
    const rx = Math.min(hw + 230, most), ry = Math.min(hh + 230, most), { first, last } = this;
    for (let j = Math.max(first, Math.floor((y - ry) / SQ)); j <= Math.min(last, Math.floor((y + ry) / SQ)); j++) {
      for (let i = Math.max(first, Math.floor((x - rx) / SQ)); i <= Math.min(last, Math.floor((x + rx) / SQ)); i++) {
        near.push([i, j, Math.hypot((i + 0.5) * SQ - x, (j + 0.5) * SQ - y)]);
      }
    }
    near.sort((a, b) => a[2] - b[2]);
    for (const [i, j] of near) {
      const key = `${i - this.middle}_${j - this.middle}`, k = ((j + SLOTS * 9) % SLOTS) * SLOTS + (i + SLOTS * 9) % SLOTS, s = this.slots[k];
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
      const r = await fetch(`${this.base}${key}.${this.type}`);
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
      let img = bmp;
      for (let level = 0, n = PHOTO_PX; level < LEVELS; level++, n >>= 1) {
        if (level) {
          this.smaller[level - 1].drawImage(img, 0, 0, n, n);
          img = this.smaller[level - 1].canvas;
        }
        gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, level, 0, 0, k, n, n, 1, gl.RGBA, gl.UNSIGNED_BYTE, img);
      }
      s.key = key;
      s.busy = null;
      this.of[k].set(i, j, 0);
    }
    bmp.close();
  }
}
