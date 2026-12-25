#!/usr/bin/env python3
"""V4: the whole of Ljubljana in squares of 256 m for src/city.js, from what tools/get_ljubljana.py downloaded.

    python3 tools/build_city.py RAW [--only i0,i1,j0,j1]      RAW holds osm/*.json.gz and photo/*.jpg

Coordinates are those of the first map (metres, (0, 0) its south-west corner), so its castle and tracks fit; the big map
reaches from -3584 to 4608. Square (i, j) begins at (256 i, 256 j); its files are called i-2_j-2, as the photos are.
Writes data/city/:
  photo/    copied: the middle 3 km only (the others go from the Mac to the server directly)
  field/    512 x 512 pictures, 0.5 m a pixel, row 0 north: R 128 + 10 * metres to the nearest wall (negative inside),
            G 255 where a tank can get to from Tromostovje, B 128 + 10 * metres to the water (negative in it)
  plan.png  the whole of it drawn, 4 m a pixel: the overview in the game, and the ground where a photo is missing
  houses/   {id: [{o, i, h, k, rt}]} as in the old map.json; a house belongs to the square of its middle
Inside the first map everything is as in V3: its houses, its widened streets and its corrections by hand.
"""
import glob
import gzip
import json
import math
import os
import shutil
import sys

import cv2
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import fetch_map as F       # noqa: E402  local(), build(), build_streets()
import build_collision as B   # noqa: E402  constants, end_groups()

DATA = os.path.join(HERE, '..', 'data')
RAW = sys.argv[1]
RES, SQ = 0.5, 256
LO, HI = -3584, 4608
N = round((HI - LO) / RES)          # cells along a side
CAP = 13.5 / RES


def load():
    seen = {}
    for f in sorted(glob.glob(os.path.join(RAW, 'osm', '*.json.gz'))):
        for e in json.load(gzip.open(f, 'rt', encoding='utf-8')):
            seen[(e['type'], e['id'])] = e
    els = list(seen.values())
    ways = [e for e in els if 'highway' in e.get('tags', {})]
    under = lambda t: t.get('location') == 'underground' or str(t.get('layer', '0')).startswith('-') and 'building' in t
    data = F.build([e for e in els if not under(e.get('tags', {}))])
    tags = {e['type'][0] + str(e['id']): e['tags'] for e in els if 'building' in e.get('tags', {})}
    return data, F.build_streets(ways), tags


def px(pts):
    """metres to cells of the big picture (row 0 = south), in 1/16 cells for cv2"""
    a = (np.asarray(pts, dtype=np.float64) - LO) / RES - 0.5
    return np.round(a * 16).astype(np.int32)


def fill(img, items):
    for it in items:
        cv2.fillPoly(img, [px(r) for r in it['o']], 1, cv2.LINE_8, 4)
        if it['i']:
            # yards and islands: only where this very polygon has them
            pts = [px(r) for r in it['i']]
            cv2.fillPoly(img, pts, 0, cv2.LINE_8, 4)


def lines(img, items, value):
    for it in items:
        cv2.polylines(img, [px(it['pts'])], False, value, max(1, round(it['w'] / RES)), cv2.LINE_8, 4)


def dist(mask):
    """cells to the nearest cell where mask is not 0"""
    return np.minimum(cv2.distanceTransform((mask == 0).astype(np.uint8), cv2.DIST_L2, cv2.DIST_MASK_PRECISE), CAP)


