// V4: the bigger maps, 3 x 3 and 8 x 8 km around the same middle as the first one. Coordinates are the first map's, so
// its castle, corrections and tracks stay where they are: the ground runs from below 0 to above 1024.
// The city comes in squares of 256 m (tools/build_city.py). Walls, water and houses of a square are loaded once the
// camera is near and kept; photos sit in a fixed set of SLOTS x SLOTS places on the graphics card, each square always in
// the same place, so driving on overwrites those left behind. Where a photo is missing the drawn plan shows instead.
import * as THREE from '../vendor/three.module.js';
import { fetchRetry, loadImage } from './load.js';
import { GRID_RES, Field, windowDistance, markAreas } from './map.js';
import { buildings, Z } from './world.js';
import { REGION } from './region.js';

export const SQ = 256;             // metres, a square
const CELLS = SQ / GRID_RES;       // collision cells along it
const FX = -24, FY = -14, COLS = 76, ROWS = 52;     // squares the data has: the first column and row, columns, rows
const SLOTS = 6;
const KEEP = { 1: 150, 3: 150, 8: 110, 20: 110 };    // squares of walls and water kept, about 1 MB each: all of the 3 km map
const PHOTO_PX = 1024;
// what the drawn plans cover, in metres: up to the 8 km map, and the big one (20) from Cervena Recice to Humpolec
const PLAN = { ...REGION.area, file: 'plan.png' }, PLAN_20 = { x: -6144, y: -2560, w: 19456, h: 12288, file: 'plan_20.png' };
const LOADS = 4;                   // files fetched at a time: a browser has 6 lines to a server, and the music needs one

const canvas = document.createElement('canvas');
canvas.width = canvas.height = CELLS;
const ctx = canvas.getContext('2d', { willReadFrequently: true });

export async function loadCity(base, km) {
  // the small one is only Zeliv's (Ljubljana's is map.js's): 1.6 km round the monastery. The 8 km one is all the plan covers
  const area = km === 20 ? PLAN_20 : PLAN, whole = km >= 8, S = whole ? area.w : km === 1 ? 1600 : km * 1024, sy = whole ? area.h : S;
  const lox = whole ? area.x : 512 - S / 2, loy = whole ? area.y : 512 - S / 2;
  const [info, plan] = await Promise.all([fetchRetry(base + 'city/city.json').then(r => r.json()), loadImage(base + 'city/' + area.file)]);
  const city = new City(base + 'city/', lox, loy, S, sy, plan, area);
  const map = { km, lox, loy, hix: lox + S, hiy: loy + sy, size: S, sizeY: sy, area, attribution: info.attribution, buildings: city.houses, city, plan,
                tank: new Tiled(city, 'tank', -1), shot: new Tiled(city, 'shot', -1), water: new Tiled(city, 'water', 12) };
  city.map = map;
  await city.need(...REGION.first);   // where a game starts, and the castle
  return map;
}

// one of a square's fields as a Field over the whole city
class Tiled extends Field {
  // none: what an unloaded square holds (no way through, and dry)
  constructor(city, name, none) {
    super(null, 0);
    this.city = city;
    this.name = name;
    this.none = none;
  }

  cell(c, r) {
    const t = this.city.grid[((r >> 9) - FY) * COLS + (c >> 9) - FX];
    return t && t.ready ? (t[this.name][(r & 511) * CELLS + (c & 511)] - 128) / 10 : this.none;
  }

  at(x, y) {
    const { lox, loy, hix, hiy } = this.city;
    const out = Math.max(lox - x, loy - y, x - hix, y - hiy);
    if (out > -GRID_RES) return -Math.max(out, 0.01);
    const gx = x / GRID_RES - 0.5, gy = y / GRID_RES - 0.5, c = Math.floor(gx), r = Math.floor(gy), fx = gx - c, fy = gy - r;
    const lc = c & 511, lr = r & 511;
    if (lc < 511 && lr < 511) {   // all four cells in one square
      const t = this.city.grid[((r >> 9) - FY) * COLS + (c >> 9) - FX];
      if (!t || !t.ready) return this.none;
      const s = t[this.name], i = lr * CELLS + lc;
      const a = s[i] + (s[i + 1] - s[i]) * fx, b = s[i + CELLS] + (s[i + CELLS + 1] - s[i + CELLS]) * fx;
      return (a + (b - a) * fy - 128) / 10;
    }
    const s0 = this.cell(c, r), s1 = this.cell(c, r + 1);
    const a = s0 + (this.cell(c + 1, r) - s0) * fx, b = s1 + (this.cell(c + 1, r + 1) - s1) * fx;
    return a + (b - a) * fy;
  }

