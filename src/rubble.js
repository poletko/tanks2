// What a falling building (destruction.js) turns into:
//   Heap:   the mound of rubble over its footprint, a grid of heights tanks and monsters ride over (`at`)
//   Debris: lumps of wall, tiles and beams that fly off, bounce and stay lying, and the dust. Each is one instanced mesh of
//           a fixed size, so any number of buildings coming down at once costs a few draw calls and no new memory
import * as THREE from '../vendor/three.module.js';
import { SUN, Z } from './world.js';

export const HEAP_MAX = 2.2;   // metres, the highest a heap gets (every roof is higher)
const HEAP_SLOPE = 2.6;        // metres in from the edge over which it rises to about two thirds of its height
const RELIEF = 2.6;            // its light and shade are of a heap this much steeper, as from straight above it would look flat
const HEAP_CELL = 0.9;         // metres between its heights, more on a big building ...
const HEAP_CELLS = 2600;       // ... so there are at most about this many
const TILE = 6;                // metres the rubble texture repeats over
const CHUNKS = 2600, PUFFS = 170;
const GRAVITY = 22;
const SUN3 = new THREE.Vector3(SUN.x, SUN.y, 1.3).normalize();

const rand = (a, b) => a + Math.random() * (b - a);
const smooth = k => k * k * (3 - 2 * k);

function dice(x, y) {
  const v = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return v - Math.floor(v);
}

// smooth noise, 0-1, about a metre from bump to bump
export function noise(x, y) {
  const i = Math.floor(x), j = Math.floor(y), u = smooth(x - i), v = smooth(y - j);
  const a = dice(i, j), b = dice(i + 1, j), c = dice(i, j + 1), d = dice(i + 1, j + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

// metres inside a closed or open ring, negative outside
function depth(x, y, ring) {
  let inside = false, best = Infinity;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j], dx = xj - xi, dy = yj - yi, l2 = dx * dx + dy * dy;
    if ((yi > y) !== (yj > y) && x < dx * (y - yi) / dy + xi) inside = !inside;
    const t = l2 ? Math.max(0, Math.min(1, ((x - xi) * dx + (y - yi) * dy) / l2)) : 0;
    const ex = x - xi - t * dx, ey = y - yi - t * dy, d2 = ex * ex + ey * ey;
    if (d2 < best) best = d2;
  }
  return inside ? Math.sqrt(best) : -Math.sqrt(best);
}

export class Heap {
  // rings: the footprint's outer rings; height: of the building; tint: [r, g, b] (linear) the rubble is coloured with
  constructor(rings, height, tint) {
    this.rings = rings;
    this.tint = tint;
    const xs = rings.flatMap(r => r.map(p => p[0])), ys = rings.flatMap(r => r.map(p => p[1]));
    this.x0 = Math.min(...xs);
    this.y0 = Math.min(...ys);
    this.x1 = Math.max(...xs);
    this.y1 = Math.max(...ys);
    const w = this.x1 - this.x0, h = this.y1 - this.y0;
    this.cell = Math.max(HEAP_CELL, Math.sqrt(w * h / HEAP_CELLS));
    this.nx = Math.ceil(w / this.cell) + 1;
    this.ny = Math.ceil(h / this.cell) + 1;
    this.top = Math.max(1, Math.min(HEAP_MAX, 0.95 + 0.07 * height));
    this.z = null;       // heights, below 0 outside the footprint, once built
    this.geometry = null;
  }

