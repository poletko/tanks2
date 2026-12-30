// Snowfall (`Snow`, game.snow; N or the button under the modes): flakes drift down around the camera and settle on
// everything but water: streets, squares, roofs, rubble, the tops of the walls. `level` (0 to 1) is how much lies
// where nobody has been; tanks, monsters and blasts push it aside, and new snow fills that in again while it falls.
// What was pushed aside is kept twice: finely in a texture on the GPU (`bare`, for looks) and in a coarse grid here,
// so the game can ask how much lies at a spot (`at`) and pick some up (`take`).
import * as THREE from '../vendor/three.module.js';

const KEY = 'tromostovje.snow';
const COVER_TIME = 70, MELT_TIME = 25;   // seconds from bare ground to full cover, and back once it is off
const REFILL = 45;                       // seconds of snowfall until a cleared spot is full again
const FLAKES = 2600, FLAKE = 0.0045;     // how many, and how big: share of the view
const FALL = 0.13, WIND = [0.035, 0.02]; // of the box of flakes per second
const BARE_N = 4096, STAMPS = 256;       // the texture's side in pixels; marks pressed into it per frame at most
const CELL = 2;                          // metres, the coarse grid
const PATCH = 1024;                      // metres the texture covers; a bigger map shares it, every PATCH metres the same marks (they fill in within REFILL)

// what the snowed-on materials share
const U = { snowLevel: { value: 0 }, snowBare: { value: null }, snowWater: { value: null },
            snowMap: { value: new THREE.Vector3(0, 0, 1024) } };   // the map's south-west corner and its size

const COVER = `
  uniform float snowLevel;
  uniform vec3 snowMap;
  uniform sampler2D snowBare, snowWater;
  varying vec3 vSnow;
  float snowHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float snowNoise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(snowHash(i), snowHash(i + vec2(1, 0)), f.x), mix(snowHash(i + vec2(0, 1)), snowHash(i + vec2(1, 1)), f.x), f.y);
  }
  vec3 snowOn(vec3 col, bool ground) {
    if (snowLevel <= 0.0) return col;
    vec2 p = vSnow.xy, uv = p / ${PATCH}.0;
    float bare = 0.0, edge = 0.0, land = 1.0;
    if (ground) {
      land = smoothstep(0.0, 0.7, (texture2D(snowWater, (p - snowMap.xy) / snowMap.z).r * 255.0 - 128.0) / 10.0);
      bare = texture2D(snowBare, uv).r;
      edge = texture2D(snowBare, uv + vec2(0.45, -0.89) * 0.55 / ${PATCH}.0).r - bare;   // the rims of tracks catch the sun
    }
    float depth = snowLevel * (1.0 - bare);
    // flakes first land here and there, then the patches grow together
    float n = snowNoise(p * 3.1) * 0.5 + snowNoise(p * 0.9) * 0.3 + snowNoise(p * 0.17) * 0.2;
    float cover = smoothstep(n - 0.16, n + 0.16, depth * 1.25 - 0.14) * land;
    float lum = dot(col, vec3(0.3, 0.55, 0.15));
    // white, bluish in the shade; what is under it shows through a little, so streets and ridges can be told apart
    vec3 white = mix(vec3(0.38, 0.47, 0.63), vec3(0.76, 0.81, 0.88), smoothstep(0.02, 0.42, lum));
    white *= 0.96 + 0.06 * snowNoise(p * 0.5) + edge * 0.3;
    return mix(col, white, cover * (ground ? 0.9 : 0.82));
  }`;

// let snow settle on a MeshBasicMaterial. ground: tracks and water show in it (not on roofs); photos: what colours it (city.js)
export function snowy(mat, ground = true, photos = null) {
  mat.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, U, photos?.uniforms);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vSnow;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvSnow = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\n' + COVER + (photos?.glsl() || ''))
      .replace('#include <map_fragment>', photos ? 'diffuseColor.rgb *= groundAt(vSnow.xy);' : '#include <map_fragment>')
      .replace('#include <opaque_fragment>', `outgoingLight = snowOn(outgoingLight, ${ground});\n#include <opaque_fragment>`);
  };
  mat.customProgramCacheKey = () => 'snow' + ground + !!photos;
  return mat;
}

// for the facade shader (facades.js), which draws a cap of snow along the top of a wall, and the wall-walk (castle.js)
export const SNOW_LEVEL = U.snowLevel;

