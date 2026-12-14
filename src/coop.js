// Co-op: the tanks team up against zombies. The camera leads them slowly along a route through the streets (a race
// track's loop, again and again) at a close zoom, so there is room to take a side street. Zombies trickle in one at a
// time, ahead of the camera and behind it. The screen edge holds tanks in; a tank the edge pushes into a wall (left
// behind in a dead end) is crushed. A tank that is destroyed or crushed is out until the game ends; the game ends
// when every tank is out. Shells and weapons don't hurt other tanks here.
import * as THREE from '../vendor/three.module.js';
import { sound } from './audio.js';
import { Z } from './world.js';

export const COOP_VIEW = 105;     // shorter screen side in metres: close enough to see tanks, far enough for side streets
export const COOP_HP = 5;
const SPEED_START = 3.5;          // camera speed along the route, m/s (tanks drive 24)
const SPEED_MAX = 7;
const SPEED_GROW = 0.012;         // m/s gained per second
const SMOOTH = 25;                // metres of route averaged for the camera, so it rounds corners
const SPAWN_START = 2.4;          // seconds between zombies at the start ...
const SPAWN_MIN = 0.7;            // ... down to this
const SPAWN_RAMP = 240;           // seconds to get there
const SPAWN_AHEAD = 0.6;          // share of zombies coming from the front
const MAX_ZOMBIES = 40;
const ZOMBIE_R = 0.9;
const ZOMBIE_SIZE = 3.0;
const ZOMBIE_SPEED = 6;           // m/s; some are faster
const ZOMBIE_HP = 3;
const ZOMBIE_BITE = 1.0;          // seconds between bites
const SLOW_TIME = 1.2;            // a hit slows a zombie to half speed
const CRUSH = 1.0;                // metres a tank may be pushed past the screen edge before it counts as crushed
const LAYER = 6;

const rand = (a, b) => a + Math.random() * (b - a);

// what's left of a zombie: a dark red blotch
export function splatTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  for (let i = 0; i < 9; i++) {
    const a = Math.random() * 6.3, r = i ? 8 + Math.random() * 16 : 0, s = i ? 4 + Math.random() * 6 : 14;
    g.fillStyle = `rgba(${90 + Math.random() * 40}, 10, 12, 0.85)`;
    g.beginPath();
    g.arc(32 + Math.cos(a) * r, 32 + Math.sin(a) * r, s, 0, Math.PI * 2);
    g.fill();
  }
  return new THREE.CanvasTexture(c);
}

// top-down zombie, facing +x: shoulders in a ragged shirt, arms reaching forward, a green head; dark outlines so
// it reads against the orthophoto
function zombieTextures() {
  const shirts = ['#7a3b8f', '#a8452f', '#3f69a8', '#a88a2f', '#2f8a7a'];
  return shirts.map(shirt => [0, 1].map(frame => {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d');
    const skin = '#93e05a', line = '#16200f';
    const sway = frame ? 5 : -5;
    g.lineCap = 'round';
    for (const [side, dx] of [[-1, sway], [1, -sway]]) {   // arms: outline, then skin
      for (const [w, col] of [[11, line], [7, skin]]) {
        g.strokeStyle = col;
        g.lineWidth = w;
        g.beginPath();
        g.moveTo(28, 32 + side * 14);
        g.lineTo(54 + dx, 32 + side * 11);
        g.stroke();
      }
    }
    g.lineWidth = 3;
    g.strokeStyle = line;
    g.fillStyle = shirt;   // shoulders
    g.beginPath();
    g.ellipse(26, 32, 12, 20, 0, 0, Math.PI * 2);
    g.fill();
    g.stroke();
    g.fillStyle = 'rgba(0,0,0,0.35)';   // tears in the shirt
    g.fillRect(19, 18, 4, 7);
    g.fillRect(22, 42, 6, 4);
    g.fillStyle = skin;   // head
    g.beginPath();
    g.arc(32, 32, 10, 0, Math.PI * 2);
    g.fill();
    g.stroke();
    g.fillStyle = '#d0201a';   // eyes, looking ahead
    g.fillRect(37, 27, 3, 3);
    g.fillRect(37, 34, 3, 3);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }));
}

export class Coop {
  constructor(game) {
    this.game = game;
    this.state = 'lobby';     // 'lobby' | 'play' | 'over'
    this.zombies = [];
    this.outPads = new Set();   // controllers of players out of this game who left (they rejoin out)
    this.textures = zombieTextures();
    this.reset();
  }

  get route() { return this.game.race.track; }

  reset() {
    for (const z of this.zombies) this.game.scene.remove(z.mesh);
    this.zombies = [];
    this.d = 0;               // metres along the route
    this.speed = SPEED_START;
    this.clock = 0;
    this.spawnTimer = 3;
    this.kills = 0;
    this.spawned = 0;
    this.crushed = 0;
    this.outPads = new Set();
  }

  // a point on the route, d metres along it (wrapping around the loop)
  at(d) {
    const r = this.route, L = r.n * r.step;
    const i = Math.floor((((d % L) + L) % L) / r.step);
    return r.pts[i];
  }

