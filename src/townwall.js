// Piran's castle defence (`Castle`'s rules, castle.js, where not said otherwise): the town walls on the hill. The real
// ones stand in two pieces (OSM "Mestno obzidje", k: 'castle' in map.json); in this mode a wall the monsters can break
// runs along both and closes the gate between them, with the wall-walk on top and the elevator on the town's side.
// Monsters come from outside only. Where a stretch of wall falls they pour through and run down the lanes to Tartinijev
// trg (`Flow`), and each one that gets there takes the town one of its LIVES (a boss BOSS_LIVES); at none it is over.
// Between waves fallen stretches are built up again, to REBUILT of their hit points.
import { sound } from './audio.js';
import { Castle, SEGMENTS, SEGMENT_HP, HALF } from './castle.js';
import { GRID_RES } from './map.js';
import { MAP } from './maps.js';
import { setBuildingHeight } from './world.js';

const CENTRE = [660, 496];
const VIEW = 215, ACROSS = 380;      // metres: the shorter screen side at least, and the wall and the square in one view
const CLOSE = 125, ROOM = 34;        // the camera follows the tanks: the shorter side at the closest, and the room kept around them
const LINE = [[794, 576], [779, 551], [755, 512.5], [742, 491], [730.5, 472], [698, 448.5], [676, 433], [655, 417.5]];   // along the walls, north-east to south-west
const GATE = [[728, 470], [699, 449]];   // the street goes through between the two pieces
const ENDS = [[LINE[0], [850, 690]], [LINE[LINE.length - 1], [600, 371]]];   // from either end to the sea and the edge of the way's grid
const THICK = 3;
const OPEN = 4.5;                    // a fallen stretch opens this far either side, the real wall's corners too
const PLAN = { ring: LINE, open: true, liftAt: [710, 457], liftSide: -1, body: [THICK, (x, y, i) => {
  const [a, b] = GATE;
  return x < a[0] && x > b[0] ? (i % 2 ? '#7a5230' : '#6b4527') : ['#cfc4ac', '#c4b89e', '#d8ceb8'][i % 3];
}] };
const GOAL = MAP.spawn, GOAL_R = 16;
export const LIVES = 10;
const BOSS_LIVES = 3;
const REBUILT = 10;
const RUSH = 1.5;                    // monsters through the wall run this much faster
const SMALL = 1.05, BIG = 2.05;      // metres of room the lanes need for walkers, and for a dinosaur or Santa

// the way to the goal from anywhere around it, through the fallen stretches of the wall: distances spread from it over
// a 1 m grid, wider lanes cheaper
class Flow {
  constructor(map, room) {
    this.box = [430, 370, 880, 700];
    const [x0, y0, x1, y1] = this.box, W = this.W = x1 - x0, H = this.H = y1 - y0;
    const clear = new Float32Array(W * H), dist = this.dist = new Float32Array(W * H).fill(Infinity);
    for (let r = 0; r < H; r++) {
      for (let c = 0; c < W; c++) {   // straight from the rasters, quicker than Field.at
        const i = Math.floor((y0 + r + 0.5) / GRID_RES) * map.tank.n + Math.floor((x0 + c + 0.5) / GRID_RES);
        clear[r * W + c] = Math.min(map.tank.sdf[i], map.water.sdf[i] - 1);
      }
    }
    for (const [[ax, ay], [bx, by]] of ENDS) {   // nobody goes round the ends of the wall
      const n = Math.hypot(bx - ax, by - ay) * 2;
      for (let k = 0; k <= n; k++) {
        const i = this.cell(ax + (bx - ax) * k / n, ay + (by - ay) * k / n);
        for (const j of [i, i + 1]) if (i >= 0) clear[j] = -1;
      }
    }
    // Dial's algorithm: whole-number costs, one bucket a step
    const buckets = [[]], start = this.cell(...GOAL);
    dist[start] = 0;
    buckets[0].push(start);
    for (let d = 0; d < buckets.length; d++) {
      for (const i of buckets[d] || []) {
        if (dist[i] !== d) continue;
        const c = i % W, r = (i - c) / W;
        for (let dr = -1; dr <= 1; dr++) {
          for (let dc = -1; dc <= 1; dc++) {
            const cc = c + dc, rr = r + dr, j = rr * W + cc;
            if ((!dr && !dc) || cc < 0 || rr < 0 || cc >= W || rr >= H || clear[j] < room) continue;
            const e = d + (dr && dc ? 7 : 5) + (clear[j] < room + 0.8 ? 4 : 0);
            if (e >= dist[j]) continue;
            dist[j] = e;
            (buckets[e] || (buckets[e] = [])).push(j);
          }
        }
      }
      buckets[d] = null;
    }
  }

