#!/usr/bin/env python3
"""Lay out race tracks along the real streets: closed loops of about a minute to a minute and a half.

Reads data/streets.json (OSM centrelines, from tools/fetch_map.py) and data/collision.png (from
tools/build_collision.py), writes data/tracks.json. Every track is a closed polyline in map metres with
the clearance (distance to the nearest wall or water) at each point, its corners (painted on the ground in
the game) and checkpoints a lap has to pass in order.

How: street segments are kept where a tank fits (nodes nudged off walls first), joined into a graph,
and loops are routed through 4-7 random anchors (sometimes as a figure eight through one junction, so a
track may cross itself; a street is never driven twice, nor one alongside another for more than SIDE_MAX). Loops whose simulated lap (game.js driving
model, a bot steering along the line) lands in LAP_TIME are scored (corners first, then named streets,
roads before footpaths, width, crossing the river) and the best ten that overlap little are kept. The
start line goes on a straight away from any crossing.

    python3 tools/build_tracks.py [--map piran] [--debug]     # --debug also writes data/tracks_debug.png
"""
import heapq
import json
import math
import multiprocessing
import os
import random
import sys

import numpy as np
from PIL import Image, ImageDraw

import maps   # tools/maps.py

GRID_RES = 0.5
TANK_R = 1.05            # src/game.js
TANK_SPEED = 24.375      # Tank Arena's 15, +25%, +30%
TURN_SPEED = 7.0
CLEAR_NODE = 2.2         # nodes are nudged off walls until this far, if they can be
CLEAR_MIN = TANK_R + 0.45   # least clearance anywhere on a track
LAP_TIME = maps.pick().get('lap_time', (58, 80))      # simulated bot lap in seconds; people drive a little slower: ~60-90 s
LAP_LENGTH = maps.pick().get('lap_length', (1200, 2400))   # metres
TRACKS = 10
MIDDLE = maps.pick()['middle']   # Tromostovje, or the other map's main square
STEP = 2.0               # metres between track points
SIDE_DIST = maps.pick().get('side_dist', 20)           # two parts of a track this close and nearly parallel run side by side ...
SPAN = maps.pick().get('ring_span', 1)
SIDE_MAX = 30            # ... for at most this many metres: longer confuses players (crossings are fine)
ROADS = {"primary", "secondary", "tertiary", "residential", "living_street", "pedestrian", "service",
         "unclassified"}
SKIP_SUB = {"sidewalk", "crossing"}   # sidewalks run beside the road they belong to

root = maps.pick()['dir']


class Field:
    """clearance in metres: the smaller of the tank and water channels of collision.png"""

    def __init__(self, path):
        px = np.array(Image.open(path).convert('RGB')).astype(np.float32)
        self.d = np.flipud(np.minimum(px[:, :, 0], px[:, :, 2]) - 128) / 10   # row 0 = south
        self.n = self.d.shape[0]

    def at(self, x, y):
        n = self.n
        gx, gy = x / GRID_RES - 0.5, y / GRID_RES - 0.5
        if gx < 0 or gy < 0 or gx > n - 1 or gy > n - 1:
            return -1.0
        c, r = min(int(gx), n - 2), min(int(gy), n - 2)
        fx, fy = gx - c, gy - r
        d = self.d
        a = d[r, c] + (d[r, c + 1] - d[r, c]) * fx
        b = d[r + 1, c] + (d[r + 1, c + 1] - d[r + 1, c]) * fx
        return a + (b - a) * fy

    def grad(self, x, y):
        e = GRID_RES
        gx, gy = self.at(x + e, y) - self.at(x - e, y), self.at(x, y + e) - self.at(x, y - e)
        m = math.hypot(gx, gy) or 1
        return gx / m, gy / m

    def nudge(self, x, y, target, max_move):
        """move a point uphill (away from walls) until clearance reaches target or it moved max_move"""
        ox, oy = x, y
        for _ in range(16):
            c = self.at(x, y)
            if c >= target:
                break
            gx, gy = self.grad(x, y)
            step = min(0.5, target - c)
            x, y = x + gx * step, y + gy * step
            if math.hypot(x - ox, y - oy) > max_move:
                break
        return x, y

    def min_along(self, p, q):
        n = max(1, int(math.dist(p, q) / 0.5))
        return min(self.at(p[0] + (q[0] - p[0]) * i / n, p[1] + (q[1] - p[1]) * i / n) for i in range(n + 1))


