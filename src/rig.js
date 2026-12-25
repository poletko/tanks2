// Small 3D models built from simple parts in code (tanks in tankmodel.js, monsters in monsters.js), with a light of
// their own, as the scene has none. Parts that don't move against each other are merged into one mesh (`bake`),
// so a model takes a few draw calls instead of dozens.
import * as THREE from '../vendor/three.module.js';
import { SUN } from './world.js';

export const UP_Z = new THREE.Vector3(0, 0, 1);
export const BALL = new THREE.SphereGeometry(1, 14, 10);
export const CONE = new THREE.ConeGeometry(1, 1, 7).rotateX(Math.PI / 2).translate(0, 0, 0.5);   // base at 0, tip at z = 1
export const CLOD = new THREE.IcosahedronGeometry(1, 0);
export const BOX = new THREE.BoxGeometry(1, 1, 1);
export const DRUM = new THREE.CylinderGeometry(1, 1, 1, 20).rotateX(Math.PI / 2);   // upright, 1 high

// V3: a flat, drawn look, as the figures of Tank Arena V4: each part in one clean colour with a single darker tone on the
// side away from the sun (upper left), and a dark line around it (`outline`). `scroll` runs cleats along x (a tread)
const VERTEX = `
  attribute vec3 tint; attribute vec3 seed; attribute vec3 look;
  varying vec3 vN; varying vec3 vP; varying vec3 vC; varying vec3 vL;
  void main() {
    vP = seed; vC = tint; vL = look;
    vN = normalize(transpose(inverse(mat3(modelMatrix))) * normal);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }`;
const FRAGMENT = `
  uniform float flash, scroll, dim; uniform vec3 sun;
  varying vec3 vN; varying vec3 vP; varying vec3 vC; varying vec3 vL;
  void main() {
    vec3 n = normalize(vN);
    if (!gl_FrontFacing) n = -n;
    float lit = dot(n, sun);
    vec3 c = vC * mix(vec3(0.5, 0.48, 0.62), vec3(1.0), smoothstep(0.42, 0.48, lit));
    if (vL.z > 0.5) c *= fract(vP.x * 2.5 + scroll * 2.5) < 0.4 ? 2.6 : 0.8;
    if (vL.y > 0.0) c = mix(c, vec3(1.0), 0.75 * step(0.985, lit));
    gl_FragColor = vec4(mix(c * dim, vec3(1.0), flash), 1.0);
    #include <colorspace_fragment>
  }`;

// The outline: the same shape again, a little fatter, of which only the far side shows: around the figure, and where one
// part stands clearly above another. `ink.value` is its width in metres (Game.applyCamera keeps it at about a pixel or two)
export const ink = { value: 0.1 };
export const OUTLINE = new THREE.ShaderMaterial({ side: THREE.BackSide, uniforms: { width: ink },
  vertexShader: `
    attribute vec3 soft; uniform float width;
    void main() {
      vec4 p = modelMatrix * vec4(position, 1.0);
      vec3 n = mat3(modelMatrix) * soft;
      p.xyz += n / max(length(n), 1e-4) * width;
      gl_Position = projectionMatrix * viewMatrix * p;
    }`,
  fragmentShader: `
    void main() {
      gl_FragColor = vec4(0.013, 0.011, 0.025, 1.0);
      #include <colorspace_fragment>
    }` });

// normals shared by all corners at one spot, so the fatter shape has no gaps at its edges
export function soften(geo) {
  const p = geo.attributes.position.array, n = geo.attributes.normal.array, sum = new Map(), out = new Float32Array(p.length);
  const key = i => `${Math.round(p[i] * 500)},${Math.round(p[i + 1] * 500)},${Math.round(p[i + 2] * 500)}`;
  for (let i = 0; i < p.length; i += 3) {
    const k = key(i), s = sum.get(k) || [0, 0, 0];
    for (let j = 0; j < 3; j++) s[j] += n[i + j];
    sum.set(k, s);
  }
  for (let i = 0; i < p.length; i += 3) {
    const s = sum.get(key(i)), m = Math.hypot(...s);
    for (let j = 0; j < 3; j++) out[i + j] = m > 1e-3 ? s[j] / m : n[i + j];
  }
  return out;
}

