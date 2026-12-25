// What the mechanic's devices (parts.js) do by themselves, per tank per frame (Game.update): the turret that finds its own
// target or the tesla coil (one place on the turret, so one or the other: the user's wish), and the repair kit.
import { sound } from './audio.js';
import { HIGH_CLEAR } from './weapons.js';

const AIM_RANGE = 45;         // metres it looks for a target
const AIM_CONE = Math.PI / 8;  // and how far either side of where the turret points (45 degrees in all): so the player picks whom (the user's wish)
const AIM_SPEED = 6;          // rad/s the turret turns by itself (a player's stick: 14)
const AIM_KEEP = 0.7;         // the target it has counts as this much nearer, so it doesn't dither between two
const HANDS_ON = 0.4;         // seconds after the player last turned the turret before it takes over again
const ZAP_RANGE = 16;
const ZAP_EVERY = 4;
const ZAP_DAMAGE = 1;
const MEND_TIME = 10;         // seconds unhurt for one point back

const angleDiff = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a));

// no wall between (x, y) and o; clear: the first metres that don't count (from up on the castle walls)
function sees(game, x, y, o, clear) {
  const d = Math.hypot(o.x - x, o.y - y), c = (o.x - x) / d, s = (o.y - y) / d;
  for (let k = Math.max(1, clear); k < d - o.r; k += 0.7) if (game.map.shot.at(x + c * k, y + s * k) < 0.4) return false;
  return true;
}

// the nearest enemy tank t could hurt now: in sight, not under the ground, not safe at the mechanic's; cone: this far off the
// turret at most, but for `keep`, the one it has (it aims ahead of that one, so it may be further off)
function nearest(game, t, range, keep = null, cone = Infinity) {
  const [x, y] = game.weapons.spot(t), clear = t.z > 0 ? HIGH_CLEAR : 0;
  let best = null, bestD = Infinity;
  for (const o of game.weapons.foes(t)) {
    if (o.under || o.falling || o.housed || o.grace > 0) continue;
    if (o !== keep && Math.abs(angleDiff(t.turret, Math.atan2(o.y - y, o.x - x))) > cone) continue;
    const real = Math.hypot(o.x - x, o.y - y), d = o === keep ? real * AIM_KEEP : real;
    if (real < range && real > 0.1 && d < bestD && sees(game, x, y, o, clear)) { best = o; bestD = d; }
  }
  return best;
}

// turn the turret at the nearest enemy about where it points, ahead of a moving one; the player still fires. speed: how fast its shells fly
export function autoAim(game, t, dt, byHand, speed) {
  if (byHand) t.handsOn = HANDS_ON;
  else t.handsOn = (t.handsOn || 0) - dt;
  const o = t.handsOn > 0 ? null : nearest(game, t, AIM_RANGE, t.mark?.o, AIM_CONE);
  if (!o) { t.mark = null; return; }
  // how fast it moves, from where it was: the same for tanks and every kind of monster
  const m = t.mark?.o === o ? t.mark : (t.mark = { o, x: o.x, y: o.y, vx: 0, vy: 0 });
  const k = Math.min(1, dt * 10), vx = (o.x - m.x) / dt, vy = (o.y - m.y) / dt;
  if (Math.hypot(vx, vy) < 150) { m.vx += (vx - m.vx) * k; m.vy += (vy - m.vy) * k; }   // (faster: put somewhere else)
  m.x = o.x;
  m.y = o.y;
  const [x, y] = game.weapons.spot(t);
  let time = Math.hypot(o.x - x, o.y - y) / speed;
  time = Math.hypot(o.x + m.vx * time - x, o.y + m.vy * time - y) / speed;
  const d = angleDiff(t.turret, Math.atan2(o.y + m.vy * time - y, o.x + m.vx * time - x)), step = AIM_SPEED * dt;
  t.turret += Math.max(-step, Math.min(step, d));
}

// lightning at the nearest enemy, whenever it is charged; it waits for one that can be hurt
export function autoZap(game, t, dt) {
  t.charge = (t.charge ?? ZAP_EVERY) - dt;
  if (t.charge > 0) return;
  const o = nearest(game, t, ZAP_RANGE);
  if (!o || o.invuln > 0 || o.shield > 0) return;
  t.charge = ZAP_EVERY;
  const [x, y] = game.weapons.spot(t);
  game.weapons.bolt(x, y, o.x, o.y);
  game.damage(o, ZAP_DAMAGE, t);
  sound.zap();
}

// a point back after a while without being hurt, whatever it was that hurt it
export function autoMend(game, t, dt) {
  if (t.hp !== t.hpWas) { t.hpWas = t.hp; t.mend = 0; }
  if (t.hp >= t.maxHp) return;
  t.mend += dt;
  if (t.mend < MEND_TIME) return;
  t.hp = Math.min(t.maxHp, t.hp + 1);
  game.burst(t.x, t.y, 12, [120, 240, 130], 6, 0.5, 1.4);
  sound.join();
}