def widen(wall, water, near):
    """build_collision.widen_narrow_streets for a block, with cv2"""
    walls, count = wall.copy(), 0
    k3 = np.ones((3, 3), np.uint8)
    for _ in range(4):
        d = (dist(walls | water) - 0.5) * RES
        p = np.pad(d, 1, constant_values=-1)
        ridge = np.zeros_like(walls, dtype=bool)
        for dr, dc in ((0, 1), (1, 0), (1, 1), (1, -1)):
            a = p[1 + dr:p.shape[0] - 1 + dr, 1 + dc:p.shape[1] - 1 + dc]
            b = p[1 - dr:p.shape[0] - 1 - dr, 1 - dc:p.shape[1] - 1 - dc]
            ridge |= (d >= a) & (d >= b)
        narrow = (walls | water) == 0
        narrow &= (d >= B.MIN_GAP / 2) & (d < B.CLEAR)
        cand = cv2.dilate((ridge & narrow & (near > 0)).astype(np.uint8), k3) & narrow
        roomy = cv2.dilate((((walls | water) == 0) & (d >= B.CLEAR)).astype(np.uint8), k3)
        n, lab, st, _ = cv2.connectedComponentsWithStats(cand.astype(np.uint8), connectivity=8)
        ends = {}
        for r, c in zip(*np.nonzero(cand & roomy)):
            ends.setdefault(lab[r, c], []).append((int(r), int(c)))
        good = np.zeros(n, np.uint8)
        for q, cells in ends.items():
            if len(cells) > 1 and len(B.end_groups(cells, 3.0 / RES)) >= 2:
                good[q] = 1
        if not good.any():
            break
        count += int(good.sum())
        walls[(dist(good[lab]) <= (B.CLEAR + 0.25) / RES) & (walls > 0)] = 0
    return walls, count


def middle(b):
    r = b['o'][0]
    return sum(p[0] for p in r) / len(r), sum(p[1] for p in r) / len(r)


TALL = {'apartments', 'commercial', 'office', 'industrial', 'retail', 'warehouse', 'hospital', 'university', 'school',
        'public', 'hotel', 'dormitory', 'government', 'parking', 'service', 'stadium', 'sports_hall', 'sports_centre', 'train_station'}


def plan(walls, water, streets, path):
    """2048 x 2048, north up"""
    small = lambda m: cv2.resize(m * 255, (2048, 2048), interpolation=cv2.INTER_AREA).astype(np.float32)[:, :, None] / 255
    img = np.empty((2048, 2048, 3), np.float32)
    img[:] = (0x72, 0x8f, 0x7e)      # BGR
    roads = np.zeros((4096, 4096), np.uint8)
    big = np.zeros((4096, 4096), np.uint8)
    wide = {'motorway': 9, 'trunk': 8, 'primary': 7, 'secondary': 6, 'tertiary': 5, 'residential': 3, 'unclassified': 3, 'living_street': 3, 'pedestrian': 4}
    for s in streets:
        w = wide.get(s['kind'])
        if w:
            p = np.round((np.array(s['pts']) - LO) / 2 * 16).astype(np.int32)
            cv2.polylines(big if w > 4 else roads, [p], False, 1, w, cv2.LINE_8, 4)
    for m, col in ((roads, (0xa6, 0xb4, 0xb4)), (walls, (0x55, 0x5f, 0x6e)), (big, (0xc8, 0xe2, 0xee)), (water, (0xb0, 0x7c, 0x3e))):
        a = np.minimum(1, small(m) * (1.6 if m is water else 1))
        img = img * (1 - a) + np.float32(col) * a
    cv2.imwrite(path, (np.round(img[::-1] / 6) * 6).clip(0, 255).astype(np.uint8), [cv2.IMWRITE_PNG_COMPRESSION, 9])


def tile_share(rgb):
    import roof_colors
    return roof_colors.tile_share(rgb)


