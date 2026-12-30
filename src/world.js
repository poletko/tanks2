// The static world: orthophoto ground, a subtle drivable-area overlay, and buildings extruded to 3D
// with the orthophoto on their roofs.
import * as THREE from '../vendor/three.module.js';
import { facadeTextures, facadeMaterial, facadeColours, BAY, MODERN_FROM, MODERN_STYLES, CASTLE_STYLE, OLD_KINDS, useReal } from './facades.js';
import { loadImage } from './load.js';
import { MAP } from './maps.js';
import { snowy } from './snow.js';

export const SUN = new THREE.Vector2(0.45, -0.89);   // toward the sun: south-south-east, as in the orthophoto
const RUN_TURN = 0.45;   // radians: edges meeting at less than this form one wall, windows spaced along all of it
const MODERN_H = 15;     // metres: at least this tall and without a tiled roof (rt, tools/roof_colors.py) is modern
const TOWER_H = 30;      // and from this tall, one of the high-rise styles
const PARAPET = 1.2;     // metres the castle's walls rise above its roof, cut into battlements by the shader
const NEAR_HOUSES = 45;  // metres: Piran's houses this close to each other get different facades if they can
const NEIGHBOURS = 90;   // metres: modern buildings this close to each other get different styles if they can

// overlay layer heights (metres above ground); everything is depth-tested against the buildings
export const Z = { overlay: 0.02, marks: 0.03, treads: 0.04, scorch: 0.05, wreck: 0.2, shadow: 0.15, body: 0.3, turret: 0.45,
                   bullet: 1.0, fx: 2.0 };

function hash(i) {
  let x = Math.imul(i ^ 0x9e3779b9, 0x85ebca6b);
  x ^= x >>> 13;
  x = Math.imul(x, 0xc2b2ae35);
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}

function ringArea(ring) {
  let a = 0;
  for (let i = 0; i < ring.length - 1; i++) a += ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1];
  return a / 2;
}

// Wall height and where it came from: the editor's correction, LiDAR (hl, planned), OSM (h), or a guess.
export function heightSource(b, i, heights = {}) {
  if (heights[b.id] != null) return [heights[b.id], 'popravek'];
  if (b.hl != null) return [Math.max(2.5, b.hl), 'LiDAR'];
  // OSM's levels are sometimes too few for the storeys a real house (facades.js) shows on its photo
  if (b.h != null && b.h > 0) return [Math.max(2.5, b.h, b.real?.floors ? 3.4 + b.real.floors * 2.5 : 0), 'OSM'];
  return [guessHeight(b, i), 'ocena'];
}

export function buildingHeight(b, i, heights) {
  return heightSource(b, i, heights)[0];
}

function guessHeight(b, i) {
  const area = Math.abs(ringArea(b.o[0]));
  if (b.k === 'castle' && MAP.castleHeight) return MAP.castleHeight;
  if (b.real?.floors != null) return 4.6 + b.real.floors * 3.1;   // as many storeys as the real one has
  if (area < 40) return 3.5 + hash(i) * 1.5;   // sheds and kiosks
  if (b.d) return 6.6 + hash(i) * 1.6;   // a house on its own (Piran's hillside): two storeys
  return 12 + hash(i) * 2;   // neighbours at random heights showed steps all over the roofs
}

// heights: the editor's {building id: metres}. Returns what the editor needs to change the world later.
export async function buildWorld(scene, map, renderer, heights) {
  const S = map.size;
  let photo;   // what the ground and the roofs are made of; ground: false for roofs
  if (map.photos) {
    map.photos.init(renderer);
    photo = (ground, look) => snowy(new THREE.MeshBasicMaterial(look), ground, map.photos);
  } else {
    const ortho = new THREE.Texture(await loadImage(MAP.data + 'ortho.jpg'));
    ortho.needsUpdate = true;
    ortho.colorSpace = THREE.SRGBColorSpace;
    ortho.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
    photo = (ground, look) => snowy(new THREE.MeshBasicMaterial({ map: ortho, ...look }), ground);
  }

  const ground = new THREE.Mesh(new THREE.PlaneGeometry(S, S), photo(true, {}));
  ground.position.set(map.x0 + S / 2, map.y0 + S / 2, 0);
  scene.add(ground);

  const fieldTex = fieldTexture(map);
  scene.add(drivableOverlay(map, fieldTex));
  const city = buildings(map, photo(false, { side: THREE.DoubleSide, vertexColors: true }), heights, () => facadeMaterial(facadeTextures(renderer)));
  scene.add(city.roofs, city.walls);
  return { fieldTex, city };
}