  // its heights and its geometry, a few rows at a time (a generator, run by destruction.js)
  * build() {
    const { nx, ny, cell, x0, y0, top } = this, z = new Float32Array(nx * ny);
    for (let r = 0; r < ny; r++) {
      for (let c = 0; c < nx; c++) {
        const x = x0 + c * cell, y = y0 + r * cell, d = Math.max(...this.rings.map(p => depth(x, y, p)));
        const lumps = 0.62 + 0.38 * (0.65 * noise(x / 4.5, y / 4.5) + 0.35 * noise(x / 1.9 + 40, y / 1.9));
        // outside it dives under the ground, so its foot is an uneven line and not steps of the grid
        z[r * nx + c] = d > 0 ? top * (1 - Math.exp(-d / HEAP_SLOPE)) * lumps : Math.max(-0.6, d * 0.7);
      }
      if (r % 4 === 3) yield;
    }
    const pos = [], uv = [], col = [], tint = this.tint;
    const corner = (c, r) => {   // where a corner of the grid is drawn: a little off, so no grid shows
      const x = x0 + c * cell, y = y0 + r * cell, h = z[r * nx + c];
      return [x + (dice(x, y) - 0.5) * cell * 0.5, y + (dice(y, x) - 0.5) * cell * 0.5, h > 0 ? h * (0.92 + 0.16 * dice(x + 9, y)) : h];
    };
    const face = (a, b, c) => {
      const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
      const nX = (uy * vz - uz * vy) * RELIEF, nY = (uz * vx - ux * vz) * RELIEF, nZ = ux * vy - uy * vx, l = Math.hypot(nX, nY, nZ) || 1;
      const lit = Math.max(0, (nX * SUN3.x + nY * SUN3.y + nZ * SUN3.z) / l), up = (a[2] + b[2] + c[2]) / 3 / top;
      const light = (0.16 + 1.7 * lit * lit) * (0.55 + 0.75 * Math.min(0.8, Math.max(0, up))) * (0.85 + 0.3 * dice(a[0], c[1]));
      for (const p of [a, b, c]) {
        pos.push(...p);
        uv.push(p[0] / TILE, p[1] / TILE);
        col.push(light * tint[0], light * tint[1], light * tint[2]);
      }
    };
    for (let r = 0; r < ny - 1; r++) {
      for (let c = 0; c < nx - 1; c++) {
        const i = r * nx + c;
        if (Math.max(z[i], z[i + 1], z[i + nx], z[i + nx + 1]) <= 0) continue;
        const a = corner(c, r), b = corner(c + 1, r), d = corner(c, r + 1), e = corner(c + 1, r + 1);
        if (dice(c, r) < 0.5) { face(a, b, e); face(a, e, d); } else { face(a, b, d); face(b, e, d); }
      }
      if (r % 6 === 5) yield;
    }
    const geo = new THREE.BufferGeometry();
    for (const [name, list, size] of [['position', pos, 3], ['uv', uv, 2], ['color', col, 3]]) {
      geo.setAttribute(name, new THREE.Float32BufferAttribute(list, size));
    }
    this.geometry = geo;
    this.z = z;
  }

  // its height at (x, y), 0 beside it
  at(x, y) {
    if (!this.z || x < this.x0 || y < this.y0 || x > this.x1 || y > this.y1) return 0;
    const u = (x - this.x0) / this.cell, v = (y - this.y0) / this.cell, nx = this.nx;
    const c = Math.min(nx - 2, Math.floor(u)), r = Math.min(this.ny - 2, Math.floor(v)), i = r * nx + c, s = u - c, t = v - r, z = this.z;
    return Math.max(0, (z[i] * (1 - s) + z[i + 1] * s) * (1 - t) + (z[i + nx] * (1 - s) + z[i + nx + 1] * s) * t);
  }
}

// a block with its corners knocked about
function lump() {
  const g = new THREE.BoxGeometry(1, 1, 1).toNonIndexed(), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = x * 3 + y * 5 + z * 9;
    p.setXYZ(i, x * (0.75 + 0.5 * dice(k, 1)), y * (0.75 + 0.5 * dice(k, 2)), z * (0.75 + 0.5 * dice(k, 3)));
  }
  g.computeVertexNormals();
  return g;
}