  cell(x, y) {
    const c = Math.floor(x - this.box[0]), r = Math.floor(y - this.box[1]);
    return c < 0 || r < 0 || c >= this.W || r >= this.H ? -1 : r * this.W + c;
  }

  // the way's nearest cell to (x, y), itself or up to `reach` metres off, or -1
  near(x, y, reach = 4) {
    let best = -1, bd = Infinity;
    for (let dy = -reach; dy <= reach; dy++) {
      for (let dx = -reach; dx <= reach; dx++) {
        const i = this.cell(x + dx, y + dy);
        if (i < 0 || this.dist[i] === Infinity) continue;
        const d = Math.hypot(dx, dy);
        if (d < bd) { bd = d; best = i; }
      }
    }
    return best;
  }

  // the point `steps` metres or so further on from (x, y), or null off the way
  ahead(x, y, steps = 3) {
    let i = this.near(x, y);
    if (i < 0) return null;
    for (let k = 0; k < steps; k++) {
      let next = i;
      for (const j of [i - 1, i + 1, i - this.W, i + this.W, i - this.W - 1, i - this.W + 1, i + this.W - 1, i + this.W + 1]) {
        if (this.dist[j] < this.dist[next]) next = j;
      }
      if (next === i) break;
      i = next;
    }
    const c = i % this.W;
    return [this.box[0] + c + 0.5, this.box[1] + (i - c) / this.W + 0.5];
  }
}

export class TownWall extends Castle {
  constructor(game, coop) {
    super(game, coop);
    this.lives = LIVES;
    this.through = 0;     // monsters that got to the square, for the browser test
    if (!this.ok) return;
    // the middle of every stretch of wall, and points before and behind it
    const D = this.deck;
    this.gaps = Array.from({ length: SEGMENTS }, (_, s) => {
      const i = Math.round((s + 0.5) * D.n / SEGMENTS), [x, y] = D.pts[i], [ox, oy] = D.out[i], [dx, dy] = D.dir[i];
      return { x, y, ox, oy, dx, dy, half: D.length / SEGMENTS / 2 };
    });
  }

  get plan() { return PLAN; }
  get view() { return this.game.aspect >= 1 ? Math.max(VIEW, ACROSS / this.game.aspect) : ACROSS; }
  centre() { return CENTRE; }

  get still() { return false; }

  // close to the tanks, and to monsters on their way through the town; never past the view of it all
  look() {
    const g = this.game, all = this.view, on = g.players.filter(p => p.tank?.alive).map(p => p.tank);
    if (!on.length) return this.state === 'wave' ? [g.cam.x, g.cam.y, g.cam.view] : [...CENTRE, all];
    for (const z of this.zombies) if (z.through && !z.dead) on.push(z);
    const xs = on.map(o => o.x), ys = on.map(o => o.y);
    const x0 = Math.min(...xs) - ROOM, x1 = Math.max(...xs) + ROOM, y0 = Math.min(...ys) - ROOM, y1 = Math.max(...ys) + ROOM;
    const need = g.aspect >= 1 ? Math.max((x1 - x0) / g.aspect, y1 - y0) : Math.max(x1 - x0, (y1 - y0) * g.aspect);
    const view = Math.min(all, Math.max(CLOSE, need)), [hw, hh] = g.halfView(view), [X0, Y0, X1, Y1] = this.bounds();
    return [Math.min(Math.max((x0 + x1) / 2, X0 + hw), X1 - hw), Math.min(Math.max((y0 + y1) / 2, Y0 + hh), Y1 - hh), view];
  }