const winter = () => [11, 0, 1].includes(new Date().getMonth());

export class Snow {
  constructor(game) {
    this.game = game;
    const S = this.size = game.map.size;
    this.on = this.stored();
    this.level = 0;
    this.fallen = 0;       // snow fallen so far, in full covers: how much a cleared cell has got since
    this.n = Math.ceil(S / CELL);
    this.low = new Float32Array(this.n * this.n).fill(1);      // what lay in a cell when last cleared
    this.since = new Float32Array(this.n * this.n).fill(-9);   // `fallen` then
    this.stamps = [];
    this.fade = 0;
    U.snowMap.value.set(game.map.x0, game.map.y0, S);
    U.snowWater.value = waterTexture(game.map.water);
    this.makeBare(Math.min(S, PATCH));
    this.makeFlakes(game.scene);
  }

  // ?snow=1 or 0, else as last time, else in winter
  stored() {
    const asked = new URLSearchParams(location.search).get('snow');
    if (asked != null) return asked !== '0';
    try {
      const last = localStorage.getItem(KEY);
      if (last != null) return last === '1';
    } catch (e) { /* storage blocked */ }
    return winter();
  }

  toggle(on = !this.on) {
    this.on = on;
    try {
      localStorage.setItem(KEY, on ? '1' : '0');
    } catch (e) { /* storage blocked: for this visit only */ }
  }

  // ------------------------------------------------------------------ for the game

  cell(x, y) {
    const c = Math.floor((x - this.game.map.x0) / CELL), r = Math.floor((y - this.game.map.y0) / CELL);
    return c < 0 || r < 0 || c >= this.n || r >= this.n ? -1 : r * this.n + c;
  }

  // how much snow lies at a spot, 0 to 1; none on water
  at(x, y) {
    const i = this.cell(x, y);
    if (i < 0 || this.game.map.water.at(x, y) < 0.3) return 0;
    return this.level * Math.min(1, Math.max(0, this.low[i] + (this.fallen - this.since[i])));
  }

  // pick up the snow within r metres (a snowball, for whoever throws them): true if there was enough of it
  take(x, y, r = 1.6, need = 0.3) {
    if (this.at(x, y) < need) return false;
    this.clear(x, y, r);
    return true;
  }

  // push the snow aside in a circle
  clear(x, y, r, much = 1) {
    if (this.level <= 0) return;
    this.stamp(x, y, 0, r * 2, r * 2, much, 1);
    for (let cy = y - r + CELL / 2; cy < y + r; cy += CELL) {
      for (let cx = x - r + CELL / 2; cx < x + r; cx += CELL) this.lower(cx, cy, 1 - much);
    }
  }

  // a tread's or a foot's mark: l metres along the angle, w across
  track(x, y, angle, l, w, much = 0.75) {
    if (this.level > 0) this.stamp(x, y, angle, l, w, much, 0);
  }

  lower(x, y, to) {
    const i = this.cell(x, y);
    if (i < 0) return;
    const now = Math.min(1, this.low[i] + (this.fallen - this.since[i]));
    this.low[i] = Math.min(now, to);
    this.since[i] = this.fallen;
  }

  stamp(...s) {
    if (this.stamps.length < STAMPS) this.stamps.push(s);
  }

  // ------------------------------------------------------------------ every frame

  update(dt) {
    this.level = Math.min(1, Math.max(0, this.level + (this.on ? dt / COVER_TIME : -dt / MELT_TIME)));
    this.wind = (this.wind || 0) + dt;
    if (this.on) {
      this.fallen += dt / REFILL;
      this.fade += dt / REFILL;
    }
    this.thick = Math.min(1, Math.max(0, (this.thick || 0) + (this.on ? dt / 4 : -dt / 3)));   // flakes in the air
    const h = this.game.horde;
    if (h && this.level > 0) for (const z of h.zombies) this.footprints(z);
  }

  footprints(z) {
    if (z.under || z.kind === 'alien' || z.flies || z.held || z.air) return;
    const [x, y] = z.snowed || [-99, -99], d = Math.hypot(z.x - x, z.y - y), r = Math.min(1.6, (z.r || 0.6) * 0.6);
    if (d < r * 1.5) return;
    if (d < 20) {
      const a = Math.atan2(z.y - y, z.x - x), side = (z.foot = -(z.foot || 1)) * r * 0.7;
      this.stamp(z.x - Math.sin(a) * side, z.y + Math.cos(a) * side, a, r * 1.8, r * 1.1, 0.7, 1);
    }
    z.snowed = [z.x, z.y];
  }

