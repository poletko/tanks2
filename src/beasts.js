// Four more monsters for co-op and castle defence (coop.js keeps them in its list; castle.js brings them in its waves):
//   mosquito: flies at a tank, settles on its turret and drinks a hit point every few seconds. The tank itself can't hurt it there,
//             only a teammate can (`Game.foe`), so it comes only while two tanks are left and flies off when one is alone
//   yeti:     picks up zombies near it and throws them at the tanks; with none about it pounds with its fists
//   snake:    creeps up to a tank and winds round it: the tank can't move (`t.bound`) and is squeezed, but whatever it fires hits the snake
//   beetle:   a dung beetle pushing its ball; lets it roll at a tank, which is dirty for a while (`t.dirt`): it turns slower and shoots
//             less straight (game.js). Then it rolls itself a new one
// `BEASTS[kind]`: { make(c, x, y), update(c, z, dt, target, dist, tanks), draw(c, z), release(c, z), die(c, z) }; c: the Coop or Castle.
import { sound } from './audio.js';
import { Z } from './world.js';
import { MosquitoRig, YetiRig, SnakeRig, BeetleRig, DungRig, SNAKE_SEGS, SNAKE_GAP } from './beastrigs.js';

const MOSQUITO_R = 1.1, MOSQUITO_HP = 2, MOSQUITO_SPEED = 11, MOSQUITO_HOVER = 4.5;
const SIP = 3, SIPS_FULL = 4;     // seconds from one hit point to the next, and how many fill it
const ROOF = 1.75;                // metres up to a tank's turret, where it sits
const AWAY = 2;                   // seconds it takes to fly off
const YETI_R = 1.9, YETI_HP = 12, YETI_SPEED = 6.5;
const YETI_RANGE = 45;            // it throws at tanks this near ...
const YETI_REACH = 18, YETI_CHASE = 4;   // ... zombies it finds within this, going after one for so many seconds at most
const YETI_LIFT = 0.8, YETI_COOL = 3.2, YETI_DAMAGE = 2, YETI_POUND = 1.7;
const THROW_SPEED = 25, THROW_HIT = 1.6, THROW_DAMAGE = 1, DAZED = 1;   // HIT: metres beside a tank that still hit it
const SNAKE_R = 0.9, SNAKE_HP = 9, SNAKE_SPEED = 9, SNAKE_REACH = 1.6;
const SQUEEZE = 2, SNAKE_COOL = 3, WRAP_TIME = 0.6, COIL_R = 1.95, COIL_GAP = 0.42;
const BEETLE_R = 1.5, BEETLE_HP = 8, BEETLE_SPEED = 5.5, BEETLE_BITE = 1.6;
const BALL_R = 1.25, BALL_GROW = 0.13;   // metres of radius a second
const BALL_SPEED = 18, BALL_LIFE = 2.6, BALL_SEE = 30;
export const DIRT_TIME = 10;      // seconds a tank stays dirty

const rand = (a, b) => a + Math.random() * (b - a);
const angleDiff = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a));
const turn = (z, want, step) => { z.angle += Math.max(-step, Math.min(step, angleDiff(z.angle, want))); };
const heap = (c, x, y) => c.game.destruction.heightAt(x, y);
const note = (g, t, text) => { t.player.label = { text, time: g.time }; };

// the tanks still in the game
export const crew = g => g.players.filter(p => !p.out && p.tank?.alive).length;
// somebody has this tank already: a bad Santa, an alien or a snake
export const busy = (c, t) => !!t.carried || !!t.bound || c.zombies.some(o => o.kind === 'alien' && o.prey === t);

// ---- mosquito