def build_graph(streets, field, size):
    pos, adj, seg_info = {}, {}, {}
    for s in streets:
        if s['sub'] in SKIP_SUB:
            continue
        weight = 1.0 if s['kind'] in ROADS else 1.5
        for nid, p in zip(s['nodes'], s['pts']):
            if 20 < p[0] < size - 20 and 20 < p[1] < size - 20:
                pos.setdefault(nid, field.nudge(p[0], p[1], CLEAR_NODE, 3.5))
        for a, b in zip(s['nodes'], s['nodes'][1:]):
            if a not in pos or b not in pos or a == b:
                continue
            pa, pb = pos[a], pos[b]
            if field.at(*pa) < CLEAR_MIN or field.at(*pb) < CLEAR_MIN or field.min_along(pa, pb) < CLEAR_MIN:
                continue
            length = math.dist(pa, pb)
            key = (min(a, b), max(a, b))
            seg_info[key] = dict(length=length, weight=weight, name=s['name'], bridge=s['bridge'],
                                 road=s['kind'] in ROADS)
            adj.setdefault(a, set()).add(b)
            adj.setdefault(b, set()).add(a)
    # largest connected part
    seen, best = set(), []
    for start in adj:
        if start in seen:
            continue
        comp, stack = [], [start]
        seen.add(start)
        while stack:
            u = stack.pop()
            comp.append(u)
            for v in adj[u]:
                if v not in seen:
                    seen.add(v)
                    stack.append(v)
        if len(comp) > len(best):
            best = comp
    keep = set(best)
    adj = {u: {v for v in vs if v in keep} for u, vs in adj.items() if u in keep}
    return pos, adj, seg_info


def contract(pos, adj, seg_info):
    """chains of degree-2 nodes become single edges: {id: dict(a, b, nodes, length, cost, ...)}"""
    junction = {u for u, vs in adj.items() if len(vs) != 2}
    edges, done = {}, set()

    def walk(a, b):
        nodes = [a, b]
        while nodes[-1] not in junction and nodes[-1] != a:
            nxt = [v for v in adj[nodes[-1]] if v != nodes[-2]]
            if not nxt:
                break
            nodes.append(nxt[0])
        return nodes

    starts = list(junction) or [next(iter(adj))]
    for a in starts:
        for b in adj[a]:
            if (min(a, b), max(a, b)) in done:
                continue
            nodes = walk(a, b)
            segs = [(min(u, v), max(u, v)) for u, v in zip(nodes, nodes[1:])]
            done.update(segs)
            info = [seg_info[s] for s in segs]
            eid = len(edges)
            edges[eid] = dict(a=nodes[0], b=nodes[-1], nodes=nodes, length=sum(i['length'] for i in info),
                              cost=sum(i['length'] * i['weight'] for i in info),
                              names=[(i['name'], i['length']) for i in info],
                              bridge=any(i['bridge'] for i in info),
                              road=sum(i['length'] for i in info if i['road']))
    eadj = {}
    for eid, e in edges.items():
        if e['a'] == e['b']:
            continue
        eadj.setdefault(e['a'], []).append((eid, e['b']))
        eadj.setdefault(e['b'], []).append((eid, e['a']))
    return edges, eadj


def dijkstra(eadj, edges, src, dst, used_e, used_n):
    dist, prev, heap = {src: 0.0}, {}, [(0.0, src)]
    while heap:
        d, u = heapq.heappop(heap)
        if u == dst:
            break
        if d > dist[u]:
            continue
        for eid, v in eadj.get(u, ()):
            if eid in used_e:   # a street is driven once
                continue
            c = edges[eid]['cost'] + (150 if v in used_n and v != dst else 0)
            nd = d + c
            if nd < dist.get(v, 1e18):
                dist[v] = nd
                prev[v] = (u, eid)
                heapq.heappush(heap, (nd, v))
    if dst not in dist:
        return None
    path, u = [], dst
    while u != src:
        u, eid = prev[u][0], prev[u][1]
        path.append(eid)
    return path[::-1]