  // the wall's outer face
  buildFoot() {
    const D = this.deck, foot = [];
    for (let i = 0; i < D.n; i += 2) {
      const [x, y] = D.pts[i], [ox, oy] = D.out[i];
      foot.push({ x: x + ox * THICK / 2, y: y + oy * THICK / 2, r: 0.9, wall: true, segment: D.segment(i) });
    }
    return foot;
  }

  // ---------------------------------------------------------------- the wall on the ground

  // stretch s as a polygon, `half` metres either side of its middle line
  strip(s, half) {
    const D = this.deck, on = D.pts.map((_, i) => i).filter(i => D.segment(i) === s);
    if (on[on.length - 1] < D.n - 1) on.push(on[on.length - 1] + 1);   // no slit between two stretches
    const side = k => on.map(i => [D.pts[i][0] + D.out[i][0] * half * k, D.pts[i][1] + D.out[i][1] * half * k]);
    return [...side(1), ...side(-1).reverse()];
  }

  ground() {
    if (!this.active || !this.walls) return [];
    const down = [], up = [];
    this.walls.forEach((h, s) => (h > 0 ? up.push({ kind: 'block', pts: this.strip(s, THICK / 2) }) : down.push({ kind: 'open', pts: this.strip(s, OPEN) })));
    return [...down, ...up];
  }

  // around the whole wall, or just stretch s of it
  refresh(s = null) {
    const pts = s == null ? this.deck.pts : this.strip(s, OPEN), xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
    this.game.refreshArea([Math.min(...xs) - 6, Math.min(...ys) - 6, Math.max(...xs) + 6, Math.max(...ys) + 6], { reach: false });
  }

  enter() {
    this.lives = LIVES;
    super.enter();
    this.refresh();   // whole again
    for (const i of this.parts) setBuildingHeight(this.game.world.city, i, -3);   // the breakable wall stands there instead
  }

  // the ways to the square as the wall stands now: for walkers, and for a dinosaur or Santa
  findWays() { this.lanes = [new Flow(this.game.map, SMALL), new Flow(this.game.map, BIG)]; }

  mend(h) { return h > 0 ? super.mend(h) : REBUILT; }

  prepare() {
    const holes = this.walls.some(h => h <= 0);
    super.prepare();
    if (holes) this.refresh();
  }

  // the other stretches still stand: no end yet, but a way into the town
  fallen(s) {
    this.refresh(s);
    this.lanes = null;   // found again when next needed (wayOn)
  }

  groundAt(x, y) {
    const D = this.deck;
    if (D.at(x, y) > HALF - THICK / 2 && this.walls[D.segment(D.nearest(x, y))] > 0) return 8.4;
    const h = super.groundAt(x, y);
    return this.parts.length && h === 7 ? 0 : h;   // where the real walls are lowered
  }

  // ---------------------------------------------------------------- monsters

  // from outside, straight out from some place along the wall
  wayIn(room) {
    const g = this.game, D = this.deck, [x0, y0, x1, y1] = this.bounds();
    let best = null, bestD = 0;
    for (let tries = 0; tries < 24; tries++) {
      const i = Math.floor(D.n * (0.04 + 0.92 * Math.random())), [px, py] = D.pts[i], [ox, oy] = D.out[i];
      const a = Math.atan2(oy, ox) + (Math.random() - 0.5) * 1.1, c = Math.cos(a), s = Math.sin(a);
      let end = THICK + room;
      for (; end < 150; end++) {
        const x = px + c * end, y = py + s * end;
        if (g.map.tank.at(x, y) < room && end > THICK + room + 2) break;
        if (g.map.water.at(x, y) < 3 || x < x0 - 4 || x > x1 + 4 || y < y0 - 4 || y > y1 + 4) break;
      }
      end--;
      if (end > bestD) { bestD = end; best = [px + c * end, py + s * end]; }
      if (bestD > 45 && tries > 3) break;
    }
    return best;
  }

  // the fallen stretch nearest to (x, y), and how far it is
  gapNear(x, y) {
    let best = null, d = Infinity;
    this.gaps.forEach((gap, s) => {
      if (this.walls[s] > 0) return;
      const e = Math.hypot(gap.x - x, gap.y - y);
      if (e < d) { d = e; best = gap; }
    });
    return [best, d];
  }