  // before the scene is drawn: press the new marks into the texture, and move the flakes with the wind and the camera
  draw(renderer, camera, [hw, hh], dt, hidden = false) {
    U.snowLevel.value = hidden ? 0 : this.level;
    this.pressMarks(renderer);
    const f = this.flakes, u = f.material.uniforms, H = camera.position.z, W = Math.max(hw, hh) * 2.3;
    f.visible = this.thick > 0 && !hidden;
    const p = this.camAt || [camera.position.x, camera.position.y], o = u.off.value;
    this.camAt = [camera.position.x, camera.position.y];
    // offsets in shares of the box, so a zoom doesn't throw the flakes about
    const gust = 1 + 0.6 * Math.sin((this.wind || 0) * 0.37);
    o.x = (o.x + WIND[0] * gust * dt - (this.camAt[0] - p[0]) / W) % 1;
    o.y = (o.y - WIND[1] * gust * dt - (this.camAt[1] - p[1]) / W) % 1;
    o.z = (o.z - FALL * dt) % 1;
    u.box.value.set(W, W, H * 0.92);
    u.eye.value.copy(camera.position);
    u.time.value = this.wind || 0;
    // heavier and lighter by turns
    u.share.value = this.thick * (0.65 + 0.35 * Math.sin((this.wind || 0) * 0.11));
    u.size.value = FLAKE * renderer.domElement.height * H;
  }