export class Debris {
  // wall(x, y): true where a lump can't go (another house); wet(x, y): it is lost in the water
  constructor(scene, layer, { wall, wet }) {
    Object.assign(this, { wall, wet });
    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    const pool = (geo, mat, n, order) => {
      const m = new THREE.InstancedMesh(geo, mat, n);
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3);
      m.frustumCulled = false;
      m.renderOrder = order;
      for (let i = 0; i < n; i++) m.setMatrixAt(i, zero);
      scene.add(m);
      return m;
    };
    this.zero = zero;
    // drawn from the start, empty: the graphics card has its shaders ready when the first building falls
    this.lumps = pool(lump(), new THREE.ShaderMaterial({
      uniforms: { sun: { value: SUN3 } },
      vertexShader: `
        varying vec3 vN; varying vec3 vC;
        void main() {
          mat3 m = mat3(instanceMatrix);
          vec3 s = max(vec3(dot(m[0], m[0]), dot(m[1], m[1]), dot(m[2], m[2])), 1e-6);
          vN = m * (normal / s);
          vC = instanceColor;
          gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: `
        uniform vec3 sun; varying vec3 vN; varying vec3 vC;
        void main() {
          vec3 n = normalize(vN);
          gl_FragColor = vec4(vC * (0.25 + 0.95 * max(0.0, dot(n, sun))) * mix(0.5, 1.0, smoothstep(0.0, 0.6, n.z)), 1.0);
          #include <colorspace_fragment>
        }` }), CHUNKS, 0);
    this.lumps.count = 1;
    const quad = new THREE.PlaneGeometry(1, 1);
    this.fade = new THREE.InstancedBufferAttribute(new Float32Array(PUFFS), 1);
    quad.setAttribute('fade', this.fade);
    this.dust = pool(quad, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      vertexShader: `
        attribute float fade; varying float vFade; varying vec2 vUv; varying vec3 vC;
        void main() {
          vFade = fade; vUv = uv * 2.0 - 1.0; vC = instanceColor;
          gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: `
        varying float vFade; varying vec2 vUv; varying vec3 vC;
        void main() {
          float a = atan(vUv.y, vUv.x), r = length(vUv) * (1.0 + 0.09 * sin(a * 3.0 + vC.r * 90.0) + 0.06 * sin(a * 7.0));
          float soft = 1.0 - smoothstep(0.15, 1.0, r);   // (the edges the right way round: else some cards draw nothing)
          gl_FragColor = vec4(vC * (0.88 + 0.2 * vUv.x * 0.45 - 0.2 * vUv.y * 0.89), soft * vFade);
          #include <colorspace_fragment>
        }` }), PUFFS, layer);
    this.freeLumps = Array.from({ length: CHUNKS }, (_, i) => CHUNKS - 1 - i);
    this.freePuffs = Array.from({ length: PUFFS }, (_, i) => i);
    this.flying = [];
    this.puffs = [];
    this.lying = new Map();   // owner (a building) -> the numbers of its lumps, in the order they fell
    this.m = new THREE.Matrix4();
    this.q = new THREE.Quaternion();
    this.e = new THREE.Euler();
    this.p = new THREE.Vector3();
  }

  // ground(x, y): height it lands on. size: [l, w, h]
  chunk(owner, x, y, z, v, size, color, ground) {
    if (!this.freeLumps.length) {   // all in use: from the building that fell first
      const [first] = this.lying.keys();
      if (first === undefined || first === owner) return;
      this.clear(first);
    }
    const i = this.freeLumps.pop();
    if (!this.lying.has(owner)) this.lying.set(owner, []);
    this.lying.get(owner).push(i);
    this.lumps.count = Math.max(this.lumps.count, i + 1);
    this.lumps.instanceColor.setXYZ(i, ...color);
    this.lumps.instanceColor.needsUpdate = true;
    this.flying.push({ i, owner, x, y, z, vx: v[0], vy: v[1], vz: v[2], size, ground, t: 0, down: 0, hits: 0,
                       rx: rand(0, 6.3), ry: rand(0, 6.3), rz: rand(0, 6.3), sx: rand(-7, 7), sy: rand(-7, 7), sz: rand(-4, 4) });
  }

  // color: linear; alpha: how thick at most
  puff(x, y, z, vx, vy, vz, size, grow, life, color, alpha) {
    if (!this.freePuffs.length) return;
    const i = this.freePuffs.pop();
    this.dust.instanceColor.setXYZ(i, ...color);
    this.dust.instanceColor.needsUpdate = true;
    this.puffs.push({ i, x, y, z, vx, vy, vz, size, grow, life, alpha, t: 0, a: rand(0, 6.3), turn: rand(-0.4, 0.4) });
  }

