// Co-op: the third one out and everybody after them takes over the strongest monster on the screen (fallen.js, role 'beast'; the user's wish) and
// fights the others with it, outlined in their colour (`z.rider`: the player). Teammates' shells pass it by and the other monsters leave it
// alone, but every blow that lands wears it by a hit point; once it is done for, the next one is theirs after BEAST_WAIT seconds.
import * as THREE from '../vendor/three.module.js';
import { sound } from './audio.js';
import { trailSnake } from './beasts.js';

export const BEAST_WAIT = 5;
// strongest first. Not the worm (under the ground), nor the sheep and the bunny (they only go off), nor the mosquito
const RANK = ['dino', 'spider', 'alien', 'yeti', 'santa', 'snake', 'beetle', 'hermit', 'zombie'];
export const BEAST_NAMES = { dino: 'dinozaver', spider: 'pajek', alien: 'vesoljec', yeti: 'jeti', santa: 'božiček', snake: 'kača', beetle: 'govnač', hermit: 'puščavnik', zombie: 'zombi' };
const SPEED = 15, TURN = 5;          // m/s, radians a second: quicker than by itself, or it would never get anywhere
const EVERY = 0.55;                  // seconds between blows
const REACH = 2.6, DAMAGE = 3;       // metres before its body
const EDGE = 0.3;                    // width of the outline, metres

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));

// ------------------------------------------------------------------ the outline

// the model again, a little fatter, only its far side: what shows of it is a rim
const hull = color => new THREE.ShaderMaterial({ side: THREE.BackSide, uniforms: { color: { value: color } },
  vertexShader: `void main() {
    vec4 p = modelViewMatrix * vec4(position, 1.0);
    p.xyz += normalize(normalMatrix * normal) * ${EDGE.toFixed(2)};
    gl_Position = projectionMatrix * p;
  }`,
  fragmentShader: `uniform vec3 color; void main() { gl_FragColor = vec4(color, 1.0);
    #include <colorspace_fragment>
  }` });

// round a flat picture: wherever it is solid within the rim's width (`size`: the picture's, metres)
const rim = (color, map, size) => new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { color: { value: color }, map: { value: map } },
  vertexShader: 'varying vec2 vU; void main() { vU = (uv - 0.5) * 1.3 + 0.5; gl_Position = projectionMatrix * modelViewMatrix * vec4(position.xy * 1.3, position.z, 1.0); }',
  fragmentShader: `uniform vec3 color; uniform sampler2D map; varying vec2 vU;
    float solid(vec2 u) { return u.x < 0.0 || u.y < 0.0 || u.x > 1.0 || u.y > 1.0 ? 0.0 : texture2D(map, u).a; }
    void main() {
      float a = 0.0;
      for (int i = 0; i < 16; i++) { float t = float(i) * 0.3927; a = max(a, solid(vU + vec2(cos(t), sin(t)) * ${(EDGE / size).toFixed(4)})); }
      if (a < 0.4) discard;
      gl_FragColor = vec4(color, 1.0);
      #include <colorspace_fragment>
    }` });

function outline(z, rgb) {
  const color = new THREE.Color().setRGB(...rgb.map(v => v / 255), THREE.SRGBColorSpace), made = [], solid = hull(color), meshes = [...(z.rig?.meshes || [])];
  z.rig?.root?.traverse(o => { if (o.isMesh && o.geometry.attributes.normal) meshes.push(o); });
  for (const m of meshes) {
    const o = new THREE.Mesh(m.geometry, solid);
    o.renderOrder = m.renderOrder;
    o.frustumCulled = m.frustumCulled;
    m.add(o);
    made.push(o);
  }
  let flat = null;
  if (z.mesh) {
    const size = z.mesh.geometry.parameters.width;
    flat = new THREE.Mesh(z.mesh.geometry, rim(color, z.mesh.material.map, size));
    flat.position.z = -0.02;
    flat.renderOrder = z.mesh.renderOrder - 0.5;
    z.mesh.add(flat);
    made.push(flat);
  }
  return { made, flat, color, drop() { for (const o of made) o.removeFromParent(); solid.dispose(); flat?.material.dispose(); } };
}

// ------------------------------------------------------------------ whose it is

// the strongest one on the screen that can be had, of two alike the healthier
export function strongest(coop) {
  const [x0, y0, x1, y1] = coop.bounds(), rank = z => RANK.length - RANK.indexOf(z.kind);
  let best = null;
  for (const z of coop.zombies) {
    if (!RANK.includes(z.kind) || z.dead || z.rider || z.held || z.air || z.under || z.stop > 0 || z.x < x0 || z.y < y0 || z.x > x1 || z.y > y1) continue;
    if (!best || rank(z) > rank(best) || (z.kind === best.kind && z.hp > best.hp)) best = z;
  }
  return best;
}

