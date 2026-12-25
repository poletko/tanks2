// How a monster on foot gets round what is in its way (Coop.walk), like a robot vacuum cleaner (the user's idea): it heads
// straight for its target; when it gets nowhere it backs away in an arc, its nose turning along the wall, and then goes along
// the wall until the way to the target is free from a spot nearer to it than where it was stopped. So it can't come back
// to the same corner again and again. It tries both ways round in its head first (`plan`) and takes the shorter path.
const CHECK = 0.7;            // seconds of walking between looks at whether it gets anywhere ...
const MOVED = 0.35;           // ... which is this share of what it should have walked
const NEARER = 1.5, PATIENCE = 4;   // or it comes no nearer (metres) for this long (seconds), swaying to and fro
const BACK = 0.6;             // seconds of backing away
const KEEP = 0.6, WIDE = 4.5;   // metres between it and the wall it follows, and when others stand along it
const LOOK = 6;               // metres of free way towards the target it takes to leave the wall
const STEP = 0.7, STEPS = 400;   // the try: metres a step, steps at most
const AIM_ROOM = 2.5;         // the target itself may be a wall: this close to it nothing needs to be free

const clear = (map, x, y) => Math.min(map.tank.at(x, y), map.water.at(x, y));

function free(map, x, y, r, target) {
  const dx = target.x - x, dy = target.y - y, d = Math.hypot(dx, dy) || 1;
  for (let k = 0.7; k < Math.min(LOOK, d - AIM_ROOM); k += 0.7) if (clear(map, x + dx / d * k, y + dy / d * k) < r * 0.95) return false;
  return true;
}

// the direction along the nearest wall; side 1: with the wall on its right, -1: on its left
function along(map, x, y, r, side, keep = KEEP) {
  const wall = map.tank.at(x, y), wet = map.water.at(x, y), c = Math.min(wall, wet);
  const [nx, ny] = (wet < wall ? map.water : map.tank).normal(x, y);
  const off = Math.max(-1, Math.min(1, (r + keep - c) * 1.2));
  return Math.atan2(-nx * side + ny * off, ny * side + nx * off);
}

// one step, sliding along walls, never into the water nor squeezed through a gap narrower than itself
function step(map, x, y, r, a, v) {
  const nx = x + Math.cos(a) * v, ny = y + Math.sin(a) * v;
  const [px, py] = map.tank.collideCircle(nx, ny, r);
  const room = map.tank.at(px, py);
  if (room < r * 0.6 && room < map.tank.at(x, y)) return [x, y];
  if (map.water.at(px, py) > r) return [px, py];
  const [qx, qy] = map.water.collideCircle(px, py, r);
  return map.tank.at(qx, qy) > r * 0.8 && map.water.at(qx, qy) > 0 ? [qx, qy] : [x, y];
}

// the path round on that side until it can head for the target again: { path, long: metres to the target that way }; long is
// Infinity when there is no way
function plan(map, x, y, r, side, target, keep) {
  const path = [], from = Math.hypot(target.x - x, target.y - y);
  for (let k = 1; k <= STEPS; k++) {
    [x, y] = step(map, x, y, r, along(map, x, y, r, side, keep), STEP);
    path.push([x, y]);
    const d = Math.hypot(target.x - x, target.y - y);
    if (d < from - 1 && free(map, x, y, r, target)) return { path, long: k * STEP + d };
  }
  return { path: null, long: Infinity };
}

function start(map, z, target, a) {
  if (z.jostled > 0 || free(map, z.x, z.y, z.r, target)) z.crowded = (z.crowded || 0) + 1;   // no wall: others are in the way (castle.js)
  const crowd = z.jostled > 0, keep = crowd ? WIDE : KEEP, was = crowd ? z.trip?.side : 0;
  const [left, right] = [1, -1].map(s => plan(map, z.x, z.y, z.r, s, target, keep)), none = !left.path && !right.path;
  z.lost = none ? (z.lost || 0) + 1 : 0;   // several in a row: shut in (castle.js)
  // stopped by a crowd on its way round: the other way
  const side = was ? -was : none ? (Math.random() < 0.5 ? 1 : -1) : left.long < right.long ? 1 : -1, { path, long } = side > 0 ? left : right;
  z.trip = { side, a, keep, path, at: 0, back: BACK, left: path ? long / z.speed * 2 + 3 : 2 + (z.lost || 0), from: Math.hypot(target.x - z.x, target.y - z.y), to: [target.x, target.y] };
}

// walk monster z (x, y, r, speed) v metres towards the target, dt seconds; sets where it is and faces, returns how far it got
export function walkTo(map, z, target, v, dt) {
  const ox = z.x, oy = z.y, to = Math.atan2(target.y - oy, target.x - ox), dist = Math.hypot(target.x - ox, target.y - oy);
  let t = z.trip, a = to, face = to;
  z.jostled -= dt;
  if (t && t.back > 0) {   // backwards, the nose swinging round to the side it will go
    t.back -= dt;
    face = t.a + t.side * (1 - Math.max(0, t.back) / BACK) * Math.PI / 2;
    a = face + Math.PI;
  } else if (t) {
    t.left -= dt;
    const other = Math.hypot(target.x - t.to[0], target.y - t.to[1]) > 3;   // after something else by now
    if (t.path) while (t.at < t.path.length && Math.hypot(t.path[t.at][0] - ox, t.path[t.at][1] - oy) < 0.9) t.at++;
    if (t.left <= 0 || t.at >= t.path?.length || ((other || dist < t.from - 1) && free(map, ox, oy, z.r, target))) {
      z.trip = t = null;
      z.watch = null;
    } else if (t.path) a = face = Math.atan2(t.path[t.at][1] - oy, t.path[t.at][0] - ox);
    else a = face = along(map, ox, oy, z.r, t.side, t.keep);
  }
  [z.x, z.y] = step(map, ox, oy, z.r, a, v);
  z.angle = face;
  // does it get anywhere?
  const w = z.watch ||= { x: ox, y: oy, time: 0, should: 0, near: dist, idle: 0, to: [target.x, target.y] };
  w.time += dt;
  w.should += v;
  w.idle += dt;
  if (dist < w.near - NEARER || t || Math.hypot(target.x - w.to[0], target.y - w.to[1]) > 3) {
    w.near = dist;
    w.idle = 0;
    w.to = [target.x, target.y];
  }
  if (w.time >= CHECK && !(t?.back > 0)) {
    if (Math.hypot(z.x - w.x, z.y - w.y) < w.should * MOVED || w.idle > PATIENCE) {
      start(map, z, target, t ? a : to);
      z.watch = null;
    } else Object.assign(w, { x: z.x, y: z.y, time: 0, should: 0 });
  }
  return Math.hypot(z.x - ox, z.y - oy);
}