export function outline(mesh) {
  const m = new THREE.Mesh(mesh.geometry, OUTLINE);
  m.userData.ink = true;      // remains.js: goes with its part
  m.frustumCulled = false;
  mesh.add(m);
  return mesh;
}

// clean, bright colours out of the muted ones the models were given
const HSL = {};
export function fresh(color) {
  const c = new THREE.Color(color);
  c.getHSL(HSL, THREE.SRGBColorSpace);
  const s = HSL.s < 0.08 ? HSL.s : Math.min(0.9, HSL.s * 1.2 + 0.08), l = HSL.l < 0.12 ? HSL.l + 0.05 : Math.min(0.93, HSL.l * 1.12 + 0.05);
  return c.setHSL(HSL.h, s, l, THREE.SRGBColorSpace);
}

const SUN3 = new THREE.Vector3(SUN.x, SUN.y, 1.3).normalize();

export function part(parent, geo, mat, [x, y, z], [sx, sy, sz] = [1, 1, 1]) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.scale.set(sx, sy, sz);
  parent.add(m);
  return m;
}

export function pivot(parent, x, y, z) {
  const o = new THREE.Group();
  o.position.set(x, y, z);
  parent.add(o);
  return o;
}

// parts (meshes whose `material` is a look from Rig.look) merged into one geometry, in their parent's space
function merge(meshes) {
  const pos = [], nor = [], tint = [], seed = [], look = [], soft = [];
  for (const m of meshes) {
    m.updateMatrix();
    const src = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
    seed.push(...src.attributes.position.array);
    src.applyMatrix4(m.matrix);
    pos.push(...src.attributes.position.array);
    nor.push(...src.attributes.normal.array);
    soft.push(...soften(src));
    const { color: c, grain, gloss, tread } = m.material.look;
    for (let i = 0; i < src.attributes.position.count; i++) {
      tint.push(c.r, c.g, c.b);
      look.push(grain, gloss, tread ? 1 : 0);
    }
    src.dispose();
  }
  const geo = new THREE.BufferGeometry();
  for (const [name, a] of [['position', pos], ['normal', nor], ['tint', tint], ['seed', seed], ['look', look], ['soft', soft]]) {
    geo.setAttribute(name, new THREE.Float32BufferAttribute(a, 3));
  }
  return geo;
}

const baked = new Map();   // merged geometries by rig kind, shared by all of that kind

export class Rig {
  constructor(scene) {
    this.scene = scene;
    this.root = new THREE.Group();
    this.material = new THREE.ShaderMaterial({ vertexShader: VERTEX, fragmentShader: FRAGMENT,
      uniforms: { flash: { value: 0 }, scroll: { value: 0 }, dim: { value: 1 }, sun: { value: SUN3 } } });
    scene.add(this.root);
  }

  // how a part looks, until bake() merges it
  look(color, { grain = 0, gloss = 0, tread = false, raw = false } = {}) {
    const m = new THREE.MeshBasicMaterial();
    m.look = { color: raw ? new THREE.Color(color) : fresh(color), grain, gloss, tread };
    return m;
  }

  // merge the parts directly under each group; the meshes in `moving` stay apart. kind: the key the geometry is
  // kept under (models of one kind must be built alike)
  // lines: false for what is part of the city, not a figure
  bake(kind, moving = [], lines = true) {
    const draw = m => (lines ? outline(m) : m);
    const groups = [];
    this.root.traverse(o => { if (o.isGroup) groups.push(o); });
    const kept = (key, meshes) => {
      if (!baked.has(key)) baked.set(key, merge(meshes));
      return baked.get(key);
    };
    groups.forEach((g, i) => {
      const parts = g.children.filter(m => m.isMesh && m.material.look && !moving.includes(m));
      if (!parts.length) return;
      const geo = kept(`${kind}:${i}`, parts);
      g.remove(...parts);
      g.add(draw(new THREE.Mesh(geo, this.material)));
    });
    moving.forEach((m, i) => {   // baked in its own space, so it keeps its place and can still move
      const bare = new THREE.Mesh(m.geometry, m.material);
      m.geometry = kept(`${kind}:moving${i}`, [bare]);
      m.material = this.material;
      draw(m);
    });
  }

  flash(on) {
    this.material.uniforms.flash.value = on ? 0.7 : 0;
  }

  remove() {
    this.scene.remove(this.root);
    this.material.dispose();
  }
}
