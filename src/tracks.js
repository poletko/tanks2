// Tracks edited in the track editor (editor.js, tool 4): a track's centreline as a few control points, saved by
// tools/server.py to data/custom_tracks.json, keyed by the automatic track's name, so rerunning
// tools/build_tracks.py keeps them (as long as it still finds a track of that name). A custom entry either
// replaces the track's line ({ ctrl }) or hides the track ({ hidden: true }), and may put jumps on it ({ jumps }, stunts.js).
// buildTrack turns control points into what race.js needs, the way tools/build_tracks.py does it: points every
// STEP metres, clearance, corners and checkpoints.

export const CHECKPOINT_EVERY = 50;   // metres
const CORNER_SPAN = 6;                // metres either side of a point for its heading change
const CORNER_TURN = 28 * Math.PI / 180;
const CORNER_MIN = 30 * Math.PI / 180;

const wrapAngle = a => Math.atan2(Math.sin(a), Math.cos(a));

// a closed polyline through pts, one point every `step` metres
export function resample(pts, step) {
  const out = [pts[0]];
  let carry = 0;
  for (let k = 0; k < pts.length; k++) {
    const p = pts[k], q = pts[(k + 1) % pts.length], seg = Math.hypot(q[0] - p[0], q[1] - p[1]);
    let t = step - carry;
    while (t <= seg) {
      out.push([p[0] + (q[0] - p[0]) * t / seg, p[1] + (q[1] - p[1]) * t / seg]);
      t += step;
    }
    carry = seg - (t - step);
  }
  const [a, b] = [out[out.length - 1], out[0]];
  if (Math.hypot(a[0] - b[0], a[1] - b[1]) < step * 0.5) out.pop();
  return out;
}

// the closed line simplified to control points within tol metres (Douglas-Peucker), the start kept as point 0
export function simplify(pts, tol = 1.5) {
  const n = pts.length, keep = new Uint8Array(n);
  const far = Math.floor(n / 2);
  keep[0] = keep[far] = 1;
  const dp = (i, j) => {   // j may wrap past the end
    const a = pts[i % n], b = pts[j % n];
    const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1;
    let best = -1, bd = tol;
    for (let k = i + 1; k < j; k++) {
      const p = pts[k % n], d = Math.abs((p[0] - a[0]) * dy - (p[1] - a[1]) * dx) / L;
      if (d > bd) { bd = d; best = k; }
    }
    if (best < 0) return;
    keep[best % n] = 1;
    dp(i, best);
    dp(best, j);
  };
  dp(0, far);
  dp(far, n);
  return pts.filter((_, k) => keep[k]).map(([x, y]) => [+x.toFixed(2), +y.toFixed(2)]);
}

// bends of the line, as tools/build_tracks.py corners(): [{ i: apex, turn: radians (+ left), from, to }]
export function corners(pts, step) {
  const n = pts.length, w = Math.round(CORNER_SPAN / step);
  const head = pts.map((p, i) => { const q = pts[(i + 1) % n]; return Math.atan2(q[1] - p[1], q[0] - p[0]); });
  const turn = head.map((_, i) => wrapAngle(head[(i + w) % n] - head[(i - w + n) % n]));
  const bend = turn.map(t => Math.abs(t) > CORNER_TURN);
  const out = [];
  if (bend.every(Boolean)) return out;
  const i0 = bend.indexOf(false);
  for (let k = 0; k < n;) {
    const i = (i0 + k) % n;
    if (!bend[i]) { k++; continue; }
    const run = [];
    while (k < n && bend[(i0 + k) % n]) { run.push((i0 + k) % n); k++; }
    const apex = run.reduce((a, b) => (Math.abs(turn[b]) > Math.abs(turn[a]) ? b : a));
    const total = wrapAngle(head[(run[run.length - 1] + w) % n] - head[(run[0] - w + n) % n]);
    if (Math.abs(total) > CORNER_MIN) out.push({ i: apex, turn: +total.toFixed(2), from: run[0], to: run[run.length - 1] });
  }
  return out;
}

// a track from control points: base keeps the name and number; map: the game's fields for the clearance
export function buildTrack(base, ctrl, map, step) {
  const raw = resample(ctrl, step);
  // a light smoothing pass so corners between control points are rounded a little, as on the automatic tracks
  let pts = raw;
  for (let pass = 0; pass < 2; pass++) {
    pts = pts.map((p, i) => {
      const a = pts[(i - 1 + pts.length) % pts.length], b = pts[(i + 1) % pts.length];
      return [(a[0] + 2 * p[0] + b[0]) / 4, (a[1] + 2 * p[1] + b[1]) / 4];
    });
  }
  const n = pts.length;
  const clear = pts.map(([x, y]) => Math.min(map.tank.at(x, y), map.water.at(x, y)));
  const dir = pts.map((p, k) => {
    const a = pts[(k + n - 1) % n], b = pts[(k + 1) % n];
    const dx = b[0] - a[0], dy = b[1] - a[1], m = Math.hypot(dx, dy) || 1;
    return [dx / m, dy / m];
  });
  const checkpoints = [];
  for (let i = 0; i < n; i += Math.round(CHECKPOINT_EVERY / step)) checkpoints.push(i);
  return { ...base, pts, clear, dir, n, step, corners: corners(pts, step), checkpoints,
           length: Math.round(n * step), ctrl, edited: true };
}
