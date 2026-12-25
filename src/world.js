// The static world: orthophoto ground, a subtle drivable-area overlay, and buildings extruded to 3D
// with the orthophoto on their roofs.
import * as THREE from '../vendor/three.module.js';
import { facadeTexture, facadeMaterial, BAY, MODERN_FROM, MODERN_STYLES, CASTLE_STYLE } from './facades.js';
import { loadImage } from './load.js';

export const SUN = new THREE.Vector2(0.45, -0.89);   // toward the sun: south-south-east, as in the orthophoto
const RUN_TURN = 0.45;   // radians: edges meeting at less than this form one wall, windows spaced along all of it
const MODERN_H = 15;     // metres: at least this tall and without a tiled roof (rt, tools/roof_colors.py) is modern
const TOWER_H = 30;      // and from this tall, one of the high-rise styles
const PARAPET = 1.2;     // metres the castle's walls rise above its roof, cut into battlements by the shader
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
  if (b.h != null && b.h > 0) return [Math.max(2.5, b.h), 'OSM'];
  return [guessHeight(b, i), 'ocena'];
}

export function buildingHeight(b, i, heights) {
  return heightSource(b, i, heights)[0];
}

function guessHeight(b, i) {
  i = b.n ?? i;
  const area = Math.abs(ringArea(b.o[0]));
  if (b.k === 'castle') return 18;   // Ljubljana Castle: OSM has no height for the main ring
  if (area < 40) return 3.5 + hash(i) * 1.5;   // sheds and kiosks
  return 12 + hash(i) * 2;   // neighbours at random heights showed steps all over the roofs
}

// heights: the editor's {building id: metres}. Returns what the editor needs to change the world later.
export async function buildWorld(scene, map, renderer, heights) {
  if (map.city) {   // V4: a bigger map, drawn square by square
    map.city.addTo(scene, renderer, heights, facadeMaterial(facadeTexture(renderer)));
    return { city: map.city };
  }
  const S = map.size;
  const ortho = new THREE.Texture(await loadImage('data/ortho.jpg'));
  ortho.needsUpdate = true;
  ortho.colorSpace = THREE.SRGBColorSpace;
  ortho.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());

  const ground = new THREE.Mesh(new THREE.PlaneGeometry(S, S), new THREE.MeshBasicMaterial({ map: ortho }));
  ground.position.set(S / 2, S / 2, 0);
  scene.add(ground);

  const fieldTex = fieldTexture(map);
  scene.add(drivableOverlay(map, fieldTex));
  const roofs = new THREE.MeshBasicMaterial({ map: ortho, side: THREE.DoubleSide, vertexColors: true });
  const city = buildings(map.buildings, map.buildings.map((_, i) => i), roofs, heights, facadeMaterial(facadeTexture(renderer)), S);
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
  updateFieldTexture(tex, map, [0, 0, n - 1, n - 1]);
  return tex;
}

// copy a cell range [c0, r0, c1, r1] of the fields into the texture (row 0 is south, as in the field)
export function updateFieldTexture(tex, map, [c0, r0, c1, r1]) {
  const n = map.tank.n, data = tex.image.data, sdf = map.tank.sdf, wet = map.water.sdf;
  for (let r = r0; r <= r1; r++) {
    for (let c = c0; c <= c1; c++) {
      const i = r * n + c;
      data[i] = Math.max(0, Math.min(255, Math.round(Math.min(sdf[i], wet[i]) * 10) + 128));
    }
  }
  tex.needsUpdate = true;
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
  m.position.set(map.size / 2, map.size / 2, Z.overlay);
  m.renderOrder = 1;
  return m;
}