function updateMosquito(c, z, dt, tanks) {
  const g = c.game;
  if (z.away || crew(g) < 2) {   // nobody left who could help: off it goes
    z.host = null;
    z.away = (z.away || 0) + dt;
    z.z += 14 * dt;
    z.x += Math.cos(z.angle) * 12 * dt;
    z.y += Math.sin(z.angle) * 12 * dt;
    if (z.away > AWAY) z.dead = true;
    return;
  }
  const t = z.host;
  if (t && (!t.alive || t.sinking || t.housed)) z.host = null;
  if (z.host) {
    z.x = t.x;
    z.y = t.y;
    z.angle = t.turret + Math.PI;   // over the turret, looking back
    z.z = (t.z || 0) + (t.lift || 0) + (t.z ? 0 : heap(c, t.x, t.y)) + ROOF;
    z.sits = Math.min(1, z.sits + dt * 4);
    if ((z.sip -= dt) > 0) return;
    z.sip = SIP;
    const hp = t.hp;
    g.hitTank(t, z, 1);
    if (t.hp < hp) z.full = Math.min(1, z.full + 1 / SIPS_FULL);
    sound.sip();
    return;
  }
  z.sits = Math.max(0, z.sits - dt * 4);
  // the nearest tank that has none on it yet
  let best = null, far = Infinity;
  for (const o of tanks) {
    const d = Math.hypot(o.x - z.x, o.y - z.y);
    if (d < far && !o.housed && !c.zombies.some(q => q !== z && !q.dead && q.host === o)) { far = d; best = o; }
  }
  z.hum -= dt;
  if (z.hum <= 0 && far < 40) { z.hum = rand(1.6, 2.6); sound.buzz(); }
  const floor = Math.max(c.groundAt(z.x, z.y), best && far < 8 ? 0 : 1);
  const want = best && far < 9 ? Math.max(floor + 1.5, (best.z || 0) + ROOF + far * 0.35) : floor + MOSQUITO_HOVER;
  z.z += (want - z.z) * Math.min(1, dt * 3.5);
  if (!best) return;
  turn(z, Math.atan2(best.y - z.y, best.x - z.x) + 0.5 * Math.sin(c.clock * 5 + z.phase) * Math.min(1, far / 12), 6 * dt);
  const v = Math.min(far, MOSQUITO_SPEED * (z.slow > 0 ? 0.5 : 1) * dt);
  z.x += Math.cos(z.angle) * v;
  z.y += Math.sin(z.angle) * v;
  if (far < 1.2) {
    z.host = best;
    z.sip = SIP * 0.7;
    note(g, best, 'KOMAR!');
    sound.sip();
  }
}

// ---- yeti

const free = o => o.kind === 'zombie' && !o.dead && !o.rider && !o.held && !o.air && !o.falling && !(o.stop > 0) && !(o.taunt > 0);

function updateYeti(c, z, dt, target, dist) {
  const g = c.game, ease = (want, rate) => { z.arms += (want - z.arms) * Math.min(1, dt * rate); };
  z.cool -= dt;
  z.timer -= dt;
  // at whom: the nearest tank in range, up on the castle's walls too
  let aim = null, far = YETI_RANGE;
  for (const p of g.players) {
    const t = p.tank;
    if (!t || !t.alive || t.sinking || t.housed) continue;
    const d = Math.hypot(t.x - z.x, t.y - z.y);
    if (d < far) { far = d; aim = t; }
  }
  if (z.prey) {
    const o = z.prey;
    if (o.dead || !aim) return releaseYeti(c, z);
    ease(1, 6);
    turn(z, Math.atan2(aim.y - z.y, aim.x - z.x), 5 * dt);
    if (z.timer <= 0) throwZombie(c, z, aim, far);
    return;
  }
  ease(z.bite > YETI_POUND - 0.3 ? -0.35 : 0, 10);
  const close = dist < z.r + target.r + 0.5;
  if (!close && aim && z.cool <= 0) {
    let o = z.want;
    if (!o || !free(o) || z.timer <= 0) {
      o = null;
      let best = YETI_REACH;
      for (const q of c.zombies) {
        const d = Math.hypot(q.x - z.x, q.y - z.y);
        if (free(q) && !c.zombies.some(y => y !== z && y.want === q) && d < best) { best = d; o = q; }
      }
      z.want = o;
      z.timer = YETI_CHASE;
    }
    if (o && Math.hypot(o.x - z.x, o.y - z.y) < z.r + o.r + 0.6) {
      z.prey = o;
      z.want = null;
      z.timer = YETI_LIFT;
      o.held = z;
      o.lift = 0;
      sound.yeti();
      return;
    }
    if (o) return c.walk(z, dt, { x: o.x, y: o.y, r: 1 });
  }
  if (!close) return c.walk(z, dt, target);
  turn(z, Math.atan2(target.y - z.y, target.x - z.x), 4 * dt);
  if (z.bite > 0) return;
  z.bite = YETI_POUND;
  z.arms = 1;
  c.biteTarget(z, target, YETI_DAMAGE);
  sound.thud();
}