  // map.js applyAreas, over squares: recompute the field round bounds from the original walls plus every area
  apply(areas, bounds) {
    const M = 26, cell = v => Math.floor(v / GRID_RES), city = this.city;
    const o = [cell(bounds[0]) - M, cell(bounds[1]) - M, cell(bounds[2]) + M, cell(bounds[3]) + M];
    const w = [o[0] - M, o[1] - M, o[2] + M, o[3] + M], W = w[2] - w[0] + 1, H = w[3] - w[1] + 1;
    const mask = new Uint8Array(W * H);
    for (let r = 0; r < H; r++) {
      for (let c = 0; c < W; c++) {
        const cc = w[0] + c, rr = w[1] + r, t = city.grid[((rr >> 9) - FY) * COLS + (cc >> 9) - FX];
        mask[r * W + c] = !t || !t.ready || t.walls[(rr & 511) * CELLS + (cc & 511)] < 128 ? 1 : 0;
      }
    }
    markAreas(mask, w, W, areas);
    const toWall = windowDistance(mask, W, H, 1, M), toFree = windowDistance(mask, W, H, 0, M);
    const touched = new Set();
    for (let r = o[1]; r <= o[3]; r++) {
      for (let c = o[0]; c <= o[2]; c++) {
        const t = city.grid[((r >> 9) - FY) * COLS + (c >> 9) - FX];
        if (!t || !t.ready) continue;
        if (!touched.has(t)) {
          touched.add(t);
          if (t[this.name] === t.walls) t[this.name] = t.walls.slice();   // the original stays as it was
        }
        const i = (r - w[1]) * W + c - w[0];
        const d = mask[i] ? -(Math.sqrt(toFree[i]) - 0.5) * GRID_RES : (Math.sqrt(toWall[i]) - 0.5) * GRID_RES;
        t[this.name][(r & 511) * CELLS + (c & 511)] = Math.max(0, Math.min(255, Math.round(d * 10) + 128));
      }
    }
    return touched;
  }
}

class City {
  constructor(base, lox, loy, size, sizeY, plan, area) {
    Object.assign(this, { base, lox, loy, hix: lox + size, hiy: loy + sizeY, plan, area });
    this.grid = new Array(COLS * ROWS).fill(null);
    this.houses = [];         // every house seen so far; a house's index never changes
    this.onHouse = () => {};  // destruction.js: a new one
    this.onBuilt = () => {};  // a square's houses were (re)built: put back damage and ruins
    this.pending = 0;
    this.queue = [];
    this.kept = new Map();    // photos of the 3 km map, fetched ahead: url -> Blob
  }

  inside(i, j) { return (i + 1) * SQ > this.lox && (j + 1) * SQ > this.loy && i * SQ < this.hix && j * SQ < this.hiy; }

  tile(i, j) {
    if (!this.inside(i, j)) return null;
    const k = (j - FY) * COLS + i - FX;
    return this.grid[k] || (this.grid[k] = { i, j, name: `${i - 2}_${j - 2}`, ready: false, loading: null, list: null, mesh: null, used: 0 });
  }

  // squares touching the rectangle, nearest to its middle first
  around(x0, y0, x1, y1) {
    const out = [], cx = (x0 + x1) / 2 - SQ / 2, cy = (y0 + y1) / 2 - SQ / 2;
    for (let j = Math.floor(y0 / SQ); j <= Math.floor(y1 / SQ); j++) {
      for (let i = Math.floor(x0 / SQ); i <= Math.floor(x1 / SQ); i++) {
        const t = this.tile(i, j);
        if (t) out.push([Math.hypot(i * SQ - cx, j * SQ - cy), t]);
      }
    }
    return out.sort((a, b) => a[0] - b[0]).map(e => e[1]);
  }