  // camera centre: the route averaged over SMOOTH metres around d
  centre(d = this.d) {
    let x = 0, y = 0, n = 0;
    for (let k = -SMOOTH; k <= SMOOTH; k += 2.5) {
      const p = this.at(d + k);
      x += p[0];
      y += p[1];
      n++;
    }
    return [x / n, y / n];
  }

  // back to the start of the route: everyone in again, on the grid behind the start line
  enter() {
    this.reset();
    this.state = 'lobby';
    const g = this.game;
    g.players.forEach((p, k) => {
      if (p.tank) p.tank.remove(g.scene);
      p.out = false;
      p.respawn = 0;
      p.score = 0;
      p.tank = g.newTank(p, ...g.race.gridSpot(k, (x, y) => g.map.tank.at(x, y)), COOP_HP);
    });
  }

  start() {
    if (!this.game.players.length) return;
    this.enter();
    this.state = 'play';
    sound.join();
  }

  // a joining player: next to the others, in the middle of the screen
  spawnSpot(k) {
    const g = this.game;
    if (this.state === 'lobby') return g.race.gridSpot(k, (x, y) => g.map.tank.at(x, y));
    const [cx, cy] = this.centre();
    for (let r = 0; r < 60; r += 2) {
      for (let a = 0; a < 6.3; a += 0.4) {
        const x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r;
        if (g.map.tank.at(x, y) > 2 && g.map.water.at(x, y) > 2 && g.reachable(x, y)) return [x, y, 0];
      }
    }
    return [cx, cy, 0];
  }

  // the screen in metres (the camera stops at the map's edge, so this can differ from centre(); and it zooms in
  // to COOP_VIEW over a moment after switching modes)
  bounds() {
    const g = this.game, [hw, hh] = g.halfView(Math.max(COOP_VIEW, g.cam.view));
    return [g.cam.x - hw, g.cam.y - hh, g.cam.x + hw, g.cam.y + hh];
  }

  update(dt) {
    const g = this.game;
    if (this.state === 'lobby') return;
    this.updateZombies(dt);
    if (this.state !== 'play') return;
    this.clock += dt;
    this.speed = Math.min(SPEED_MAX, this.speed + SPEED_GROW * dt);
    this.d += this.speed * dt;
    this.spawnTimer -= dt;
    if (this.spawnTimer <= 0) {
      const k = Math.min(1, this.clock / SPAWN_RAMP);
      this.spawnTimer = SPAWN_START + (SPAWN_MIN - SPAWN_START) * k;
      if (this.zombies.length < MAX_ZOMBIES) this.spawn();
    }
    if (g.players.length && g.players.every(p => p.out)) {
      this.state = 'over';
      sound.collapse();
    }
  }

  // the screen edge holds tanks in; one it pushes into a wall is crushed (call after tanks move)
  holdTanks() {
    const g = this.game, [x0, y0, x1, y1] = this.bounds(), m = g.tankR + 0.5;
    for (const p of g.players) {
      const t = p.tank;
      if (!t || !t.alive || t.sinking) continue;
      const cx = Math.min(Math.max(t.x, x0 + m), x1 - m), cy = Math.min(Math.max(t.y, y0 + m), y1 - m);
      if (cx === t.x && cy === t.y) continue;
      const [nx, ny] = g.map.tank.collideCircle(cx, cy, g.tankR);
      // the wall pushed it back out past the edge: left behind in a dead end
      const out = Math.max(x0 + m - nx, nx - (x1 - m), y0 + m - ny, ny - (y1 - m));
      if (this.state === 'play' && (out > CRUSH || g.map.tank.at(nx, ny) < g.tankR - 0.3)) {
        this.crushed++;
        p.label = { text: 'UJET!', time: g.time };
        g.killTank(t);
      } else {
        t.x = nx;
        t.y = ny;
        if (g.map.water.at(nx, ny) < -0.2) g.fallIn(t);   // pushed off the bank
      }
    }
  }

  // one zombie just off screen, ahead of the camera or behind it, on open ground near the route
  spawn() {
    const g = this.game, [hw, hh] = g.halfView(COOP_VIEW), reach = Math.hypot(hw, hh) + 6;
    const [bx0, by0, bx1, by1] = this.bounds();
    const ahead = Math.random() < SPAWN_AHEAD;
    for (const side of ahead ? [1, -1] : [-1, 1]) {
      for (let tries = 0; tries < 30; tries++) {
        const [rx, ry] = this.at(this.d + side * (reach + rand(0, 25)));
        const a = rand(0, 6.3), r = rand(0, 14), x = rx + Math.cos(a) * r, y = ry + Math.sin(a) * r;
        const offscreen = x < bx0 - 2 || x > bx1 + 2 || y < by0 - 2 || y > by1 + 2;
        if (!offscreen || g.map.tank.at(x, y) < 1.5 || g.map.water.at(x, y) < 2 || !g.reachable(x, y)) continue;
        this.addZombie(x, y);
        return true;
      }
    }
    return false;
  }