function throwZombie(c, z, t, far) {
  const o = z.prey, [hx, hy, hz] = z.fists, dur = Math.max(0.45, far / THROW_SPEED), lead = (t.speedNow || 0) * dur * 0.6;
  const x1 = t.x + Math.cos(t.way) * lead, y1 = t.y + Math.sin(t.way) * lead;
  o.held = null;
  o.air = { x0: hx, y0: hy, z0: hz, x1, y1, z1: t.z || 0, u: 0, dur, arc: 3 + far * 0.14, by: z };
  o.mark = c.glowSprite(4.5, (t.z || 0) + Z.scorch + 0.03);
  o.mark.position.set(x1, y1, (t.z || 0) + (t.z ? 0 : heap(c, x1, y1)) + Z.scorch + 0.03);
  z.prey = null;
  z.cool = YETI_COOL * rand(0.8, 1.2);
  z.arms = -0.2;
  sound.whoosh();
  sound.groan();
}

function releaseYeti(c, z) {
  const o = z.prey;
  z.prey = z.want = null;
  if (o && o.held === z) dropZombie(o);
}

const dropZombie = o => {
  o.held = null;
  o.air = { x0: o.x, y0: o.y, z0: o.lift || 0, x1: o.x, y1: o.y, z1: 0, u: 0, dur: 0.35, arc: 0, by: null };
};

// a zombie in a yeti's hands or thrown by it; true while it is
export function aloft(c, o, dt) {
  const g = c.game;
  if (o.held) {
    const y = o.held;
    if (y.dead || y.prey !== o) dropZombie(o);
    else {
      const [hx, hy, hz] = y.fists, k = Math.min(1, dt * 14);
      o.x += (hx - o.x) * k;
      o.y += (hy - o.y) * k;
      o.lift += (hz + 0.3 - o.lift) * k;
      o.angle = y.angle + Math.PI / 2;
      o.walk += dt * 14;   // kicking
      return true;
    }
  }
  const a = o.air;
  if (!a) return false;
  a.u = Math.min(1, a.u + dt / a.dur);
  const u = a.u;
  o.x = a.x0 + (a.x1 - a.x0) * u;
  o.y = a.y0 + (a.y1 - a.y0) * u;
  o.lift = a.z0 + (a.z1 - a.z0) * u + a.arc * Math.sin(Math.PI * u);
  if (a.arc) o.angle += 13 * dt;
  if (u < 1) return true;
  o.air = null;
  o.lift = 0;
  if (o.mark) { g.scene.remove(o.mark); o.mark = null; }
  if (!a.arc) return true;
  let hit = false;
  for (const t of g.targets()) {
    if (!t.player || Math.abs((t.z || 0) - a.z1) > 2 || Math.hypot(t.x - o.x, t.y - o.y) > t.r + THROW_HIT) continue;
    g.hitTank(t, a.by, THROW_DAMAGE);
    hit = true;
  }
  if (hit || a.z1 > 0 || g.map.tank.at(o.x, o.y) < 0.4 || g.map.water.at(o.x, o.y) < 0.5) {   // that was the end of it
    o.dead = true;
    g.burst(o.x, o.y, 18, [140, 20, 20], 10, 0.5, 1.6);
    g.splats.add(o.x, o.y, rand(0, 6.3), 3.4, 3.4);
    sound.splat();
  } else {
    o.stop = DAZED;
    g.burst(o.x, o.y, 8, [150, 130, 100], 6, 0.4, 1.5);
    sound.thud();
  }
  return true;
}

// ---- snake

function updateSnake(c, z, dt, target, dist) {
  const g = c.game, t = z.prey;
  z.cool -= dt;
  if (t) {
    if (!t.alive || t.sinking || t.carried || t.housed) return releaseSnake(c, z);
    z.x = t.x;
    z.y = t.y;
    z.angle += 0.5 * dt;   // tightening
    z.wrap = Math.min(1, z.wrap + dt / WRAP_TIME);
    z.squeeze -= dt;
    if (z.squeeze > 0) return;
    z.squeeze = SQUEEZE;
    g.hitTank(t, z, 1);
    sound.hiss();
    return;
  }
  z.wrap = Math.max(0, z.wrap - dt / WRAP_TIME);
  const reach = z.r + target.r;
  if (target.player && dist < reach + SNAKE_REACH && z.cool <= 0 && !(target.z > 0) && !target.housed && !busy(c, target)) {
    z.prey = target;
    target.bound = z;
    z.squeeze = SQUEEZE * 0.75;
    note(g, target, 'KAČA!');
    sound.hiss();
    return;
  }
  if (dist < reach + 0.3) {   // a wall or a tower, or a tank somebody else holds
    if (z.bite > 0) return;
    z.bite = 1.2;
    c.biteTarget(z, target);
    sound.splatSmall();
    return;
  }
  c.walk(z, dt, target);
  trailSnake(z);
}

