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

// sunlight as on the orthophoto, dark towards the silhouette so models read against the ground; grain mottles fur
// or hide; `scroll` runs cleats along x where a part is a tank's tread
const VERTEX = `
  attribute vec3 tint; attribute vec3 seed; attribute vec3 look;
  varying vec3 vN; varying vec3 vP; varying vec3 vC; varying vec3 vL;
  void main() {
    vP = seed; vC = tint; vL = look;
    vN = normalize(transpose(inverse(mat3(modelMatrix))) * normal);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }`;
const FRAGMENT = `
  uniform float flash, scroll, dim, snow; uniform vec3 sun;
  varying vec3 vN; varying vec3 vP; varying vec3 vC; varying vec3 vL;
  float hash(vec3 p) { return fract(sin(dot(p, vec3(12.99, 78.23, 37.72))) * 4375.85); }
  void main() {
    vec3 n = normalize(vN);
    if (!gl_FrontFacing) n = -n;
    float lit = max(0.0, dot(n, sun));
    float light = 0.3 + 0.9 * lit;
    light *= mix(0.35, 1.0, smoothstep(0.05, 0.5, n.z));
    light *= 1.0 + vL.x * (hash(floor(vP * 14.0)) - 0.5);
    if (vL.z > 0.5) light *= fract(vP.x * 2.5 + scroll * 2.5) < 0.4 ? 2.6 : 0.8;
    vec3 c = (vC * light + vL.y * pow(lit, 24.0)) * dim;
    // snow on what faces up, thinner here and there (the wall-walk, castle.js)
    c = mix(c, vec3(0.74, 0.79, 0.86) * (0.55 + 0.4 * light), snow * smoothstep(0.7, 0.95, n.z) * (0.72 + 0.2 * hash(floor(vP * 5.0))));
    gl_FragColor = vec4(mix(c, vec3(1.0), flash), 1.0);
    #include <colorspace_fragment>
  }`;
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
  const pos = [], nor = [], tint = [], seed = [], look = [];
  for (const m of meshes) {
    m.updateMatrix();
    const src = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
    seed.push(...src.attributes.position.array);
    src.applyMatrix4(m.matrix);
    pos.push(...src.attributes.position.array);
    nor.push(...src.attributes.normal.array);
    const { color: c, grain, gloss, tread } = m.material.look;
    for (let i = 0; i < src.attributes.position.count; i++) {
      tint.push(c.r, c.g, c.b);
      look.push(grain, gloss, tread ? 1 : 0);
    }
    src.dispose();
  }
  const geo = new THREE.BufferGeometry();
  for (const [name, a] of [['position', pos], ['normal', nor], ['tint', tint], ['seed', seed], ['look', look]]) {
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
      uniforms: { flash: { value: 0 }, scroll: { value: 0 }, dim: { value: 1 }, snow: { value: 0 }, sun: { value: SUN3 } } });
    scene.add(this.root);
  }

  // how a part looks, until bake() merges it
  look(color, { grain = 0, gloss = 0, tread = false } = {}) {
    const m = new THREE.MeshBasicMaterial();
    m.look = { color: new THREE.Color(color), grain, gloss, tread };
    return m;
  }

  // merge the parts directly under each group; the meshes in `moving` stay apart. kind: the key the geometry is
  // kept under (models of one kind must be built alike)
  bake(kind, moving = []) {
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
      g.add(new THREE.Mesh(geo, this.material));
    });
    moving.forEach((m, i) => {   // baked in its own space, so it keeps its place and can still move
      const bare = new THREE.Mesh(m.geometry, m.material);
      m.geometry = kept(`${kind}:moving${i}`, [bare]);
      m.material = this.material;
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