// where tanks can drive (walls and water) as a one-channel texture, 128 + 10 * metres like collision.png
function fieldTexture(map) {
  const n = map.tank.n, data = new Uint8Array(n * n);
  const tex = new THREE.DataTexture(data, n, n, THREE.RedFormat, THREE.UnsignedByteType);
  tex.generateMipmaps = false;
  tex.minFilter = tex.magFilter = THREE.LinearFilter;
  tex.colorSpace = THREE.NoColorSpace;
  tex.unpackAlignment = 1;
  fill(data, map, [0, 0, n - 1, n - 1]);
  tex.onUpdate = () => { tex.image = { data: null, width: n, height: n }; };   // on the graphics card: no need for it here any more
  tex.needsUpdate = true;
  return tex;
}

// a cell range [c0, r0, c1, r1] of the fields as the texture has it (row 0 is south, as in the field)
function fill(data, map, [c0, r0, c1, r1]) {
  const n = map.tank.n, sdf = map.tank.sdf, wet = map.water.sdf, k = 10 / map.tank.scale;
  let o = 0;
  for (let r = r0; r <= r1; r++) {
    for (let c = c0; c <= c1; c++) {
      const i = r * n + c;
      data[o++] = Math.max(0, Math.min(255, Math.round(Math.min(sdf[i], wet[i]) * k) + 128));
    }
  }
}

// after a change of the fields: only that part goes to the graphics card (the big map is 38 MB)
export function updateFieldTexture(renderer, tex, map, range) {
  const [c0, r0, c1, r1] = range, w = c1 - c0 + 1, h = r1 - r0 + 1, part = new THREE.DataTexture(new Uint8Array(w * h), w, h, THREE.RedFormat, THREE.UnsignedByteType);
  fill(part.image.data, map, range);
  renderer.copyTextureToTexture(new THREE.Vector2(c0, r0), part, tex);
}