// the way its head came, for its body to follow
export function trailSnake(z) {
  const [px, py] = z.path[0], d = Math.hypot(z.x - px, z.y - py);
  if (d > 12) z.path = [[z.x, z.y]];   // put elsewhere
  else if (d > 0.3) {
    z.path.unshift([z.x, z.y]);
    if (z.path.length > SNAKE_SEGS * SNAKE_GAP / 0.3 + 6) z.path.pop();
  }
}

function releaseSnake(c, z) {
  if (z.prey?.bound === z) z.prey.bound = null;
  z.prey = null;
  z.cool = SNAKE_COOL;
}

// where its body lies: along the way its head came, swaying, or in a coil round the tank
function snakeLine(c, z) {
  const line = [];
  let k = 0, [ax, ay] = [z.x, z.y], left = 0, pts = z.path;
  const bare = !c.game.destruction.rubble.size;
  for (let i = 0; i < SNAKE_SEGS; i++) {
    let need = SNAKE_GAP * (i ? 1 : 1.3), [x, y] = [ax, ay];
    while (k < pts.length) {
      const dx = pts[k][0] - x, dy = pts[k][1] - y, d = Math.hypot(dx, dy);
      if (d >= need) { x += dx / d * need; y += dy / d * need; need = 0; break; }
      need -= d;
      [x, y] = pts[k++];
    }
    if (need > 0) {   // longer than the way it has come: straight back
      const a = line.length > 1 ? Math.atan2(line[i - 1].ay - line[i - 2].ay, line[i - 1].ax - line[i - 2].ax) : z.angle + Math.PI;
      x += Math.cos(a) * need;
      y += Math.sin(a) * need;
    }
    const way = Math.atan2(ay - y, ax - x), sway = 0.55 * Math.sin(i * 0.42 - z.walk * 0.9) * Math.min(1, i / 6);
    let px = x - Math.sin(way) * sway, py = y + Math.cos(way) * sway, pz = 0.5 - 0.3 * i / SNAKE_SEGS;
    if (!bare) pz += heap(c, px, py);
    if (z.wrap > 0) {
      const w = z.wrap * z.wrap * (3 - 2 * z.wrap), a = z.angle - (i + 2) * COIL_GAP / COIL_R, u = i / SNAKE_SEGS;
      const r = COIL_R * (1 + 0.04 * Math.sin(c.clock * 7 + i * 0.4)), up = 1.9 - 1.5 * u + heap(c, z.x, z.y);
      px += (z.x + Math.cos(a) * r - px) * w;
      py += (z.y + Math.sin(a) * r - py) * w;
      pz += (up - pz) * w;
    }
    const seg = [px, py, pz];
    seg.ax = x;
    seg.ay = y;
    line.push(seg);
    [ax, ay] = [x, y];
  }
  return line;
}

// ---- dung beetle

function updateBeetle(c, z, dt, target, dist) {
  const g = c.game, full = z.size >= BALL_R, to = Math.atan2(target.y - z.y, target.x - z.x);
  z.size = Math.min(BALL_R, z.size + BALL_GROW * dt);
  const prey = target.player && !(target.z > 0), wall = target.wall || target.tower;
  if (full && (prey || wall) && dist < (wall ? 14 : BALL_SEE)) {
    const lead = prey ? (target.speedNow || 0) * dist / BALL_SPEED * 0.6 : 0;
    const ax = target.x + Math.cos(target.way || 0) * lead, ay = target.y + Math.sin(target.way || 0) * lead, want = Math.atan2(ay - z.y, ax - z.x);
    if (dist < 5 || c.clearRun(z, target)) {
      turn(z, want, 3 * dt);
      if (Math.abs(angleDiff(z.angle, want)) < 0.12) {   // there it goes
        const d = BEETLE_R + z.size * 0.8;
        c.balls.push({ x: z.x + Math.cos(z.angle) * d, y: z.y + Math.sin(z.angle) * d, a: z.angle, r: z.size, life: BALL_LIFE, rig: new DungRig(g.scene) });
        z.size = 0.15;
        sound.roll();
      }
      return;
    }
  }
  if (dist > z.r + target.r + 0.4) {
    const face = z.angle;
    c.walk(z, dt, target);
    const way = z.angle;   // it turns slowly, ball and all
    z.angle = face;
    turn(z, way, 4 * dt);
    return;
  }
  turn(z, to, 4 * dt);
  if (z.bite > 0) return;
  z.bite = BEETLE_BITE;
  c.biteTarget(z, target);
  sound.splatSmall();
}

