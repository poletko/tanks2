// How the big monsters die (coop.js calls these from `hurt`; castle defence shares them):
//   shatter: a dinosaur or spider falls apart into its parts (each baked group of its rig, or each leg bone), which
//            fly off, tumble, bounce and then stay where they land, so the leftovers still read as legs, tail, head
//   vanish:  a bad Santa goes up in a cloud of smoke and leaves his suit on the ground (`SuitRig`)
//   ascend:  a hermit turns into light: his body glows white and is drawn up into a column of light rising to the sky
// What is left lies there until the game restarts (`clear`); only the oldest corpses go when there are too many.
import * as THREE from '../vendor/three.module.js';
import { SuitRig } from './monsters.js';

const GRAVITY = 25;
const MAX_CORPSES = 24;
const SMOKE_TIME = 1.1;         // seconds the smoke keeps billowing
const ASCEND_TIME = 2.6;        // seconds of the column of light
const PILLAR_H = 70;            // metres up (at most half the camera's height): seen from above, a streak of light
const box = new THREE.Box3();
const CYLINDER = new THREE.CylinderGeometry(0.3, 1, 1, 16, 1, true).rotateX(Math.PI / 2).translate(0, 0, 0.5);   // z 0..1
const PLANE = new THREE.PlaneGeometry(1, 1);

const rand = (a, b) => a + Math.random() * (b - a);

export class Remains {
  // glow(): a soft round texture (game.glow, made after this); layer: renderOrder of what is drawn over the ground
  constructor(scene, glow, layer) {
    this.scene = scene;
    this.glowOf = glow;
    this.layer = layer;
    this.corpses = [];    // { objects: [...], dispose: [...] }: what one death left behind
    this.pieces = [];     // flying parts
    this.puffs = [];      // smoke and sparks
    this.fading = [];     // bodies dissolving into smoke or light
    this.pillars = [];
  }

  get glow() { return this.glowOf(); }

  corpse() {
    const c = { objects: [], dispose: [] };
    this.corpses.push(c);
    while (this.corpses.length > MAX_CORPSES) this.removeCorpse(this.corpses.shift());
    return c;
  }

  removeCorpse(c) {
    this.scene.remove(...c.objects);
    for (const d of c.dispose) d.dispose();
    this.pieces = this.pieces.filter(p => !c.objects.includes(p.obj));
  }

  // meshes (in the scene or nested in a rig) taken out to fly apart from (x, y). flat: meshes that land lying flat
  // (a spider's body). materials: to dispose of once the corpse goes
  shatter(meshes, x, y, { flat = [], materials = [], force = 1 } = {}) {
    const c = this.corpse();
    c.dispose.push(...materials);
    for (const m of meshes) {
      m.updateWorldMatrix(true, false);
      const world = m.matrixWorld.clone();
      if (!m.geometry.boundingSphere) m.geometry.computeBoundingSphere();
      const centre = m.geometry.boundingSphere.center.clone().applyMatrix4(world);
      if (m.parent) m.parent.remove(m);
      // the piece turns about its own middle: the mesh sits in a group there, keeping its place in the world
      const obj = new THREE.Group();
      obj.position.copy(centre);
      m.matrixAutoUpdate = false;
      m.matrix.copy(new THREE.Matrix4().makeTranslation(-centre.x, -centre.y, -centre.z).multiply(world));
      obj.add(m);
      this.scene.add(obj);
      c.objects.push(obj);
      const dx = centre.x - x, dy = centre.y - y, d = Math.hypot(dx, dy) || 1, out = rand(2, 6) * force;
      const lying = flat.includes(m);
      this.pieces.push({ obj, lying, rest: false,
        v: new THREE.Vector3(dx / d * out + rand(-1, 1), dy / d * out + rand(-1, 1), rand(4, 9) * (lying ? 0.6 : 1) * force),
        spin: lying ? new THREE.Vector3(0, 0, rand(-3, 3)) : new THREE.Vector3(rand(-5, 5), rand(-5, 5), rand(-3, 3)) });
    }
  }