  pressMarks(renderer) {
    const step = 2 / 255, n = Math.min(this.stamps.length, STAMPS), bare = this.level <= 0;
    const refill = this.fade >= step;
    if (!n && !refill && !(bare && this.marked)) return;
    const was = renderer.getRenderTarget(), auto = renderer.autoClear;
    renderer.autoClear = false;
    renderer.setRenderTarget(this.bare);
    if (bare && this.marked) {
      this.marked = false;
      this.wipe(renderer);
    }
    if (refill) {
      this.filler.material.uniforms.v.value = step * Math.floor(this.fade / step);
      this.fade %= step;
      renderer.render(this.fillScene, this.top);
    }
    if (n) {
      const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 0, 1), look = this.press.geometry.attributes.look;
      this.stamps.forEach(([x, y, a, l, w, much, round], i) => {
        m.compose(new THREE.Vector3(x - Math.floor(x / PATCH) * PATCH, y - Math.floor(y / PATCH) * PATCH, 0), q.setFromAxisAngle(up, a), new THREE.Vector3(l, w, 1));
        this.press.setMatrixAt(i, m);
        look.setXY(i, much, round);
      });
      this.press.count = n;
      this.press.instanceMatrix.needsUpdate = look.needsUpdate = true;
      renderer.render(this.pressScene, this.top);
      this.stamps.length = 0;
      this.marked = true;
    }
    renderer.setRenderTarget(was);
    renderer.autoClear = auto;
  }

  wipe(renderer) {
    const c = renderer.getClearColor(new THREE.Color()), a = renderer.getClearAlpha();
    renderer.setClearColor(0x000000, 0);
    renderer.clear();
    renderer.setClearColor(c, a);
  }

  // ------------------------------------------------------------------ set up

  makeBare(S) {
    this.bare = new THREE.WebGLRenderTarget(BARE_N, BARE_N, { format: THREE.RedFormat, depthBuffer: false, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping });
    U.snowBare.value = this.bare.texture;
    this.top = new THREE.OrthographicCamera(0, S, S, 0, -1, 1);
    // marks: the deepest wins
    const geo = new THREE.PlaneGeometry(1, 1);
    geo.setAttribute('look', new THREE.InstancedBufferAttribute(new Float32Array(STAMPS * 2), 2));
    const vertexShader = `attribute vec2 look; varying vec2 vUv, vLook;
      void main() { vUv = uv; vLook = look; gl_Position = projectionMatrix * viewMatrix * instanceMatrix * vec4(position, 1.0); }`;
    this.press = new THREE.InstancedMesh(geo, new THREE.ShaderMaterial({
      vertexShader,
      fragmentShader: `varying vec2 vUv, vLook;
        void main() {
          vec2 p = abs(vUv - 0.5) * 2.0;
          float k = vLook.y > 0.5 ? 1.0 - smoothstep(0.55, 1.0, length(p)) : 1.0 - smoothstep(0.7, 1.0, p.y);
          gl_FragColor = vec4(vec3(k * vLook.x), 1.0);
        }`,
      depthTest: false, depthWrite: false, blending: THREE.CustomBlending, blendEquation: THREE.MaxEquation,
      blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor }), STAMPS);
    this.press.frustumCulled = false;
    this.pressScene = new THREE.Scene();
    this.pressScene.add(this.press);
    // new snow: a little off everywhere
    this.filler = new THREE.Mesh(new THREE.PlaneGeometry(S, S), new THREE.ShaderMaterial({
      uniforms: { v: { value: 0 } },
      vertexShader: 'void main() { gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'uniform float v; void main() { gl_FragColor = vec4(vec3(v), 0.0); }',
      depthTest: false, depthWrite: false, blending: THREE.CustomBlending, blendEquation: THREE.ReverseSubtractEquation,
      blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor }));
    this.filler.position.set(S / 2, S / 2, 0);
    this.fillScene = new THREE.Scene();
    this.fillScene.add(this.filler);
  }

  // points in a box round the camera, wrapped: what leaves on one side comes in on the other
  makeFlakes(scene) {
    const seed = new Float32Array(FLAKES * 3), kind = new Float32Array(FLAKES);
    for (let i = 0; i < seed.length; i++) seed[i] = Math.random();
    for (let i = 0; i < FLAKES; i++) kind[i] = Math.random();
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(seed, 3));
    geo.setAttribute('kind', new THREE.BufferAttribute(kind, 1));
    this.flakes = new THREE.Points(geo, new THREE.ShaderMaterial({
      uniforms: { off: { value: new THREE.Vector3() }, box: { value: new THREE.Vector3(1, 1, 1) }, eye: { value: new THREE.Vector3() },
                  time: { value: 0 }, share: { value: 0 }, size: { value: 1 } },
      vertexShader: `
        attribute float kind;
        uniform vec3 off, box, eye;
        uniform float time, share, size;
        varying float vA;
        void main() {
          vec3 q = fract(position + off);
          vec3 p = vec3((q.xy - 0.5) * box.xy + eye.xy, q.z * box.z);
          p.xy += vec2(sin(time * (0.7 + kind) + kind * 40.0), cos(time * (0.5 + kind) + kind * 70.0)) * box.x * 0.008;
          gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
          gl_PointSize = clamp(size * (0.6 + 0.8 * kind) / (eye.z - p.z), 1.5, 26.0);
          // gone as it lands, and before it gets into the camera's face; only a share of them when it snows lightly
          vA = smoothstep(0.0, 0.06, q.z) * (1.0 - smoothstep(0.75, 0.95, q.z)) * step(fract(kind * 7.31), share);
          if (vA <= 0.0) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        }`,
      fragmentShader: `
        varying float vA;
        void main() {
          float d = length(gl_PointCoord - 0.5) * 2.0;
          gl_FragColor = vec4(1.0, 1.0, 1.0, (1.0 - smoothstep(0.35, 1.0, d)) * vA * 0.85);
        }`,
      transparent: true, depthWrite: false }));
    this.flakes.frustumCulled = false;
    this.flakes.renderOrder = 11;
    scene.add(this.flakes);
  }
}

// metres to the water as one channel, 128 + 10 * metres as in collision.png, at half its resolution
function waterTexture(field) {
  const n = field.n >> 1, data = new Uint8Array(n * n);
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      const i = r * 2 * field.n + c * 2, s = field.sdf;
      data[r * n + c] = Math.max(0, Math.min(255, Math.round((s[i] + s[i + 1] + s[i + field.n] + s[i + field.n + 1]) * 2.5 / field.scale) + 128));
    }
  }
  const tex = new THREE.DataTexture(data, n, n, THREE.RedFormat, THREE.UnsignedByteType);
  tex.minFilter = tex.magFilter = THREE.LinearFilter;
  tex.unpackAlignment = 1;
  tex.needsUpdate = true;
  return tex;
}