def main():
    out = os.path.join(DATA, 'city')
    for d in ('photo', 'field', 'houses'):
        os.makedirs(os.path.join(out, d), exist_ok=True)
    old = json.load(open(os.path.join(DATA, 'map.json')))
    fix = json.load(open(os.path.join(DATA, 'corrections.json')))
    data, streets, tags = load()
    print({k: len(v) for k, v in data.items()}, 'streets', len(streets))

    # houses: the first map's own inside and at its edge, the new ones elsewhere
    ids = {b['id'] for b in old['buildings']}

    def inside(b):
        xs, ys = zip(*b['o'][0])
        return max(xs) > 0 and min(xs) < 1024 and max(ys) > 0 and min(ys) < 1024
    houses = [b for b in old['buildings']] + [b for b in data['buildings'] if b['id'] not in ids and not inside(b)]
    for b in houses:
        if b['id'] in fix['heights']:
            b['h'] = fix['heights'][b['id']]

    walls = np.zeros((N, N), np.uint8)
    # yards are punched out of one house at a time, so a neighbour inside a yard stays
    plain, holed = [b for b in houses if not b['i']], [b for b in houses if b['i']]
    fill(walls, holed)
    fill(walls, plain)
    lines(walls, data['passages'], 0)
    water = np.zeros((N, N), np.uint8)
    fill(water, data['water'])
    fill_bridges = np.zeros((N, N), np.uint8)
    fill(fill_bridges, data['bridgeAreas'])
    lines(fill_bridges, data['bridgeLines'], 1)
    water[fill_bridges > 0] = 0
    del fill_bridges
    near = np.zeros((N, N), np.uint8)
    lines(near, [{'pts': s['pts'], 'w': B.NEAR_STREET * 2} for s in streets], 1)

    # narrow streets, a kilometre at a time with room around
    total, S, M = 0, 2048, 256
    before = walls.copy()
    for r in range(0, N, S):
        for c in range(0, N, S):
            r0, c0, r1, c1 = max(0, r - M), max(0, c - M), min(N, r + S + M), min(N, c + S + M)
            w, n = widen(before[r0:r1, c0:c1], water[r0:r1, c0:c1], near[r0:r1, c0:c1])
            walls[r:r + S, c:c + S] = w[r - r0:r - r0 + S, c - c0:c - c0 + S]
            total += n
        print('widened up to row', r, total, flush=True)
    del before, near

    # the first map exactly as it is
    img = np.flipud(cv2.cvtColor(cv2.imread(os.path.join(DATA, 'collision.png')), cv2.COLOR_BGR2RGB)).astype(np.int16)
    o = round(-LO / RES)
    inner, wet = (img[:, :, 0] < 128).astype(np.uint8), (img[:, :, 2] < 128).astype(np.uint8)
    walls[o:o + 2048, o:o + 2048], water[o:o + 2048, o:o + 2048] = inner, wet
    for a in fix['areas']:
        cv2.fillPoly(walls, [px(a['pts'])], 0 if a['kind'] == 'open' else 1, cv2.LINE_8, 4)

    def field(mask):
        d = np.where(mask > 0, -(dist(mask == 0) - 0.5) * RES, (dist(mask) - 0.5) * RES)
        return np.clip(np.round(d * 10) + 128, 0, 255).astype(np.uint8)
    R, W = field(walls), field(water)
    same = np.abs(R[o + 40:o + 2008, o + 40:o + 2008].astype(int) - img[40:2008, 40:2008, 0])
    print('first map: cells of the wall field off by more than 0.2 m:', round(float((same > 2).mean()) * 100, 3), '%')

    # where a tank can get to: game.js Game.updateReach (0.3 m more than its radius)
    lim = 128 + round((B.TANK_R + 0.3) * 10)
    free = ((R > lim) & (W > lim)).astype(np.uint8)
    seed = (round((555 - LO) / RES), round((490 - LO) / RES))
    if not free[seed]:
        rr, cc = np.nonzero(free[seed[0] - 40:seed[0] + 40, seed[1] - 40:seed[1] + 40])
        k = np.argmin((rr - 40) ** 2 + (cc - 40) ** 2)
        seed = (seed[0] - 40 + rr[k], seed[1] - 40 + cc[k])
    cv2.floodFill(free, None, (int(seed[1]), int(seed[0])), 255, flags=4)
    G = np.where(free == 255, 255, 0).astype(np.uint8)
    print('reachable', round(float((G > 0).mean()) * 100, 1), '%')
    np.savez_compressed(os.path.join(RAW, 'fields.npz'), R=R, W=W, G=G)
    json.dump(streets, open(os.path.join(RAW, 'streets.json'), 'w'), separators=(',', ':'))

    plan(walls, water, streets, os.path.join(out, 'plan.png'))

    # roofs: how much is clay tiles, from the photo where there is one, else guessed from what the house is
    squares = {}
    cache = {}

    def photo(i, j):
        if (i, j) not in cache:
            if len(cache) > 40:
                cache.clear()
            p = os.path.join(RAW, 'photo', f'{i - 2}_{j - 2}.jpg')
            cache[i, j] = cv2.cvtColor(cv2.imread(p), cv2.COLOR_BGR2RGB) if os.path.exists(p) else None
        return cache[i, j]
    kept = 0
    for b in sorted(houses, key=lambda b: (int(middle(b)[0] // SQ), int(middle(b)[1] // SQ))):
        x, y = middle(b)
        i, j = math.floor(x / SQ), math.floor(y / SQ)
        if not (-14 <= i < 18 and -14 <= j < 18):
            continue
        if 'rt' not in b:
            pic = photo(i, j)
            if pic is not None:
                m = np.zeros((1024, 1024), np.uint8)
                cv2.fillPoly(m, [np.round([((p[0] - i * SQ) * 4, 1023 - (p[1] - j * SQ) * 4) for p in b['o'][0]]).astype(np.int32)], 1)
                b['rt'] = round(tile_share(pic[m > 0]), 2) if m.any() else 1.0
            else:
                b['rt'] = 0.0 if tags.get(b['id'], {}).get('building') in TALL else 1.0
        if 'h' not in b and b.get('k') != 'castle':
            t = tags.get(b['id'], {}).get('building', '')
            area = abs(cv2.contourArea(np.array(b['o'][0], np.float32)))
            far = not (0 <= x < 1024 and 0 <= y < 1024)
            if far and area >= 40:      # out of the old town: OSM has no height, so by what it is
                b['h'] = {'house': 7.5, 'detached': 7.5, 'residential': 8.5, 'semidetached_house': 7.5, 'terrace': 7.5, 'garage': 3, 'garages': 3,
                          'shed': 3, 'hut': 3, 'greenhouse': 3, 'farm_auxiliary': 5, 'barn': 6, 'apartments': 16, 'industrial': 9, 'warehouse': 9,
                          'retail': 7, 'church': 16, 'school': 10, 'kindergarten': 6}.get(t, 7.5 if area < 260 else 10)
        squares.setdefault((i, j), []).append(b)
        kept += 1
    print('houses', kept)
    for i in range(-14, 18):
        for j in range(-14, 18):
            name = f'{i - 2}_{j - 2}'
            r, c = round((j * SQ - LO) / RES), round((i * SQ - LO) / RES)
            tile = np.dstack([W[r:r + 512, c:c + 512], G[r:r + 512, c:c + 512], R[r:r + 512, c:c + 512]])[::-1]
            cv2.imwrite(os.path.join(out, 'field', name + '.png'), tile, [cv2.IMWRITE_PNG_COMPRESSION, 9])
            keep = [{k: b[k] for k in ('id', 'o', 'i', 'h', 'k', 'rt') if k in b} for b in squares.get((i, j), [])]
            with open(os.path.join(out, 'houses', name + '.json'), 'w') as f:
                json.dump(keep, f, separators=(',', ':'))
    for p in glob.glob(os.path.join(RAW, 'photo', '*.jpg')):
        shutil.copy(p, os.path.join(out, 'photo'))
    with open(os.path.join(out, 'city.json'), 'w') as f:
        json.dump({'attribution': old['attribution']}, f)


if __name__ == '__main__':
    main()