  update(dt) {
    if (this.flying.length) {
      const slow = Math.exp(-dt * 5);
      for (const c of this.flying) this.fly(c, dt, slow);
      this.flying = this.flying.filter(c => !c.rest);
      this.lumps.instanceMatrix.needsUpdate = true;
    }
    if (this.puffs.length) {
      const drag = Math.exp(-dt * 1.7);
      for (const p of this.puffs) {
        p.t += dt;
        const k = p.t / p.life;
        if (k >= 1) {
          this.dust.setMatrixAt(p.i, this.zero);
          this.freePuffs.push(p.i);
          continue;
        }
        p.vx *= drag;
        p.vy *= drag;
        p.vz *= drag;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.z += p.vz * dt;
        const s = p.size + p.grow * (1 - (1 - k) ** 2);
        this.e.set(0, 0, p.a + p.turn * p.t);
        this.m.compose(this.p.set(p.x, p.y, p.z), this.q.setFromEuler(this.e), new THREE.Vector3(s, s, 1));
        this.dust.setMatrixAt(p.i, this.m);
        this.fade.setX(p.i, p.alpha * Math.min(1, k * 8) * (1 - k) ** 1.2);
      }
      this.puffs = this.puffs.filter(p => p.t < p.life);
      this.dust.instanceMatrix.needsUpdate = this.fade.needsUpdate = true;
    }
  }

  fly(c, dt, slow) {
    c.t += dt;
    c.vz -= GRAVITY * dt;
    const x = c.x + c.vx * dt, y = c.y + c.vy * dt;
    if (this.wall(x, y, c.owner)) {   // the house across the street
      c.vx *= -0.3;
      c.vy *= -0.3;
    } else {
      c.x = x;
      c.y = y;
    }
    c.z += c.vz * dt;
    const floor = c.ground(c.x, c.y) + c.size[2] * 0.22;   // sunk in a little
    if (c.z <= floor) {
      if (this.wet(c.x, c.y)) {
        this.drop(c);
        return;
      }
      c.z = floor;
      c.down += dt;
      c.vz = c.hits++ < 2 && c.vz < -3 ? -c.vz * 0.28 : 0;
      c.vx *= slow;
      c.vy *= slow;
      const lie = 1 - Math.exp(-dt * 9), flat = a => (Math.round(a / Math.PI) * Math.PI - a) * lie;   // over onto its broad side
      c.sx = c.sy = 0;
      c.sz *= slow;
      c.rx += flat(c.rx - 0.15);
      c.ry += flat(c.ry - 0.12);
      if (c.down > 0.7 || c.t > 8) c.rest = true;
    }
    c.rx += c.sx * dt;
    c.ry += c.sy * dt;
    c.rz += c.sz * dt;
    this.e.set(c.rx, c.ry, c.rz, 'ZYX');
    this.m.compose(this.p.set(c.x, c.y, c.z), this.q.setFromEuler(this.e), new THREE.Vector3(...c.size));
    this.lumps.setMatrixAt(c.i, this.m);
  }

  drop(c) {
    c.rest = true;
    this.lumps.setMatrixAt(c.i, this.zero);
    this.freeLumps.push(c.i);
    const own = this.lying.get(c.owner);
    own?.splice(own.indexOf(c.i), 1);
  }

  // a building's lumps gone
  clear(owner) {
    const own = this.lying.get(owner);
    if (!own) return;
    for (const i of own) {
      this.lumps.setMatrixAt(i, this.zero);
      this.freeLumps.push(i);
    }
    this.flying = this.flying.filter(c => c.owner !== owner);
    this.lumps.instanceMatrix.needsUpdate = true;
    this.lying.delete(owner);
  }
}

// how tank-sized thing at (x, y) facing `angle` stands on uneven ground: [height, unit normal]
const normal = new THREE.Vector3();
export function footing(at, x, y, angle) {
  const c = Math.cos(angle), s = Math.sin(angle), L = 1.2, W = 0.9;
  const f = at(x + c * L, y + s * L), b = at(x - c * L, y - s * L), l = at(x - s * W, y + c * W), r = at(x + s * W, y - c * W);
  const along = (f - b) / (2 * L), across = (l - r) / (2 * W);
  normal.set(-along * c + across * s, -along * s - across * c, 1).normalize();
  return [Math.max(at(x, y), (f + b + l + r) / 4), normal];
}