// the balls let go
export function updateBalls(c, dt) {
  const g = c.game;
  for (const b of c.balls) {
    b.life -= dt;
    const n = Math.ceil(BALL_SPEED * dt / 0.3), ox = b.x, oy = b.y;
    for (let i = 0; i < n && !b.dead; i++) {
      b.x += Math.cos(b.a) * BALL_SPEED * dt / n;
      b.y += Math.sin(b.a) * BALL_SPEED * dt / n;
      for (const t of g.targets()) {
        if (!t.player || t.z > 0 || t.carried || t.fly || Math.hypot(t.x - b.x, t.y - b.y) > b.r + t.r) continue;
        soil(g, t);
        b.dead = true;
      }
      if (!b.dead && c.ballHits(b)) b.dead = true;
      if (!b.dead && (g.map.tank.at(b.x, b.y) < b.r * 0.5 || g.map.water.at(b.x, b.y) < 0)) b.dead = true;
    }
    if (b.life <= 0) b.dead = true;
    b.rig.update(b.x, b.y, heap(c, b.x, b.y), b.r, b.x - ox, b.y - oy);
    if (!b.dead) continue;
    crumble(g, b.x, b.y);
    b.rig.remove();
  }
  c.balls = c.balls.filter(b => !b.dead);
}

function crumble(g, x, y) {
  g.burst(x, y, 26, [120, 80, 40], 9, 0.7, 2.4);
  g.burst(x, y, 8, [194, 160, 78], 6, 0.6, 1);
  sound.splat();
}

// tank t is covered in it
export function soil(g, t) {
  if (t.shield > 0 || t.grace > 0 || t.housed) return;
  t.dirt = DIRT_TIME;
  note(g, t, 'UMAZAN!');
}

// ---- all of them

const base = (kind, x, y, r, hp) => ({ kind, x, y, r, hp, angle: 0, bite: 0, slow: 0, flash: 0, walk: 0, cool: 0, timer: 0 });