export function possess(coop, p, r, z) {
  coop.release(z);   // whoever it holds is free
  if (z.taunt > 0) z.taunt = 0.001;
  Object.assign(z, { rider: p, want: null, charge: 0, spot: null, low: 0, gape: 0, arms: 0, bite: 0, vx: 0, vy: 0 });
  if (z.kind === 'dino') Object.assign(z, { state: 'stalk', angle: z.facing });
  r.z = z;
  r.edge = outline(z, p.color);
  p.label = { text: `${BEAST_NAMES[z.kind].toUpperCase()}!`, time: coop.game.time };
  coop.game.burst(z.x, z.y, 24, p.color, 12, 0.5, 2);
  sound.good();
}

// let go of it: by itself again, if it lives
export function free(r) {
  r.edge?.drop();
  if (r.z) r.z.rider = null;
  r.z = r.edge = null;
}

// ------------------------------------------------------------------ driving it

export function ride(coop, p, r, pad, dt) {
  const g = coop.game, z = r.z, [mx, my] = pad?.move || [0, 0], push = Math.min(1, Math.hypot(mx, my)), ox = z.x, oy = z.y;
  const over = z.kind === 'alien' || z.kind === 'spider', { tank, water } = g.map;   // over the houses
  if (push > 0.1) {
    const d = wrap(Math.atan2(-my, mx) - z.angle);
    z.angle += clamp(d, -TURN * dt, TURN * dt);
    const v = SPEED * push * Math.max(0.2, Math.cos(d)) * dt, n = Math.max(1, Math.ceil(v / 0.4));
    for (let k = 0; k < n; k++) {
      let x = z.x + Math.cos(z.angle) * v / n, y = z.y + Math.sin(z.angle) * v / n;
      if (!over) [x, y] = tank.collideCircle(x, y, z.r);
      if (z.kind !== 'alien' && water.at(x, y) < z.r) break;   // only what floats gets over the river
      z.x = x;
      z.y = y;
    }
  }
  // the edge of the screen takes it along; if that is into a wall, back to the middle
  const [x0, y0, x1, y1] = coop.bounds(), m = z.r + 0.5, ex = clamp(z.x, x0 + m, x1 - m), ey = clamp(z.y, y0 + m, y1 - m);
  if (ex !== z.x || ey !== z.y) {
    const [x, y] = over ? [ex, ey] : tank.collideCircle(ex, ey, z.r);
    const lost = z.kind !== 'alien' && (Math.hypot(x - ex, y - ey) > 1 || water.at(x, y) < 0.5 || (!over && tank.at(x, y) < z.r - 0.3));
    [z.x, z.y] = lost ? coop.spawnSpot(0) : [x, y];
  }
  const moved = Math.min(1, Math.hypot(z.x - ox, z.y - oy));
  z.walk = (z.walk || 0) + moved * (z.kind === 'dino' ? 0.9 : 1.2);
  if (z.kind === 'dino') z.facing = z.angle;
  if (z.kind === 'spider') coop.climb(z, dt, ox, oy);
  if (z.kind === 'alien') coop.hover(z, dt, moved > 0);
  if (z.kind === 'snake') { z.wrap = Math.max(0, z.wrap - dt * 2); trailSnake(z); }
  if (r.edge.flat) r.edge.flat.material.uniforms.map.value = z.mesh.material.map;   // a zombie's steps
  const near = Math.max(0, z.bite - EVERY + 0.3) / 0.3;   // 1 as it strikes
  z.gape = near;
  if (z.arms != null) z.arms = near;
  if (pad && z.bite <= 0 && (pad.held.has('fire') || pad.pressed.has('fire') || pad.pressed.has('special'))) strike(coop, p, r);
}

function strike(coop, p, r) {
  const g = coop.game, z = r.z, by = p.tank || { player: p };
  let hit = false;
  z.bite = EVERY;
  for (const o of [...coop.zombies]) {
    if (o === z || o.dead || o.rider || o.under) continue;
    const dx = o.x - z.x, dy = o.y - z.y, d = Math.hypot(dx, dy) - z.r - o.r;
    if (d > REACH + (z.kind === 'dino' ? 1.5 : 0) || (d > 0.3 && Math.abs(wrap(Math.atan2(dy, dx) - z.angle)) > 1.1)) continue;
    g.damage(o, DAMAGE, by);
    hit = true;
  }
  const c = z.r + REACH * 0.6;
  g.burst(z.x + Math.cos(z.angle) * c, z.y + Math.sin(z.angle) * c, 10, p.color, 9, 0.3, 1.4);
  g.pad(p)?.rumble(hit ? 0.6 : 0.2, 0.3, 120);
  (hit ? sound.thud : sound.whoosh)();
  if (!hit || --z.hp > 0) return;
  free(r);   // worn out
  r.wait = BEAST_WAIT;
  coop.hurt(z, 99, null);
}