// Darkens what tanks can't drive on (water) a little and draws a thin light line along the edge of
// the drivable area, straight from the collision field so it always matches the game.
function drivableOverlay(map, field) {
  const mat = new THREE.ShaderMaterial({
    uniforms: { field: { value: field } },
    transparent: true,
    depthWrite: false,
    vertexShader: `
      varying vec2 vUv;
      void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `
      uniform sampler2D field;
      varying vec2 vUv;
      void main() {
        float d = (texture2D(field, vUv).r * 255.0 - 128.0) / 10.0;   // metres, negative = blocked
        float px = max(fwidth(d), 0.02);                               // metres per screen pixel
        // the edge itself is a 0.5 m staircase (collision grid); 0.6 m out the distance field is smooth
        float line = 1.0 - smoothstep(px * 0.6, px * 1.6, abs(d - 0.6));   // ~1.5 px wide edge
        float shade = 0.22 * (1.0 - smoothstep(-0.2, 0.6, d));
        vec3 col = mix(vec3(0.0), vec3(1.0, 0.97, 0.88), line);
        gl_FragColor = vec4(col, max(shade, line * 0.55));
      }`,
  });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(map.size, map.size), mat);
  m.position.set(map.x0 + map.size / 2, map.y0 + map.size / 2, Z.overlay);
  m.renderOrder = 1;
  return m;
}

// All roofs in one mesh and all walls in another. Each building's vertex ranges are kept (roofStart/roofEnd,
// wallStart/wallEnd) so the editor can change its height in place, and faceBuilding maps a roof
// triangle back to its building for picking.
// a facade style (facades.js) for every building: the castle's own, old-town plaster, or for tall buildings
// without a tiled roof a modern one, chosen so that modern buildings near each other differ
function facadeStyles(map, heights) {
  const centre = map.buildings.map(b => {
    const r = b.o[0];
    return [r.reduce((s, p) => s + p[0], 0) / r.length, r.reduce((s, p) => s + p[1], 0) / r.length];
  });
  const styles = [], modern = [], real = useReal(map.buildings);
  map.buildings.forEach((b, i) => {
    const h = buildingHeight(b, i, heights);
    if (b.k === 'castle' && !MAP.castle?.plain) styles.push(CASTLE_STYLE);
    else if (real[i] >= 0) styles.push(real[i]);
    else if (OLD_KINDS && (h < MODERN_H || b.u || (b.rt ?? 1) >= 0.3)) {   // Piran
      // what suits the building, and among that what no house close by has, or is furthest from one that has
      const area = Math.abs(ringArea(b.o[0])), kind = b.u || (b.d ? 'villa' : area > 330 ? 'palace' : 'house');
      const fit = OLD_KINDS.map((k, s) => (k === kind ? s : -1)).filter(s => s >= 0);
      let best = 0, bestD = -1;
      fit.forEach((s, k) => {
        let d = NEAR_HOUSES;
        for (let j = 0; j < i; j++) if (styles[j] === s) d = Math.min(d, Math.hypot(centre[i][0] - centre[j][0], centre[i][1] - centre[j][1]));
        d += hash(i * 31 + k) * 12;   // no regular pattern
        if (d > bestD) { bestD = d; best = s; }
      });
      styles.push(best);
    }
    else if (h < MODERN_H || (b.rt ?? 1) >= 0.3) styles.push(Math.floor(hash(i + 7) * MODERN_FROM));
    else {
      styles.push(-1);
      modern.push([i, h]);
    }
  });
  modern.sort((a, b) => b[1] - a[1]);   // tallest first: they matter most
  for (const [i, h] of modern) {
    const fit = MODERN_STYLES.filter(s => h < TOWER_H || s.tower).map(s => s.index);
    const near = new Set(modern.filter(([j]) => styles[j] >= 0 && Math.hypot(centre[i][0] - centre[j][0],
                                                     centre[i][1] - centre[j][1]) < NEIGHBOURS).map(([j]) => styles[j]));
    const free = fit.filter(s => !near.has(s));
    const from = free.length ? free : fit;
    styles[i] = from[Math.floor(hash(i + 5) * from.length)];
  }
  return styles;
}

function buildings(map, roofMaterial, heights, wallMaterial) {
  const S = map.size;
  const roof = { pos: [], uv: [] };
  const wall = { pos: [], uv: [], wall: [], shade: [], paint: [], base: [], trim: [] };
  const ranges = [];
  const styles = facadeStyles(map, heights);
  map.buildings.forEach((b, i) => {
    const h = buildingHeight(b, i, heights);
    const range = { roofStart: roof.pos.length / 3, wallStart: wall.pos.length / 3 };
    // roof: the footprint triangulated, lifted to h, textured from the orthophoto at the same spot
    const shapes = b.o.map((ring, k) => {
      const shape = new THREE.Shape(ring.slice(0, -1).map(([x, y]) => new THREE.Vector2(x, y)));
      if (k === 0) shape.holes = b.i.map(r => new THREE.Path(r.slice(0, -1).map(([x, y]) => new THREE.Vector2(x, y))));
      return shape;
    });
    const g = new THREE.ShapeGeometry(shapes).toNonIndexed();
    const p = g.attributes.position.array;
    for (let k = 0; k < p.length; k += 3) {
      roof.pos.push(p[k], p[k + 1], h);
      roof.uv.push(p[k] / S, p[k + 1] / S);
    }
    g.dispose();
    // walls: one quad per edge with a generated facade (facades.js), shaded by how much it faces the sun
    // and darker toward the ground
    const style = styles[i], bayW = b.real?.bay || BAY, storeys = b.real?.floors ? -b.real.floors : 0;
    const colours = facadeColours(style, b.real);
    range.parapet = style === CASTLE_STYLE ? PARAPET : 0;
    const top = h + range.parapet;
    const tint = b.real ? 1.06 : 0.9 + hash(i + 11) * 0.18;   // no two neighbours quite the same brightness
    for (const [rings, outer] of [[b.o, true], [b.i, false]]) {
      for (const ring of rings) {
        const ccw = ringArea(ring) > 0;
        const flip = ccw === outer ? 1 : -1;   // outward normal is (dy, -dx) for a CCW outer ring
        for (const run of wallRuns(ring)) {
          // whole bays along the run; too short for one: plain wall
          const total = run.reduce((sum, e) => sum + e.len, 0), bays = Math.round(total / bayW);
          const plain = bays < 1 ? 1 : storeys, scale = bays < 1 ? 1 / BAY : bays / total;
          let u = 0;
          for (const { x0, y0, x1, y1, len } of run) {
            const nx = (y1 - y0) / len * flip, ny = -(x1 - x0) / len * flip;
            const light = (0.62 + 0.38 * Math.max(0, nx * SUN.x + ny * SUN.y)) * tint;
            const lit = [light, light, light], bot = lit.map(v => v * 0.72);
            const u0 = u, u1 = u + len * scale;
            u = u1;
            wall.pos.push(x0, y0, 0, x1, y1, 0, x1, y1, top, x0, y0, 0, x1, y1, top, x0, y0, top);
            wall.uv.push(u0, 0, u1, 0, u1, top, u0, 0, u1, top, u0, top);
            for (let v = 0; v < 6; v++) {
              wall.wall.push(style, top, plain);
              wall.paint.push(...colours.wall, 255);   // four bytes each, as graphics cards like them
              wall.base.push(...colours.base, 255);
              wall.trim.push(...colours.trim, 255);
            }
            wall.shade.push(...bot, ...bot, ...lit, ...bot, ...lit, ...lit);
          }
        }
      }
    }
    range.roofEnd = roof.pos.length / 3;
    range.wallEnd = wall.pos.length / 3;
    ranges.push(range);
  });
  const faceBuilding = new Int32Array(roof.pos.length / 9);
  ranges.forEach((r, i) => faceBuilding.fill(i, r.roofStart / 3, r.roofEnd / 3));
  const rg = new THREE.BufferGeometry();
  rg.setAttribute('position', new THREE.Float32BufferAttribute(roof.pos, 3));
  rg.setAttribute('uv', new THREE.Float32BufferAttribute(roof.uv, 2));
  rg.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(roof.pos.length).fill(1), 3));
  rg.computeBoundingSphere();
  const wg = new THREE.BufferGeometry();
  wg.setAttribute('position', new THREE.Float32BufferAttribute(wall.pos, 3));
  wg.setAttribute('uv', new THREE.Float32BufferAttribute(wall.uv, 2));
  wg.setAttribute('wall', new THREE.Float32BufferAttribute(wall.wall, 3));
  wg.setAttribute('shade', new THREE.Float32BufferAttribute(wall.shade, 3));
  wg.setAttribute('paint', new THREE.Uint8BufferAttribute(wall.paint, 4, true));
  wg.setAttribute('paintBase', new THREE.Uint8BufferAttribute(wall.base, 4, true));
  wg.setAttribute('paintTrim', new THREE.Uint8BufferAttribute(wall.trim, 4, true));
  wg.setAttribute('damage', new THREE.Float32BufferAttribute(new Float32Array(wall.pos.length / 3), 1));   // destruction.js
  return {
    roofs: new THREE.Mesh(rg, roofMaterial),
    walls: new THREE.Mesh(wg, wallMaterial()),   // after facadeStyles: that says which styles there are
    ranges,
    faceBuilding,
  };
}

// a ring's edges grouped into walls: runs of edges that turn less than RUN_TURN where they meet
function wallRuns(ring) {
  const edges = [];
  for (let k = 0; k < ring.length - 1; k++) {
    const [x0, y0] = ring[k], [x1, y1] = ring[k + 1];
    const len = Math.hypot(x1 - x0, y1 - y0);
    if (len >= 0.01) edges.push({ x0, y0, x1, y1, len, a: Math.atan2(y1 - y0, x1 - x0) });
  }
  const n = edges.length;
  const turn = (e, f) => Math.abs(Math.atan2(Math.sin(f.a - e.a), Math.cos(f.a - e.a)));
  // start at a real corner so a wall isn't split where the ring happens to begin
  const s = Math.max(0, edges.findIndex((e, k) => turn(edges[(k + n - 1) % n], e) >= RUN_TURN));
  const runs = [];
  for (let k = 0; k < n; k++) {
    const e = edges[(s + k) % n];
    if (!runs.length || turn(runs[runs.length - 1][runs[runs.length - 1].length - 1], e) >= RUN_TURN) runs.push([e]);
    else runs[runs.length - 1].push(e);
  }
  return runs;
}

// move building i's roof and wall tops to height h, uploading only its own vertices. bounds: false skips
// the roof bounding sphere when the building only shrinks (a collapse every frame)
export function setBuildingHeight(city, i, h, bounds = true) {
  const r = city.ranges[i];
  const rp = city.roofs.geometry.attributes.position, wa = city.walls.geometry.attributes;
  const wp = wa.position, wuv = wa.uv, ww = wa.wall;
  const top = h + r.parapet;
  for (let v = r.roofStart; v < r.roofEnd; v++) rp.setZ(v, h);
  for (let v = r.wallStart; v < r.wallEnd; v++) {
    const k = (v - r.wallStart) % 6;
    if (k === 2 || k === 4 || k === 5) {   // each wall quad is bottom, bottom, top, bottom, top, top
      wp.setZ(v, top);
      wuv.setY(v, top);
    } else wp.setZ(v, 0);
    ww.setY(v, top);   // floors are fitted to the building's height
  }
  touch(rp, r.roofStart, r.roofEnd);
  for (const a of [wp, wuv, ww]) touch(a, r.wallStart, r.wallEnd);
  if (bounds) city.roofs.geometry.computeBoundingSphere();
}

// building i's own vertices as they stand, for sinkBuilding
export function buildingShape(city, i) {
  const r = city.ranges[i], cut = (mesh, a, b) => mesh.geometry.attributes.position.array.slice(a * 3, b * 3);
  return { roof: cut(city.roofs, r.roofStart, r.roofEnd), walls: cut(city.walls, r.wallStart, r.wallEnd) };
}

// building i moved from its shape: every column of it at (x, y) down into the ground by drop(x, y), its top aside by lean
// [x, y], all of it by shake [x, y]. The facades go down with it instead of being squashed. No arguments: the shape itself
export function sinkBuilding(city, i, shape, drop = null, height = 1, lean = [0, 0], shake = [0, 0]) {
  const r = city.ranges[i];
  for (const [mesh, from, start, end] of [[city.roofs, shape.roof, r.roofStart, r.roofEnd], [city.walls, shape.walls, r.wallStart, r.wallEnd]]) {
    const attr = mesh.geometry.attributes.position, to = attr.array;
    for (let k = 0, o = start * 3; k < from.length; k += 3, o += 3) {
      const x = from[k], y = from[k + 1], z = from[k + 2], up = drop ? z / height : 0;
      to[o] = x + lean[0] * up + shake[0];
      to[o + 1] = y + lean[1] * up + shake[1];
      to[o + 2] = drop ? z - drop(x, y) : z;
    }
    touch(attr, start, end);
  }
}

// building i's roof out of sight, under the ground, until setBuildingHeight puts it back (garage.js)
export function hideRoof(city, i) {
  const r = city.ranges[i], rp = city.roofs.geometry.attributes.position;
  for (let v = r.roofStart; v < r.roofEnd; v++) rp.setZ(v, -3);
  touch(rp, r.roofStart, r.roofEnd);
}

// mark only vertices [start, end) of an attribute for upload
function touch(attr, start, end) {
  attr.addUpdateRange(start * attr.itemSize, (end - start) * attr.itemSize);
  attr.needsUpdate = true;
}

// building i worn down by shells: k from 0 (whole) to 1 (about to fall); walls darken and crack, the roof greys
export function setBuildingDamage(city, i, k) {
  const r = city.ranges[i];
  const dmg = city.walls.geometry.attributes.damage, col = city.roofs.geometry.attributes.color;
  for (let v = r.wallStart; v < r.wallEnd; v++) dmg.setX(v, k);
  const c = 1 - 0.6 * k;
  for (let v = r.roofStart; v < r.roofEnd; v++) col.setXYZ(v, c, c, c);
  touch(dmg, r.wallStart, r.wallEnd);
  touch(col, r.roofStart, r.roofEnd);
}