export const BEASTS = {
  mosquito: {
    make(c, x, y) {
      sound.buzz();
      return { ...base('mosquito', x, y, MOSQUITO_R, MOSQUITO_HP), flies: true, z: MOSQUITO_HOVER, host: null, sits: 0, sip: 0, full: 0, hum: 1,
               phase: rand(0, 6.3), rig: new MosquitoRig(c.game.scene), shadow: c.shadow(1) };
    },
    update: (c, z, dt, target, dist, tanks) => updateMosquito(c, z, dt, tanks),
    draw(c, z) {
      z.rig.update(z.x, z.y, z.z + 0.15 * Math.sin(c.clock * 7 + z.phase) * (1 - z.sits), z.angle, c.clock, z.full, z.sits, z.flash > 0);
      const ground = z.host ? 0 : c.groundAt(z.x, z.y), up = Math.max(0, z.z - ground);
      z.shadow.visible = !z.host;
      z.shadow.position.set(z.x - up * 0.3, z.y + up * 0.6, ground + Z.shadow);
      z.shadow.scale.setScalar(3.6);
    },
    release(c, z) { z.host = null; },
    die(c, z) {   // all it drank comes out again
      c.game.burst(z.x, z.y, 20, [200, 20, 30], 10, 0.5, 1.6);
      c.gore.fountain(z.x, z.y, 30 + Math.round(160 * z.full), 0.4 + 0.5 * z.full);
      c.game.splats.add(z.x, z.y, rand(0, 6.3), 2 + 3 * z.full, 2 + 3 * z.full);
      sound.splat();
    },
  },
  yeti: {
    make(c, x, y) {
      sound.yeti();
      return { ...base('yeti', x, y, YETI_R, YETI_HP), speed: YETI_SPEED, cool: 1, arms: 0, prey: null, want: null, fists: [x, y, 3],
               rig: new YetiRig(c.game.scene), shadow: c.shadow(1) };
    },
    update: updateYeti,
    draw(c, z) {
      z.fists = z.rig.update(z.x, z.y, z.angle, z.walk * 1.1, c.clock, z.arms, z.flash > 0);
      z.shadow.position.set(z.x - 1.6, z.y + 3.2, Z.shadow);
      z.shadow.rotation.z = Math.atan2(3.2, -1.6);
      z.shadow.scale.set(10, 6, 1);
    },
    release: releaseYeti,
    die(c, z) {   // falls apart in a flurry of fur
      const g = c.game;
      g.burst(z.x, z.y, 40, [235, 245, 255], 13, 0.8, 2.4);
      c.gore.wool(z.x, z.y, 110);
      c.gore.fountain(z.x, z.y, 120, 0.7);
      g.splats.add(z.x, z.y, rand(0, 6.3), 6, 6);
      c.remains.shatterRig(z.rig, z.x, z.y, { force: 0.8 });
      z.rig = null;
      sound.yeti();
      sound.fallApart();
    },
  },
  snake: {
    make(c, x, y) {
      sound.hiss();
      return { ...base('snake', x, y, SNAKE_R, SNAKE_HP), speed: SNAKE_SPEED, prey: null, wrap: 0, squeeze: 0, path: [[x, y]], line: null,
               rig: new SnakeRig(c.game.scene) };
    },
    update: updateSnake,
    draw(c, z) {
      const line = z.line = snakeLine(c, z), w = z.wrap * z.wrap * (3 - 2 * z.wrap), h = heap(c, z.x, z.y);
      // wound round the tank its head rears over the turret, else it is low, ahead of the body
      const a = z.angle, x = z.x + Math.cos(a) * COIL_R * 0.75 * w, y = z.y + Math.sin(a) * COIL_R * 0.75 * w;
      const nod = 0.35 * Math.sin(c.clock * 3) * w;
      z.rig.update(line, [x, y, h + 0.6 + (2.1 + nod) * w, a + (Math.PI / 2 + 0.6) * w + 0.12 * Math.sin(c.clock * 4)], c.clock, z.flash > 0);
    },
    release: releaseSnake,
    die(c, z) {
      const g = c.game;
      g.burst(z.x, z.y, 30, [120, 170, 50], 12, 0.6, 2.2);
      c.gore.fountain(z.x, z.y, 120, 0.6);
      g.splats.add(z.x, z.y, rand(0, 6.3), 5, 5);
      c.remains.shatterRig(z.rig, z.x, z.y, { force: 0.7 });
      z.rig = null;
      sound.hiss();
      sound.crunch();
    },
  },
  beetle: {
    make(c, x, y) {
      const s = c.game.scene;
      return { ...base('beetle', x, y, BEETLE_R, BEETLE_HP), speed: BEETLE_SPEED, size: BALL_R * 0.7, last: [x, y],
               rig: new BeetleRig(s), dung: new DungRig(s), shadow: c.shadow(1) };
    },
    update: updateBeetle,
    draw(c, z) {
      z.rig.update(z.x, z.y, z.angle, z.walk * 2.2, z.size > 0.5 ? 1 : 0, z.flash > 0);
      const d = BEETLE_R + z.size * 0.8, x = z.x + Math.cos(z.angle) * d, y = z.y + Math.sin(z.angle) * d;
      z.dung.update(x, y, heap(c, x, y), z.size, x - z.last[0], y - z.last[1]);
      z.last = [x, y];
      z.shadow.position.set(z.x - 0.4, z.y + 0.8, Z.shadow);
      z.shadow.rotation.z = z.angle;
      z.shadow.scale.set(6.4, 4.4, 1);
    },
    release() {},
    die(c, z) {
      const g = c.game;
      g.burst(z.x, z.y, 26, [90, 120, 60], 12, 0.6, 2.2);
      g.splats.add(z.x, z.y, rand(0, 6.3), 5, 5);
      if (z.size > 0.4) crumble(g, z.x + Math.cos(z.angle) * 2, z.y + Math.sin(z.angle) * 2);
      c.remains.shatterRig(z.rig, z.x, z.y);
      z.rig = null;
      sound.crunch();
    },
  },
};