def resample(pts, step):
    out = [pts[0]]
    carry = 0.0
    for p, q in zip(pts, pts[1:] + pts[:1]):
        seg = math.dist(p, q)
        t = step - carry
        while t <= seg:
            out.append((p[0] + (q[0] - p[0]) * t / seg, p[1] + (q[1] - p[1]) * t / seg))
            t += step
        carry = seg - (t - step)
    if math.dist(out[-1], out[0]) < step * 0.5:
        out.pop()
    return out


def smooth(pts, field, passes=6):
    """moving average along the closed line, then each point nudged back off walls"""
    p = np.array(pts)
    for _ in range(passes):
        p = (np.roll(p, 1, 0) + 2 * p + np.roll(p, -1, 0)) / 4
        p = np.array([field.nudge(x, y, CLEAR_NODE, 1.0) for x, y in p])
    return [tuple(v) for v in p]


def simulate(pts):
    """lap time of a bot steering at a point 7 m ahead, with game.js turning and speed rules"""
    P = np.array(pts)
    n = len(P)
    x, y = P[0]
    ang = math.atan2(P[1][1] - y, P[1][0] - x)
    idx, t, dt, travelled = 0, 0.0, 1 / 60, 0
    look = int(7 / STEP)
    while t < 300:
        # nearest point a little ahead of the last one
        best, bi = 1e9, idx
        for k in range(idx, idx + 12):
            d = (P[k % n][0] - x) ** 2 + (P[k % n][1] - y) ** 2
            if d < best:
                best, bi = d, k
        travelled += bi - idx
        idx = bi % n
        if travelled >= n:
            return t
        tx, ty = P[(idx + look) % n]
        target = math.atan2(ty - y, tx - x)
        diff = math.atan2(math.sin(target - ang), math.cos(target - ang))
        ang += max(-TURN_SPEED * dt, min(TURN_SPEED * dt, diff))
        diff = math.atan2(math.sin(target - ang), math.cos(target - ang))
        v = TANK_SPEED * max(0.0, math.cos(diff))
        x += math.cos(ang) * v * dt
        y += math.sin(ang) * v * dt
        t += dt
    return t


def corners(pts):
    """bends of the line: [{i: apex index, turn: radians, + = left}]"""
    P = np.array(pts)
    n = len(P)
    w = 3   # 6 m either side
    head = np.arctan2(np.roll(P, -1, 0)[:, 1] - P[:, 1], np.roll(P, -1, 0)[:, 0] - P[:, 0])
    turn = np.angle(np.exp(1j * (np.roll(head, -w) - np.roll(head, w))))   # heading change over 12 m around i
    bend = np.abs(turn) > math.radians(28)
    out = []
    if bend.all():
        return out
    i0 = int(np.argmin(bend))   # start scanning outside a bend so none is split at the seam
    k = 0
    while k < n:
        i = (i0 + k) % n
        if not bend[i]:
            k += 1
            continue
        run = []
        while k < n and bend[(i0 + k) % n]:
            run.append((i0 + k) % n)
            k += 1
        apex = max(run, key=lambda j: abs(turn[j]))
        total = float(np.angle(np.exp(1j * (head[(run[-1] + w) % n] - head[(run[0] - w) % n]))))
        if abs(total) > math.radians(30):
            out.append({'i': int(apex), 'turn': round(total, 2), 'from': int(run[0]), 'to': int(run[-1])})
    return out


def loop_names(eids, edges):
    order, total = [], {}
    for eid in eids:
        for name, length in edges[eid]['names']:
            if not name:
                continue
            if name not in total:
                order.append(name)
            total[name] = total.get(name, 0) + length
    big = [n for n in order if total[n] >= 60]
    big.sort(key=lambda n: -total[n])
    top = big[:3]
    return [n for n in order if n in top]


