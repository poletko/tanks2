#!/usr/bin/env python3
"""Check that a tank fits through the streets of a map: every OSM street in the built-up part, every half metre.

A street passes where the middle of a TANK_R circle, moved at most NUDGE metres sideways off the OSM centreline, keeps
MARGIN from the walls; and every street has to be reachable from the map's main square.
Prints OK, or the streets that are too narrow and exits with an error.

    python3 tools/street_test.py [--map piran]
"""
import json
import math
import os
import sys
from collections import deque

import numpy as np
from PIL import Image

import maps   # tools/maps.py

GRID_RES = 0.5
TANK_R = 1.05      # src/game.js
MARGIN = 0.3
NUDGE = 1.0
REACH_SHARE = 0.97   # of all street metres have to be reachable: a few end behind garden walls or on the map's edge


def main():
    m = maps.pick()
    data = json.load(open(os.path.join(m['dir'], 'map.json')))
    streets = json.load(open(os.path.join(m['dir'], 'streets.json')))
    px = np.array(Image.open(os.path.join(m['dir'], 'collision.png')).convert('RGB')).astype(np.float32)
    walls = np.flipud(px[:, :, 0] - 128) / 10   # row 0 = south
    field = np.minimum(walls, np.flipud(px[:, :, 2] - 128) / 10)
    n, size = field.shape[0], data['size']
    ok = field >= TANK_R + MARGIN - 0.05   # the file keeps tenths of a metre
    wide = walls >= TANK_R + MARGIN - 0.05   # steps down into the sea are wide enough, if wet
    reach = np.zeros_like(ok)
    start = (int(m['middle'][1] / GRID_RES), int(m['middle'][0] / GRID_RES))
    assert ok[start], 'the main square itself is blocked'
    reach[start] = True
    todo = deque([start])
    while todo:
        r, c = todo.popleft()
        for q in ((r + 1, c), (r - 1, c), (r, c + 1), (r, c - 1)):
            if 0 <= q[0] < n and 0 <= q[1] < n and ok[q] and not reach[q]:
                reach[q] = True
                todo.append(q)
    k = int(NUDGE / GRID_RES)
    total = got = 0
    narrow = []
    for s in streets:
        bad = 0
        for a, b in zip(s['pts'], s['pts'][1:]):
            steps = max(1, round(math.dist(a, b) / 0.5))
            for i in range(steps):
                x, y = (a[j] + (b[j] - a[j]) * (i + 0.5) / steps for j in (0, 1))
                if not (15 < x < size - 15 and 15 < y < size - 15):
                    continue
                r, c = int(y / GRID_RES), int(x / GRID_RES)
                near = (slice(r - k, r + k + 1), slice(c - k, c + k + 1))
                total += 1
                got += bool(reach[near].any())
                bad += not wide[near].any()
        if bad > 1:   # one sample alone is a street's end at a doorstep
            narrow.append((bad * 0.5, s))
    print(f'{len(streets)} streets, {total * 0.5 / 1000:.1f} km: {got / total:.1%} reachable from the main square, '
          f'{sum(b for b, _ in narrow):.0f} m too narrow')
    for bad, s in sorted(narrow, key=lambda v: -v[0])[:15]:
        x, y = s['pts'][len(s['pts']) // 2]
        print(f"  {bad:5.1f} m  {s['kind']} {s['name'] or s['id']} near ({x:.0f}, {y:.0f})")
    if m.get('street_clear') and narrow or got < total * (REACH_SHARE if m.get('street_clear') else 0):
        sys.exit('streets too narrow for a tank')
    print('OK')


if __name__ == '__main__':
    main()