// All roofs in one mesh and all walls in another. Each building's vertex ranges are kept (roofStart/roofEnd,
// wallStart/wallEnd) so the editor can change its height in place, and faceBuilding maps a roof
// triangle back to its building for picking.
// a facade style (facades.js) for every building: the castle's own, old-town plaster, or for tall buildings
// without a tiled roof a modern one, chosen so that modern buildings near each other differ
function facadeStyles(list, keys, heights) {
  const centre = list.map(b => {
    const r = b.o[0];
    return [r.reduce((s, p) => s + p[0], 0) / r.length, r.reduce((s, p) => s + p[1], 0) / r.length];
  });
  const styles = [], modern = [];
  list.forEach((b, i) => {
    const h = buildingHeight(b, keys[i], heights);
    if (b.k === 'castle') styles.push(CASTLE_STYLE);
    else if (h < MODERN_H || (b.rt ?? 1) >= 0.3) styles.push(Math.floor(hash((b.n ?? i) + 7) * MODERN_FROM));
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
    styles[i] = from[Math.floor(hash((list[i].n ?? i) + 5) * from.length)];
  }
  return styles;
}

// list: the buildings, keys: their numbers in map.buildings; S: side of the photo, null when the material finds it itself
export function buildings(list, keys, roofMaterial, heights, wallMaterial, S) {
  const roof = { pos: [], uv: [] };
  const wall = { pos: [], uv: [], wall: [], shade: [] };
  const ranges = [];
  const styles = facadeStyles(list, keys, heights);
  list.forEach((b, i) => {
    const h = buildingHeight(b, keys[i], heights);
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
      if (S) roof.uv.push(p[k] / S, p[k + 1] / S);
    }
    g.dispose();
    // walls: one quad per edge with a generated facade (facades.js), shaded by how much it faces the sun
    // and darker toward the ground
    const style = styles[i];
    range.parapet = style === CASTLE_STYLE ? PARAPET : 0;
    const top = h + range.parapet;
    const tint = 0.9 + hash((b.n ?? i) + 11) * 0.18;   // no two neighbours quite the same brightness
    for (const [rings, outer] of [[b.o, true], [b.i, false]]) {
      for (const ring of rings) {
        const ccw = ringArea(ring) > 0;
        const flip = ccw === outer ? 1 : -1;   // outward normal is (dy, -dx) for a CCW outer ring
        for (const run of wallRuns(ring)) {
          // whole bays along the run; too short for one: plain wall
          const total = run.reduce((sum, e) => sum + e.len, 0), bays = Math.round(total / BAY);
          const plain = bays < 1 ? 1 : 0, scale = plain ? 1 / BAY : bays / total;
          let u = 0;
          for (const { x0, y0, x1, y1, len } of run) {
            const nx = (y1 - y0) / len * flip, ny = -(x1 - x0) / len * flip;
            const light = (0.62 + 0.38 * Math.max(0, nx * SUN.x + ny * SUN.y)) * tint;
            const lit = [light, light, light], bot = lit.map(v => v * 0.72);
            const u0 = u, u1 = u + len * scale;
            u = u1;
            wall.pos.push(x0, y0, 0, x1, y1, 0, x1, y1, top, x0, y0, 0, x1, y1, top, x0, y0, top);
            wall.uv.push(u0, 0, u1, 0, u1, top, u0, 0, u1, top, u0, top);
            for (let v = 0; v < 6; v++) wall.wall.push(style, top, plain);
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
  if (S) rg.setAttribute('uv', new THREE.Float32BufferAttribute(roof.uv, 2));
  rg.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(roof.pos.length).fill(1), 3));
  rg.computeBoundingSphere();
  const wg = new THREE.BufferGeometry();
  wg.setAttribute('position', new THREE.Float32BufferAttribute(wall.pos, 3));
  wg.setAttribute('uv', new THREE.Float32BufferAttribute(wall.uv, 2));
  wg.setAttribute('wall', new THREE.Float32BufferAttribute(wall.wall, 3));
  wg.setAttribute('shade', new THREE.Float32BufferAttribute(wall.shade, 3));
  wg.setAttribute('damage', new THREE.Float32BufferAttribute(new Float32Array(wall.pos.length / 3), 1));   // destruction.js
  return {
    roofs: new THREE.Mesh(rg, roofMaterial),
    walls: new THREE.Mesh(wg, wallMaterial),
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
  if (city.drawn) {   // V4: in the square it stands in, if that is drawn now
    const d = city.drawn(i);
    if (!d) return;
    [city, i] = d;
  }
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
    }
    ww.setY(v, top);   // floors are fitted to the building's height
  }
  touch(rp, r.roofStart, r.roofEnd);
  for (const a of [wp, wuv, ww]) touch(a, r.wallStart, r.wallEnd);
  if (bounds) city.roofs.geometry.computeBoundingSphere();
}

// mark only vertices [start, end) of an attribute for upload
function touch(attr, start, end) {
  attr.addUpdateRange(start * attr.itemSize, (end - start) * attr.itemSize);
  attr.needsUpdate = true;
}

// building i worn down by shells: k from 0 (whole) to 1 (about to fall); walls darken and crack, the roof greys
export function setBuildingDamage(city, i, k) {
  if (city.drawn) {
    const d = city.drawn(i);
    if (!d) return;
    [city, i] = d;
  }
  const r = city.ranges[i];
  const dmg = city.walls.geometry.attributes.damage, col = city.roofs.geometry.attributes.color;
  for (let v = r.wallStart; v < r.wallEnd; v++) dmg.setX(v, k);
  const c = 1 - 0.6 * k;
  for (let v = r.roofStart; v < r.roofEnd; v++) col.setXYZ(v, c, c, c);
  touch(dmg, r.wallStart, r.wallEnd);
  touch(col, r.roofStart, r.roofEnd);
}
