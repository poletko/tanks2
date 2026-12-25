#!/usr/bin/env python3
"""V4: ten race tracks each for the 3 x 3 and the 8 x 8 km map, spread over the whole of it (tools/build_tracks.py's way).

    python3 tools/build_city_tracks.py RAW 3|8      after tools/build_city.py, which leaves fields.npz and streets.json in RAW
Writes data/city/tracks_3.json or tracks_8.json, in the first map's coordinates.
"""
import json
import math
import os
import random
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import build_tracks as T   # noqa: E402

RAW, KM = sys.argv[1], int(sys.argv[2])
SIZE, LO, ALL = KM * 1024, 512 - KM * 512, -3584
LAP = (72, 118)       # a bot's seconds: a little longer than on the first map
TRIALS = 16000 if KM == 3 else 30000


def main():
    z = np.load(os.path.join(RAW, 'fields.npz'))
    a = round((LO - ALL) * 2)
    cut = np.s_[a:a + SIZE * 2, a:a + SIZE * 2]
    field = T.Field.__new__(T.Field)
    field.d = np.where(z['G'][cut] > 0, np.minimum(z['R'][cut], z['W'][cut]).astype(np.float32) - 128, -10) / 10
    field.n = field.d.shape[0]
    field.d = [r for r in field.d]      # plain rows: single cells are read faster
    d = np.stack(field.d)

    class Fast:       # Field.at for Python floats
        n = field.n

        def at(self, x, y):
            gx, gy = x * 2 - 0.5, y * 2 - 0.5
            if gx < 0 or gy < 0 or gx > self.n - 1 or gy > self.n - 1:
                return -1.0
            c, r = min(int(gx), self.n - 2), min(int(gy), self.n - 2)
            fx, fy = gx - c, gy - r
            p, q, s, t = d.item(r, c), d.item(r, c + 1), d.item(r + 1, c), d.item(r + 1, c + 1)
            m, k = p + (q - p) * fx, s + (t - s) * fx
            return m + (k - m) * fy
        grad, nudge, min_along = T.Field.grad, T.Field.nudge, T.Field.min_along
    field = Fast()
    streets = json.load(open(os.path.join(RAW, 'streets.json')))
    keep = []
    for s in streets:
        s['pts'] = [[p[0] - LO, p[1] - LO] for p in s['pts']]
        if any(20 < p[0] < SIZE - 20 and 20 < p[1] < SIZE - 20 for p in s['pts']):
            keep.append(s)
    T.TROMOSTOVJE = (490 - LO, 555 - LO)
    pos, adj, info = T.build_graph(keep, field, SIZE)
    edges, eadj = T.contract(pos, adj, info)
    print('graph', len(adj), 'nodes', len(edges), 'edges', flush=True)
    cands = T.candidates(pos, edges, eadj, random.Random(11), TRIALS, SIZE, 1.35, (1700, 3400))
    print('loops', len(cands), flush=True)
    random.Random(3).shuffle(cands)
    done = []
    for c in cands[:3500]:
        c = T.finish(c, edges, field)
        if c and LAP[0] <= c['time'] <= LAP[1] and c['names']:
            c['centre'] = np.array(c['pts']).mean(axis=0)
            done.append(c)
    print('good', len(done), flush=True)
    near = SIZE / 6
    chosen = [max(done, key=lambda c: (min(math.dist(p, T.TROMOSTOVJE) for p in c['pts']) < 25, c['score']))]
    while len(chosen) < 10:
        def value(c):
            crowd = max(math.exp(-math.dist(c['centre'], o['centre']) / near) for o in chosen)
            same = max(sum(edges[e]['length'] for e in set(c['route']) & set(o['route'])) / c['length'] for o in chosen)
            edge = math.dist(c['centre'], T.TROMOSTOVJE) / SIZE       # a little rather nearer the middle
            return c['score'] - 2.5 * crowd - 2 * same - 0.3 * edge
        chosen.append(max((c for c in done if not any(c is o for o in chosen)), key=value))
    out = []
    for c in chosen:
        n = len(c['pts'])
        out.append({'name': ' – '.join(c['names']), 'length': round(n * T.STEP), 'botLap': round(c['time'], 1),
                    'pts': [[round(x + LO, 2), round(y + LO, 2)] for x, y in c['pts']], 'clear': [round(v, 1) for v in c['clear']],
                    'corners': c['corners'], 'checkpoints': list(range(0, n, int(50 / T.STEP)))})
        print(out[-1]['length'], 'm', out[-1]['botLap'], 's', [round(v + LO) for v in c['centre']], out[-1]['name'], flush=True)
    json.dump({'step': T.STEP, 'tracks': out}, open(os.path.join(T.root, 'city', f'tracks_{KM}.json'), 'w'), separators=(',', ':'))


main()