  // through a gap and on to the square; without one, or with a tank or tower near, as at the castle
  quarry(z, tanks) {
    const far = 20;   // never "there": it goes on walking
    if (z.kind === 'spider') return super.quarry(z, tanks);   // over everything, at the tanks
    if (z.through) {
      z.aim = null;
      z.rest = Math.max(z.rest || 0, 1);   // a dinosaur doesn't stop to charge
      if (z.kind === 'alien') return [{ x: GOAL[0], y: GOAL[1], r: 1, alive: false }, far];   // floats over the roofs
      const near = tanks.find(t => !(t.z > 0) && Math.hypot(t.x - z.x, t.y - z.y) < z.r + 3.5);
      if (near) return [near, Math.hypot(near.x - z.x, near.y - z.y)];
      const on = this.wayOn(z);
      return [{ x: on[0], y: on[1], r: 1, alive: false }, far];
    }
    const [target, d] = super.quarry(z, tanks), [gap, gd] = this.gapNear(z.x, z.y);
    if (!gap || (target && !target.wall)) return [target, d];
    if (target && d < gd - 25) return [target, d];   // the wall right here is nearer by far
    z.aim = null;
    z.was = null;
    const D = this.deck, i = D.nearest(z.x, z.y), across = (z.x - D.pts[i][0]) * D.out[i][0] + (z.y - D.pts[i][1]) * D.out[i][1];
    if (across < -THICK - 1) {
      z.through = true;
      if (z.speed) z.speed *= RUSH;
    }
    if (z.kind === 'alien') return [{ x: GOAL[0], y: GOAL[1], r: 1, alive: false }, far];
    z.coming = true;
    const on = this.wayOn(z);
    return [{ x: on[0], y: on[1], r: 1, alive: false }, far];
  }

  // where monster z goes next on its way through the wall and the town to the square
  wayOn(z) {
    if (!this.lanes) this.findWays();
    const [small, big] = this.lanes, ways = z.r > SMALL + 0.4 ? [big, small] : [small];
    for (const w of ways) {
      const p = w.ahead(z.x, z.y);
      if (p) return p;
    }
    return GOAL;
  }

  // with every stretch down there is no foot to burst up at: under the town to the square
  updateWorm(z, dt, tanks) {
    super.updateWorm(z, dt, tanks);
    if (z.under && this.walls.every(h => h <= 0) && !tanks.some(t => !(t.z > 0))) z.goal = GOAL;
  }

  updateZombies(dt) {
    super.updateZombies(dt);
    if (this.state !== 'wave') return;
    for (const z of this.zombies) {
      if (z.dead) continue;
      if (z.won) {   // its dance on the square done, it is gone, nobody's score
        if (z.taunt > 0) continue;
        z.dead = true;
        this.game.burst(z.x, z.y, 26, [255, 70, 50], 12, 0.8, 2.6);
        continue;
      }
      if (z.through || z.coming) this.keepGoing(z, dt);
      if (Math.hypot(z.x - GOAL[0], z.y - GOAL[1]) > GOAL_R) continue;
      z.won = true;
      this.taunt(z);
      this.through++;
      this.lives = Math.max(0, this.lives - (z.boss ? BOSS_LIVES : 1));
      sound.bad();
      if (this.lives > 0) continue;
      this.finish();
      return;
    }
  }

  // one that gets no nearer to the square for a while (a corner, a crowd) is set on the way a few metres on
  keepGoing(z, dt) {
    if (z.stop > 0 || z.held || z.air || z.prey || z.kind === 'alien' || z.kind === 'hermit') return;
    if (!this.lanes) return;
    const w = this.lanes[0], i = w.near(z.x, z.y), d = i < 0 ? Infinity : w.dist[i];
    if (d < (z.nearest ?? Infinity) - 5) {
      z.nearest = d;
      z.idle = 0;
    } else if ((z.idle = (z.idle || 0) + dt) > 8) {
      z.idle = 0;
      const p = w.ahead(z.x, z.y, 6);
      if (p) [z.x, z.y] = p;
    }
  }
}