def walk_route(route, start, edges, pos):
    """node positions along a route of edges from start, or None unless it is one closed loop"""
    cur, seq, pts = start, [], []
    for eid in route:
        e = edges[eid]
        ns = e['nodes'] if e['a'] == cur else e['nodes'][::-1]
        if ns[0] != cur:
            return None
        seq.append(cur)
        pts += [pos[u] for u in ns[:-1]]
        cur = ns[-1]
    if cur != start or max(seq.count(u) for u in seq) > 2:   # through a junction at most twice: a crossing
        return None
    return pts


def route_through(anchors, edges, eadj):
    used_e, used_n, route = set(), set(), []
    for a, b in zip(anchors, anchors[1:] + anchors[:1]):
        leg = dijkstra(eadj, edges, a, b, used_e, used_n)
        if leg is None:
            return None
        route += leg
        used_e.update(leg)
        for eid in leg:
            used_n.update((edges[eid]['a'], edges[eid]['b']))
    return route if len(set(route)) == len(route) else None


def candidates(pos, edges, eadj, rng, trials):
    """Loops through 4-7 anchors on a jittery walk around a ring, or two smaller rings joined at one junction
    (a figure eight: the track crosses itself there)."""
    nodes = list(eadj)
    xy = np.array([pos[u] for u in nodes])
    hub = nodes[int(np.argmin((xy[:, 0] - MIDDLE[0]) ** 2 + (xy[:, 1] - MIDDLE[1]) ** 2))]

    def ring(start, k, span):
        """k-1 more anchors around a jittered polygon with start as one corner, or None"""
        out, (x0, y0) = [], pos[start]
        a = rng.uniform(0, 2 * math.pi)
        for i in range(1, k):
            a += 2 * math.pi / k + rng.uniform(-0.7, 0.7)
            x0, y0 = x0 + math.cos(a) * span * rng.uniform(0.6, 1.3), y0 + math.sin(a) * span * rng.uniform(0.6, 1.3)
            j = int(np.argmin((xy[:, 0] - x0) ** 2 + (xy[:, 1] - y0) ** 2))
            if math.dist(xy[j], (x0, y0)) > 60:
                return None
            out.append(nodes[j])
            x0, y0 = xy[j]
        return out

    out = []
    for trial in range(trials):
        if trial % 4 == 0:
            first = hub
        else:   # evenly over the map: street nodes are denser north of the river
            px, py = rng.uniform(120, 900), rng.uniform(120, 900)
            first = nodes[int(np.argmin((xy[:, 0] - px) ** 2 + (xy[:, 1] - py) ** 2))]
        if rng.random() < 0.4:   # figure eight
            a, b = ring(first, rng.choice((3, 4)), rng.uniform(110, 200) * SPAN), ring(first, rng.choice((3, 4)), rng.uniform(110, 200) * SPAN)
            if not a or not b:
                continue
            anchors = [first] + a + [first] + b
            if len(set(anchors)) != len(anchors) - 1:
                continue
        else:
            k = rng.choice((4, 5, 5, 6, 7))
            rest = ring(first, k, rng.uniform(140, 300) * SPAN)
            if not rest:
                continue
            anchors = [first] + rest
            if len(set(anchors)) != k:
                continue
        route = route_through(anchors, edges, eadj)
        if not route:
            continue
        pts = walk_route(route, anchors[0], edges, pos)
        length = sum(edges[eid]['length'] for eid in route)
        if pts and LAP_LENGTH[0] < length < LAP_LENGTH[1]:
            out.append(dict(route=route, pts=pts, length=length))
    return out


def crossings(pts):
    """indices where the line passes within 6 m of a part of itself more than 40 m further along"""
    P = np.array(pts)
    n = len(P)
    d = np.hypot(P[:, None, 0] - P[None, :, 0], P[:, None, 1] - P[None, :, 1])
    k = np.abs(np.arange(n)[:, None] - np.arange(n)[None, :])
    k = np.minimum(k, n - k)
    return (d < 6) & (k * STEP > 40)