  // every mesh of a 3D rig (rig.js), shattered; the rig's material stays with the pieces
  shatterRig(rig, x, y, opts = {}) {
    rig.root.updateMatrixWorld(true);
    const meshes = [];
    rig.root.traverse(o => { if (o.isMesh && !o.userData.ink) meshes.push(o); });
    rig.flash(false);
    rig.material.uniforms.dim.value = 0.85;   // a little darker, dead
    const extra = [];
    for (const m of meshes) if (m.material !== rig.material) extra.push(m.material);
    this.shatter(meshes, x, y, { ...opts, materials: [rig.material, ...extra] });
    this.scene.remove(rig.root);
  }

  // a bad Santa: smoke billows up where he stood while he fades into it; his suit is left lying there
  vanish(rig, x, y, angle, scale) {
    this.fading.push({ rig, t: 0, time: SMOKE_TIME * 0.7, kind: 'smoke' });
    for (let i = 0; i < 46; i++) {
      this.puff(x + rand(-1.5, 1.5), y + rand(-1.5, 1.5), rand(0.3, 4) * scale / 1.7, {
        delay: rand(0, SMOKE_TIME), life: rand(1.6, 2.6), size: rand(1.8, 3.4), grow: rand(1.8, 3.2),
        vz: rand(1.5, 4), vx: rand(-1.5, 1.5), vy: rand(-1.5, 1.5), color: [0.42, 0.41, 0.43], opacity: 0.55, add: false });
    }
    const suit = new SuitRig(this.scene);
    suit.root.position.set(x, y, 0);
    suit.root.rotation.z = angle + rand(-0.4, 0.4);
    suit.root.visible = false;
    const c = this.corpse();
    c.objects.push(suit.root);
    c.dispose.push(suit.material);
    this.fading.push({ rig: null, show: suit.root, t: 0, time: SMOKE_TIME * 0.5, kind: 'appear' });
  }