  // walls, water and houses of one square
  load(t) {
    if (t.loading) return t.loading;
    return (t.loading = (async () => {
      const [img, list] = await Promise.all([loadImage(`${this.base}field/${t.name}.png`),
        t.list || fetchRetry(`${this.base}houses/${t.name}.json`).then(r => r.json())]);
      ctx.drawImage(img, 0, 0);
      const px = ctx.getImageData(0, 0, CELLS, CELLS).data;
      const walls = new Uint8Array(CELLS * CELLS), water = new Uint8Array(CELLS * CELLS), reach = new Uint8Array(CELLS * CELLS);
      for (let r = 0; r < CELLS; r++) {   // the picture's row 0 is north
        let s = (CELLS - 1 - r) * CELLS * 4;
        for (let d = r * CELLS, e = d + CELLS; d < e; d++, s += 4) {
          walls[d] = px[s];
          reach[d] = px[s + 1];
          water[d] = px[s + 2];
        }
      }
      Object.assign(t, { walls, tank: walls, shot: walls, water, reach, shown: false });
      if (!t.list) {
        t.list = list.map(b => {
          b.n = +b.id.slice(1) | 0;   // what its looks are drawn from: the same whichever square comes first
          b.square = t;
          return this.houses.push(b) - 1;
        });
        for (const i of t.list) this.onHouse(i);
      }
      t.ready = true;
    })().catch(e => { t.loading = null; throw e; }));
  }

  // resolves when the walls round all these points are there
  need(points, room = 60) {
    const set = new Set();
    for (const [x, y] of points) for (const t of this.around(x - room, y - room, x + room, y + room)) set.add(t);
    const now = this.used = (this.used || 0) + 1;
    for (const t of set) t.used = now;
    return Promise.all([...set].filter(t => !t.ready).map(t => this.load(t)));
  }

  has(points, room = 60) {
    return points.every(([x, y]) => this.around(x - room, y - room, x + room, y + room).every(t => t.ready));
  }

  reachable(x, y) {
    if (x < this.lox + 3 || y < this.loy + 3 || x > this.hix - 3 || y > this.hiy - 3) return false;
    const c = Math.floor(x / GRID_RES), r = Math.floor(y / GRID_RES);
    const t = this.grid[((r >> 9) - FY) * COLS + (c >> 9) - FX];
    return !!(t && t.ready && t.reach[(r & 511) * CELLS + (c & 511)]);
  }

  // ---------------------------------------------------------------- drawing