def side_by_side(pts):
    """metres of the longest stretch running alongside another part of the loop (within SIDE_DIST, more than
    40 m further along, heading the same way or back within ~37 degrees); a crossing counts a few metres"""
    P = np.array(pts)
    n = len(P)
    D = np.roll(P, -1, 0) - np.roll(P, 1, 0)
    D /= np.linalg.norm(D, axis=1)[:, None] + 1e-9
    d = np.hypot(P[:, None, 0] - P[None, :, 0], P[:, None, 1] - P[None, :, 1])
    k = np.abs(np.arange(n)[:, None] - np.arange(n)[None, :])
    k = np.minimum(k, n - k)
    side = ((d < SIDE_DIST) & (k * STEP > 40) & (np.abs(D @ D.T) > 0.8)).any(axis=1)
    if side.all():
        return n * STEP
    best = run = 0
    for v in np.concatenate([side, side]):
        run = run + 1 if v else 0
        best = max(best, run)
    return best * STEP


def doubles_back(pts, close):
    """does the line come within `close` metres of where it was 30 to 130 metres before"""
    P = np.array(pts)
    for k in range(int(30 / STEP), int(130 / STEP)):
        if (np.hypot(*(P - np.roll(P, k, 0)).T) < close).any():
            return True
    return False


def pick_start(pts, cross):
    """rotate the loop so it starts on the straightest stretch (grid behind, 40 m ahead) away from crossings"""
    P = np.array(pts)
    n = len(P)
    head = np.arctan2(np.roll(P, -1, 0)[:, 1] - P[:, 1], np.roll(P, -1, 0)[:, 0] - P[:, 0])
    near_cross = cross.any(axis=1)
    back, ahead = int(30 / STEP), int(40 / STEP)
    best, bi = 1e9, 0
    for i in range(n):
        idx = [(i + j) % n for j in range(-back, ahead)]
        if near_cross[idx].any():
            continue
        h = head[idx]
        bend = float(np.abs(np.angle(np.exp(1j * (h - head[i])))).max())
        if bend < best:
            best, bi = bend, i
    return pts[bi:] + pts[:bi]


def finish(c, edges, field):
    pts = smooth(resample(c['pts'], STEP), field)
    pts = resample(pts, STEP)
    clear = [field.at(x, y) for x, y in pts]
    if min(clear) < CLEAR_MIN:
        return None
    if side_by_side(pts) > SIDE_MAX:
        return None
    if doubles_back(pts, maps.pick().get('hairpin', 0)):
        return None
    cross = crossings(pts)
    c['crosses'] = bool(cross.any())
    pts = pick_start(pts, cross)
    clear = [field.at(x, y) for x, y in pts]
    c['pts'], c['clear'] = pts, clear
    c['time'] = simulate(pts)
    c['corners'] = corners(pts)
    L = sum(edges[e]['length'] for e in c['route'])
    named = sum(l for e in c['route'] for n, l in edges[e]['names'] if n) / L
    road = sum(edges[e]['road'] for e in c['route']) / L
    bridge = any(edges[e]['bridge'] for e in c['route'])
    width = min(np.mean(clear), 7) / 7
    per_km = len(c['corners']) / (len(pts) * STEP / 1000)
    c['score'] = (min(per_km, 16) * 0.12 + named * 0.6 + road * 0.4 + width * 0.3 + (0.3 if bridge else 0)
                  + (0.25 if c['crosses'] else 0))
    c['bridge'] = bridge
    c['names'] = loop_names(c['route'], edges)
    return c


SHARED = SEARCH = None


def search(seed):
    return candidates(*SEARCH, random.Random(seed), 7000)


def finish_shared(c):
    return finish(c, *SHARED)