  // a hermit: glowing white, drawn up and thinned into a column of light that rises to the sky and fades
  // camera: height of the camera, so the column stays well under it
  ascend(rig, x, y, camera = 200) {
    rig.root.traverse(o => { if (o.userData.ink) o.visible = false; });   // no lines around light
    this.fading.push({ rig, t: 0, time: ASCEND_TIME * 0.6, kind: 'light' });
    const meshes = [[3, [1, 0.7, 0.25], 0.22], [1.5, [1, 0.85, 0.5], 0.5], [0.55, [1, 1, 0.95], 1]].map(([r, col, op]) => {
      const m = new THREE.Mesh(CYLINDER, new THREE.MeshBasicMaterial({ color: new THREE.Color(...col), transparent: true,
        opacity: op, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
      m.position.set(x, y, 0);
      m.renderOrder = this.layer + 3;
      m.userData = { r, op };
      this.scene.add(m);
      return m;
    });
    const ring = new THREE.Mesh(PLANE, new THREE.MeshBasicMaterial({ map: this.glow, color: new THREE.Color(1, 0.85, 0.5),
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    ring.position.set(x, y, 0.1);
    ring.renderOrder = this.layer + 2;
    this.scene.add(ring);
    this.pillars.push({ meshes, ring, t: 0, h: Math.min(PILLAR_H, camera * 0.5) });
    for (let i = 0; i < 60; i++) {   // sparks streaming up the column
      const a = rand(0, 6.3), r = rand(0.2, 1.4);
      this.puff(x + Math.cos(a) * r, y + Math.sin(a) * r, rand(0, 3), {
        delay: rand(0, ASCEND_TIME * 0.7), life: rand(1, 1.8), size: rand(0.4, 0.9), grow: 0.3,
        vz: rand(10, 26), vx: 0, vy: 0, color: [1, rand(0.75, 1), rand(0.4, 0.8)], opacity: 1, add: true });
    }
  }

  puff(x, y, z, o) {
    const m = new THREE.Mesh(PLANE, new THREE.MeshBasicMaterial({ map: this.glow, color: new THREE.Color(...o.color),
      transparent: true, opacity: 0, depthWrite: false, blending: o.add ? THREE.AdditiveBlending : THREE.NormalBlending }));
    m.position.set(x, y, z);
    m.renderOrder = this.layer + 2;
    m.visible = false;
    this.scene.add(m);
    this.puffs.push({ m, age: -o.delay, ...o });
  }

  // ground(x, y): the height of the ground or roof there
  update(dt, ground) {
    for (const p of this.pieces) {
      if (p.rest) continue;
      const o = p.obj;
      p.v.z -= GRAVITY * dt;
      o.position.addScaledVector(p.v, dt);
      o.rotation.x += p.spin.x * dt;
      o.rotation.y += p.spin.y * dt;
      o.rotation.z += p.spin.z * dt;
      o.updateMatrixWorld(true);
      box.setFromObject(o);
      const floor = ground(o.position.x, o.position.y) + (p.lying ? 0.06 : 0);
      if (box.min.z >= floor) continue;
      o.position.z += floor - box.min.z;   // on the ground: bounce, slower each time, until it lies still
      if (p.v.z < 0) p.v.z *= -0.3;
      p.v.x *= 0.55;
      p.v.y *= 0.55;
      p.spin.multiplyScalar(0.5);
      if (p.v.length() < 1.2) p.rest = true;
    }
    this.pieces = this.pieces.filter(p => !p.rest);
    for (const p of this.puffs) {
      p.age += dt;
      if (p.age < 0) continue;
      const k = p.age / p.life, m = p.m;
      m.visible = true;
      m.position.x += p.vx * dt;
      m.position.y += p.vy * dt;
      m.position.z += p.vz * dt;
      m.scale.setScalar(p.size * (1 + p.grow * k));
      m.material.opacity = p.opacity * Math.min(1, k * 6) * (1 - k);
      if (k >= 1) {
        this.scene.remove(m);
        m.material.dispose();
        p.dead = true;
      }
    }
    this.puffs = this.puffs.filter(p => !p.dead);
    for (const f of this.fading) {
      f.t += dt;
      const k = Math.min(1, f.t / f.time);
      if (f.kind === 'appear') {
        f.show.visible = f.t >= f.time;
      } else if (f.kind === 'smoke') {   // shrinking and darkening into the smoke
        f.rig.root.scale.multiplyScalar(1 - dt * 0.9);
        f.rig.material.uniforms.dim.value = 1 - 0.7 * k;
      } else {                           // white, thinner and taller, rising
        f.rig.material.uniforms.flash.value = Math.min(1, k * 2.5);
        const s = f.rig.root.scale;
        f.rig.root.scale.set(s.x * (1 - dt * 1.2), s.y * (1 - dt * 1.2), s.z * (1 + dt * 0.8));
        f.rig.root.position.z += dt * (2 + 14 * k * k);
      }
      if (f.t >= f.time && f.rig) {
        f.rig.remove();
        f.rig = null;
      }
    }
    this.fading = this.fading.filter(f => f.t < f.time || f.rig);
    for (const p of this.pillars) {
      p.t += dt;
      const k = p.t / ASCEND_TIME, up = Math.min(1, k * 2.2), fade = k < 0.6 ? 1 : Math.max(0, 1 - (k - 0.6) / 0.4);
      for (const m of p.meshes) {
        const r = m.userData.r * (0.3 + 0.7 * Math.min(1, k * 3)) * (k < 0.6 ? 1 : fade);
        m.scale.set(r, r, p.h * up);
        m.material.opacity = m.userData.op * fade;
      }
      p.ring.scale.setScalar(3 + 14 * Math.min(1, k * 1.6));
      p.ring.material.opacity = fade * 0.9;
      if (k >= 1) {
        this.scene.remove(...p.meshes, p.ring);
        for (const m of [...p.meshes, p.ring]) m.material.dispose();
        p.dead = true;
      }
    }
    this.pillars = this.pillars.filter(p => !p.dead);
  }

  // how far the bottom of everything left lying about is above the ground under it (for the browser test)
  lowest(ground) {
    return this.corpses.flatMap(c => c.objects.map(o => {
      o.updateMatrixWorld(true);
      return box.setFromObject(o).min.z - ground(o.position.x, o.position.y);
    }));
  }

  clear() {
    for (const c of this.corpses) this.removeCorpse(c);
    for (const p of this.puffs) { this.scene.remove(p.m); p.m.material.dispose(); }
    for (const f of this.fading) if (f.rig) f.rig.remove();
    for (const p of this.pillars) {
      this.scene.remove(...p.meshes, p.ring);
      for (const m of [...p.meshes, p.ring]) m.material.dispose();
    }
    this.corpses = [];
    this.pieces = [];
    this.puffs = [];
    this.fading = [];
    this.pillars = [];
  }
}