  addTo(scene, renderer, heights, wallMaterial) {
    this.scene = scene;
    this.renderer = renderer;
    this.heights = heights;
    this.wallMaterial = wallMaterial;
    const gl = renderer.getContext();
    this.photos = layers(renderer, gl.RGBA8, PHOTO_PX);
    this.fields = layers(renderer, gl.R8, CELLS);
    this.slots = Array.from({ length: SLOTS * SLOTS }, () => ({ photo: null, field: null, busy: null }));
    this.photoOf = Array.from({ length: SLOTS * SLOTS }, () => new THREE.Vector3(-99, -99, 0));   // whose photo is in a place, and how far faded in
    this.fieldOf = Array.from({ length: SLOTS * SLOTS }, () => new THREE.Vector2(-99, -99));
    const plan = new THREE.Texture(this.plan);
    plan.needsUpdate = true;
    plan.generateMipmaps = false;
    plan.minFilter = THREE.LinearFilter;
    plan.colorSpace = THREE.NoColorSpace;   // colours go straight through, as the photos do
    this.photoMaterial = new THREE.ShaderMaterial({
      uniforms: { photos: { value: this.photos }, plan: { value: plan }, of: { value: this.photoOf } },
      vertexColors: true, side: THREE.DoubleSide,
      vertexShader: `
        varying vec2 at; varying float tint;
        void main() { at = position.xy; tint = 1.0;
          #ifdef USE_COLOR
            tint = color.r;
          #endif
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `
        uniform highp sampler2DArray photos; uniform sampler2D plan; uniform vec3 of[${SLOTS * SLOTS}];
        varying vec2 at; varying float tint;
        void main() {
          vec2 sq = floor(at / ${SQ}.0), in01 = at / ${SQ}.0 - sq, m = mod(sq, ${SLOTS}.0);
          int slot = int(m.y) * ${SLOTS} + int(m.x);
          vec3 who = of[slot];
          vec3 c = texture(plan, (at - vec2(${this.area.x.toFixed(1)}, ${this.area.y.toFixed(1)})) / vec2(${this.area.w.toFixed(1)}, ${this.area.h.toFixed(1)})).rgb;
          vec2 uv = clamp(vec2(in01.x, 1.0 - in01.y), ${0.5 / PHOTO_PX}, ${1 - 0.5 / PHOTO_PX});
          if (who.xy == sq) c = mix(c, textureLod(photos, vec3(uv, float(slot)), 0.0).rgb, who.z);
          gl_FragColor = vec4(c * pow(tint, 0.4545), 1.0);
        }`,
    });
    const sx = this.hix - this.lox, sy = this.hiy - this.loy, mx = this.lox + sx / 2, my = this.loy + sy / 2;
    const flat = z => new THREE.PlaneGeometry(sx, sy).translate(mx, my, z);
    const ground = flat(0);
    ground.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(12).fill(1), 3));
    scene.add(new THREE.Mesh(ground, this.photoMaterial));
    const edge = new THREE.Mesh(flat(Z.overlay), new THREE.ShaderMaterial({   // world.js drivableOverlay
      uniforms: { fields: { value: this.fields }, of: { value: this.fieldOf } }, transparent: true, depthWrite: false,
      vertexShader: 'varying vec2 at; void main() { at = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `
        uniform highp sampler2DArray fields; uniform vec2 of[${SLOTS * SLOTS}];
        varying vec2 at;
        void main() {
          vec2 sq = floor(at / ${SQ}.0), in01 = at / ${SQ}.0 - sq, m = mod(sq, ${SLOTS}.0);
          int slot = int(m.y) * ${SLOTS} + int(m.x);
          float d = (textureLod(fields, vec3(in01, float(slot)), 0.0).r * 255.0 - 128.0) / 10.0;
          float px = clamp(fwidth(d), 0.02, 1.0);
          if (of[slot] != sq) discard;
          float line = 1.0 - smoothstep(px * 0.6, px * 1.6, abs(d - 0.6));
          float shade = 0.22 * (1.0 - smoothstep(-0.2, 0.6, d));
          gl_FragColor = vec4(mix(vec3(0.0), vec3(1.0, 0.97, 0.88), line), max(shade, line * 0.55));
        }`,
    }));
    edge.renderOrder = 1;
    scene.add(edge);
    renderer.domElement.addEventListener('webglcontextrestored', () => location.reload());
  }

  slot(t) { return (((t.j % SLOTS) + SLOTS) % SLOTS) * SLOTS + ((t.i % SLOTS) + SLOTS) % SLOTS; }

  // every frame: what the camera at (x, y) showing hw x hh metres to each side needs now and soon
  update(x, y, hw, hh, dt) {
    const reach = this.around(x - hw - 270, y - hh - 270, x + hw + 270, y + hh + 270);
    const now = this.used = (this.used || 0) + 1;
    let jobs = 0;
    for (const t of reach) {
      t.used = now;
      if (!t.ready && !t.loading && this.pending < LOADS) {
        this.pending++;
        this.load(t).catch(e => console.warn('kvadrat', t.name, e.message)).finally(() => { this.pending--; });
      }
    }
    // photos: at most SLOTS squares each way, so two can't want the same place
    const px = Math.min(hw + 230, SLOTS * SQ / 2 - SQ / 2 - 1), py = Math.min(hh + 230, SLOTS * SQ / 2 - SQ / 2 - 1);
    for (const t of this.around(x - px, y - py, x + px, y + py)) {
      const k = this.slot(t), s = this.slots[k];
      if (t.ready && s.field !== t) {
        s.field = t;
        this.showField(t);
      }
      if (s.photo !== t && s.busy !== t && this.pending < LOADS && !(t.missing > performance.now())) this.loadPhoto(t, s);
      if (s.photo === t && this.photoOf[k].z < 1) this.photoOf[k].z = Math.min(1, this.photoOf[k].z + dt * 4);
    }
    for (const t of reach) {   // houses: one square a frame
      if (!t.ready || t.mesh || jobs) continue;
      this.build(t);
      jobs++;
    }
    // one photo a frame goes to the graphics card
    const done = this.queue.shift();
    if (done) this.showPhoto(...done);
    if (now % 60 === 0) this.tidy(reach);
    if (!this.pending && this.map.km < 8) this.fetchAhead();
  }

  build(t) {
    const list = t.list.map(i => this.houses[i]), m = buildings(list, t.list, this.photoMaterial, this.heights, this.wallMaterial, null);
    t.list.forEach((i, k) => { this.houses[i].at = k; });
    t.mesh = m;
    if (t.list.length) this.scene.add(m.roofs, m.walls);
    this.onBuilt(t.list);
  }

  // the drawn square holding house i and its number there (world.js setBuildingHeight, setBuildingDamage), or null
  drawn(i) {
    const b = this.houses[i];
    return b.square.mesh && [b.square.mesh, b.at];
  }

  tidy(near) {
    const live = new Set(near);
    const all = this.grid.filter(t => t && t.ready);
    for (const t of all) {
      if (!t.mesh || live.has(t)) continue;
      this.scene.remove(t.mesh.roofs, t.mesh.walls);
      t.mesh.roofs.geometry.dispose();
      t.mesh.walls.geometry.dispose();
      t.mesh = null;
    }
    const most = KEEP[this.map.km];
    if (all.length <= most) return;
    all.sort((a, b) => a.used - b.used);
    for (const t of all.slice(0, all.length - most)) {
      if (live.has(t) || t.tank !== t.walls || t.shot !== t.walls) continue;   // changed: a ruin, the castle
      t.ready = false;
      t.loading = null;
      t.walls = t.tank = t.shot = t.water = t.reach = null;
      const s = this.slots[this.slot(t)];
      if (s.field === t) s.field = null;
    }
  }

  // the smaller of the distances to a wall and to the water, for the edge line
  showField(t) {
    const data = new Uint8Array(CELLS * CELLS), a = t.tank, b = t.water;
    for (let i = 0; i < data.length; i++) data[i] = a[i] < b[i] ? a[i] : b[i];
    const k = this.slot(t);
    upload(this.renderer, this.fields, k, CELLS, 'RED', data);
    this.fieldOf[k].set(t.i, t.j);
  }

  // after apply(): the squares it changed that are on the graphics card
  refresh(squares) {
    for (const t of squares) if (this.slots[this.slot(t)].field === t) this.showField(t);
  }

  async picture(t) {
    const url = `${this.base}photo/${t.name}.jpg`, kept = this.kept.get(url);
    if (kept) return kept;
    const r = await fetchRetry(url);
    if (!r.ok) throw new Error(url + ' ' + r.status);
    const blob = await r.blob();
    if (this.map.km < 8) this.kept.set(url, blob);
    return blob;
  }

  loadPhoto(t, s) {
    s.busy = t;
    this.pending++;
    this.picture(t).then(b => createImageBitmap(b)).then(bmp => { this.queue.push([t, s, bmp]); }, () => {
      t.missing = performance.now() + 60000;   // not on the server: the plan stays
      if (s.busy === t) s.busy = null;
    }).finally(() => { this.pending--; });
  }

  showPhoto(t, s, bmp) {
    if (s.busy === t) {   // else the camera has moved on
      const k = this.slot(t);
      upload(this.renderer, this.photos, k, PHOTO_PX, 'RGBA', bmp);
      s.photo = t;
      s.busy = null;
      this.photoOf[k].set(t.i, t.j, 0);
    }
    bmp.close();
  }

  // 3 x 3 km: with nothing else to do, the rest of it, so nothing has to come over the network later
  fetchAhead() {
    if (!this.ahead) this.ahead = this.around(this.lox + 1, this.loy + 1, this.hix - 1, this.hiy - 1);
    const t = this.ahead.shift();
    if (!t) return;
    this.pending++;
    Promise.all([this.picture(t), this.load(t)])
      .catch(() => {}).finally(() => { this.pending--; });
  }
}

// a stack of square pictures on the graphics card, filled by hand: three.js would keep a copy of all of it in memory
function layers(renderer, format, size) {
  const gl = renderer.getContext(), tex = new THREE.DataArrayTexture(), id = gl.createTexture();
  renderer.state.bindTexture(gl.TEXTURE_2D_ARRAY, id);
  gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, format, size, size, SLOTS * SLOTS);
  for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
                        [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D_ARRAY, k, v);
  const p = renderer.properties.get(tex);
  p.__webglTexture = id;
  p.__webglInit = true;
  return tex;
}

function upload(renderer, tex, layer, size, format, data) {
  const gl = renderer.getContext();
  renderer.state.bindTexture(gl.TEXTURE_2D_ARRAY, renderer.properties.get(tex).__webglTexture);
  for (const [k, v] of [[gl.UNPACK_FLIP_Y_WEBGL, false], [gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false], [gl.UNPACK_ALIGNMENT, 1],
                        [gl.UNPACK_ROW_LENGTH, 0], [gl.UNPACK_SKIP_ROWS, 0], [gl.UNPACK_SKIP_PIXELS, 0], [gl.UNPACK_SKIP_IMAGES, 0],
                        [gl.UNPACK_IMAGE_HEIGHT, 0], [gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE]]) gl.pixelStorei(k, v);
  gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, layer, size, size, 1, gl[format], gl.UNSIGNED_BYTE, data);
}
