#!/usr/bin/env python3
"""V4.2: places all over Ljubljana a battle can start at (src/start.js draws three of them), each with its street's name.

    python3 tools/build_places.py RAW      after tools/build_city.py, which leaves fields.npz and streets.json in RAW
Writes data/city/places.json: [[street, x, y], ...] in the first map's coordinates, on open ground a tank can drive away from.
"""
import json
import math
import os
import random
import sys

import numpy as np

RAW, LO = sys.argv[1], -3584
z = np.load(os.path.join(RAW, 'fields.npz'))
R, W, G = z['R'], z['W'], z['G']
rng = random.Random(4)
found = []
for s in json.load(open(os.path.join(RAW, 'streets.json'))):
    if not s['name'] or s['kind'] in ('motorway', 'trunk', 'motorway_link', 'trunk_link', 'steps', 'path', 'track') or s.get('tunnel'):
        continue
    for (ax, ay), (bx, by) in zip(s['pts'], s['pts'][1:]):
        for k in range(int(math.dist((ax, ay), (bx, by)) // 20) + 1):
            t = rng.random()
            x, y = ax + (bx - ax) * t, ay + (by - ay) * t
            c, r = int((x - LO) * 2), int((y - LO) * 2)
            if not (240 <= c < R.shape[1] - 240 and 240 <= r < R.shape[0] - 240):
                continue
            if G[r, c] and R[r, c] - 128 >= 45 and W[r, c] - 128 >= 60:      # 4.5 m to a wall, 6 m to the water
                found.append((s['name'], round(x), round(y)))
rng.shuffle(found)
keep, cells = [], {}
for p in found:        # none closer than this to another; closer together in the old town, as its map is small
    gap = 75 if 0 < p[1] < 1024 and 0 < p[2] < 1024 else 130
    i, j = p[1] // 130, p[2] // 130
    if all(math.dist(p[1:], q[1:]) >= gap for a in (-1, 0, 1) for b in (-1, 0, 1) for q in cells.get((i + a, j + b), ())):
        keep.append(p)
        cells.setdefault((i, j), []).append(p)
out = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'data', 'city', 'places.json')
json.dump(keep, open(out, 'w'), ensure_ascii=False, separators=(',', ':'))
print(len(found), len(keep), 'streets', len({p[0] for p in keep}), 'old town', sum(60 < p[1] < 964 and 60 < p[2] < 964 for p in keep), os.path.getsize(out))