def main():
    size = json.load(open(os.path.join(root, 'map.json')))['size']
    streets = json.load(open(os.path.join(root, 'streets.json')))
    field = Field(os.path.join(root, 'collision.png'))
    pos, adj, seg_info = build_graph(streets, field, size)
    edges, eadj = contract(pos, adj, seg_info)
    print('graph:', len(adj), 'nodes,', len(edges), 'edges,', round(sum(e['length'] for e in edges.values())), 'm')
    searches = maps.pick().get('searches')
    if searches:   # side by side, each with its own seed
        global SEARCH
        SEARCH = (pos, edges, eadj)
        with multiprocessing.get_context('fork').Pool(searches) as pool:
            cands = [c for found in pool.map(search, range(searches)) for c in found]
        cands = list({frozenset(c['route']): c for c in cands}.values())
    else:
        cands = candidates(pos, edges, eadj, random.Random(7), 40000)
    print('loops:', len(cands))
    done = []
    # one process per core but two, sharing edges and field by fork; the order, and so the result, stays the same
    global SHARED
    SHARED = (edges, field)
    with multiprocessing.get_context('fork').Pool(max(1, (os.cpu_count() or 2) - 2)) as pool:
        finished = pool.map(finish_shared, cands, chunksize=16)
    for c in finished:
        if c and LAP_TIME[0] <= c['time'] <= LAP_TIME[1]:
            done.append(c)
    print('in lap time:', len(done))
    done.sort(key=lambda c: -c['score'])

    def near_middle(c):
        return min(math.dist(p, MIDDLE) for p in c['pts']) < 15

    for c in done:
        P = np.array(c['pts'])
        c['centre'] = P.mean(axis=0)
    print('candidate centres (S half / N half):', sum(c['centre'][1] < 512 for c in done), '/',
          sum(c['centre'][1] >= 512 for c in done))

    def shared(c, o):
        return sum(edges[e]['length'] for e in set(c['route']) & set(o['route'])) / min(c['length'], o['length'])

    # greedy: the best score, less for sharing streets with or sitting close to tracks already chosen
    if not done:
        sys.exit('no loops: are the streets wide enough? (tools/street_test.py)')
    chosen = [max(done, key=lambda c: (near_middle(c), c['score']))]
    while len(chosen) < TRACKS:
        best, best_v = None, -1e9
        for c in done:
            if any(c is o for o in chosen):
                continue
            sh = max(shared(c, o) for o in chosen)
            if sh > 0.4:
                continue
            crowd = max(math.exp(-math.dist(c['centre'], o['centre']) / 120) for o in chosen)
            v = c['score'] - 1.5 * sh - 0.8 * crowd
            if v > best_v:
                best, best_v = c, v
        if best is None:
            break
        chosen.append(best)
    out = []
    for k, c in enumerate(chosen):
        pts, clear = c['pts'], c['clear']
        n = len(pts)
        cps = list(range(0, n, int(50 / STEP)))   # a checkpoint every 50 m, the first is the start line
        out.append({
            'name': ' – '.join(c['names']) or f'Proga {k + 1}',
            'length': round(n * STEP),
            'botLap': round(c['time'], 1),
            'pts': [[round(x, 2), round(y, 2)] for x, y in pts],
            'clear': [round(v, 1) for v in clear],
            'corners': c['corners'],
            'checkpoints': cps,
        })
        print(f"{k + 1:2d}. {out[-1]['length']:5d} m  bot {c['time']:5.1f} s  corners {len(c['corners']):2d}{' x' if c['crosses'] else '  '}  "
              f"score {c['score']:.2f}  {out[-1]['name']}")
    with open(os.path.join(root, 'tracks.json'), 'w') as f:
        json.dump({'step': STEP, 'tracks': out}, f, separators=(',', ':'))
    if '--debug' in sys.argv:
        img = Image.open(os.path.join(root, 'ortho.jpg')).convert('RGB').resize((2048, 2048))
        d = ImageDraw.Draw(img)
        colors = ['#ff3b30', '#ffcc00', '#34c759', '#00c7be', '#0a84ff', '#bf5af2', '#ff9f0a', '#ff2d55',
                  '#ffffff', '#a2845e']
        for k, t in enumerate(out):
            P = [(x * 2, (size - y) * 2) for x, y in t['pts']]
            d.line(P + P[:1], fill=colors[k], width=5)
            d.text(P[0], str(k + 1), fill=colors[k])
        img.save(os.path.join(root, 'tracks_debug.png'))


if __name__ == '__main__':
    main()