  addZombie(x, y) {
    const look = this.textures[Math.floor(Math.random() * this.textures.length)];
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(ZOMBIE_SIZE, ZOMBIE_SIZE),
                                new THREE.MeshBasicMaterial({ map: look[0], transparent: true, depthWrite: false }));
    mesh.renderOrder = LAYER;
    mesh.position.set(x, y, Z.body);
    this.game.scene.add(mesh);
    const fast = Math.random() < 0.2;
    const z = { x, y, r: ZOMBIE_R, angle: 0, hp: ZOMBIE_HP, speed: ZOMBIE_SPEED * (fast ? 1.45 : rand(0.85, 1.1)),
                bite: 0, slow: 0, flash: 0, walk: Math.random(), stuck: 0, detour: 0, look, mesh };
    this.zombies.push(z);
    this.spawned++;
    if (Math.random() < 0.3) sound.groan();
    return z;
  }

  updateZombies(dt) {
    const g = this.game, tanks = g.targets().filter(o => o.player), [cx, cy] = this.centre();
    const [hw, hh] = g.halfView(COOP_VIEW), far = Math.hypot(hw, hh) * 2.2;
    for (const z of this.zombies) {
      z.bite -= dt;
      z.slow -= dt;
      z.flash -= dt;
      if (Math.hypot(z.x - cx, z.y - cy) > far) {   // left far behind: gone
        z.dead = true;
        continue;
      }
      let target = null, best = 1e9;
      for (const t of tanks) {
        const d = Math.hypot(t.x - z.x, t.y - z.y);
        if (d < best) { best = d; target = t; }
      }
      if (!target) continue;
      if (best < z.r + target.r + 0.25) {   // biting
        if (z.bite <= 0) {
          z.bite = ZOMBIE_BITE;
          g.hitTank(target, null, 1);
          sound.splatSmall();
        }
        continue;
      }
      let a = Math.atan2(target.y - z.y, target.x - z.x);
      if (z.detour > 0) {   // stuck on a wall: sidestep for a moment
        z.detour -= dt;
        a += z.detourSide * 1.2;
      }
      const v = z.speed * (z.slow > 0 ? 0.5 : 1) * dt, ox = z.x, oy = z.y;
      const nx = z.x + Math.cos(a) * v, ny = z.y + Math.sin(a) * v;
      if (g.map.water.at(nx, ny) > z.r) [z.x, z.y] = g.map.tank.collideCircle(nx, ny, z.r);
      const moved = Math.hypot(z.x - ox, z.y - oy);
      z.stuck = moved < v * 0.3 ? z.stuck + dt : 0;
      if (z.stuck > 0.6 && z.detour <= 0) {
        z.detour = rand(0.8, 1.6);
        z.detourSide = Math.random() < 0.5 ? -1 : 1;
        z.stuck = 0;
      }
      z.angle = a;
      z.walk += moved * 0.6;
    }
    // keep zombies from piling into one spot
    const zs = this.zombies;
    for (let i = 0; i < zs.length; i++) {
      for (let j = i + 1; j < zs.length; j++) {
        const a = zs[i], b = zs[j], dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy);
        if (d > 0 && d < a.r + b.r) {
          const push = (a.r + b.r - d) / 2, ux = dx / d, uy = dy / d;
          a.x -= ux * push; a.y -= uy * push;
          b.x += ux * push; b.y += uy * push;
        }
      }
    }
    for (const z of zs.filter(z => z.dead)) g.scene.remove(z.mesh);
    this.zombies = zs.filter(z => !z.dead);
    for (const z of this.zombies) {
      z.mesh.position.set(z.x, z.y, Z.body);
      z.mesh.rotation.z = z.angle;
      z.mesh.material.map = z.look[Math.floor(z.walk) % 2];
      z.mesh.material.color.setRGB(z.flash > 0 ? 3 : 1, z.flash > 0 ? 3 : 1, z.flash > 0 ? 3 : 1);
    }
  }

  // a shell or weapon hit; by: the tank that fired (gets the kill)
  hurt(z, dmg, by) {
    if (z.dead) return;
    const g = this.game;
    z.hp -= dmg;
    z.flash = 0.08;
    z.slow = SLOW_TIME;
    g.burst(z.x, z.y, 6, [150, 30, 30], 8, 0.3, 1);
    if (z.hp > 0) return;
    z.dead = true;
    this.kills++;
    if (by && by.player) by.player.score++;
    g.burst(z.x, z.y, 18, [140, 20, 20], 10, 0.5, 1.6);
    g.burst(z.x, z.y, 8, [120, 160, 90], 6, 0.4, 1.2);
    g.splats.add(z.x, z.y, rand(0, 6.3), 3.4, 3.4);
    sound.splat();
  }

  // a shell at (x, y): the zombie it hits, if any
  zombieAt(x, y, r) {
    return this.zombies.find(z => !z.dead && Math.hypot(z.x - x, z.y - y) < z.r + r);
  }

  leave() {
    this.reset();
    this.state = 'lobby';
  }
}
