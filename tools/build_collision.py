#!/usr/bin/env python3
"""Precompute collision fields from data/map.json into data/collision.png.

Obstacles are rasterised at GRID_RES metres per pixel and turned into signed distance fields
(positive = free, negative = inside an obstacle), clamped to +-12.8 m and stored as
128 + round(d * 10) in three channels:
    R: tanks  (buildings; passages through buildings are open)
    G: shells (the same buildings)
    B: water  (the river minus bridges: a tank whose centre goes over it falls in)
Row 0 of the image is the north edge, like the orthophoto tiles.

Narrow streets a tank could drive into but not through are widened first (see widen_narrow_streets);
data/streets.json (from tools/fetch_map.py) says where the streets are. Pass --debug to also write
data/narrow_debug.png with the widened cells in red.

    python3 tools/build_collision.py [--debug]
"""
import json
import os
import sys
from collections import deque

import numpy as np
from PIL import Image, ImageDraw

GRID_RES = 0.5
K = 26            # cells searched sideways; distances beyond ~13 m are clamped anyway
TANK_R = 1.05     # src/game.js TANK_R
CLEAR = TANK_R + 0.35   # centre clearance a widened street gets
MIN_GAP = 1.4     # metres: gaps narrower than this are slivers between buildings, not streets
NEAR_STREET = 4.0   # metres from an OSM street centreline that a narrow passage has to be


def rasterise(data, n, layers):
    """layers: list of (kind, items, value) drawn in order onto a 0/1 mask."""
    img = Image.new('L', (n, n), 0)
    d = ImageDraw.Draw(img)
    size = data['size']
    P = lambda pts: [(x / GRID_RES, (size - y) / GRID_RES) for x, y in pts]
    for kind, items, value in layers:
        for it in items:
            if kind == 'poly':
                for ring in it['o']:
                    d.polygon(P(ring), fill=value)
                for ring in it['i']:   # courtyards and islands
                    d.polygon(P(ring), fill=1 - value)
            else:
                d.line(P(it['pts']), fill=value, width=max(1, round(it['w'] / GRID_RES)), joint='curve')
    return np.array(img, dtype=np.uint8)


def dist_to(mask):
    """Euclidean distance (cells) from every cell to the nearest cell where mask is true, capped near K."""
    n_r, n_c = mask.shape
    big = 1e6
    # 1D distance along columns, forward and backward scans
    g = np.where(mask, 0.0, big)
    for r in range(1, n_r):
        g[r] = np.minimum(g[r], g[r - 1] + 1)
    for r in range(n_r - 2, -1, -1):
        g[r] = np.minimum(g[r], g[r + 1] + 1)
    g2 = np.minimum(g, K + 1) ** 2
    # then along rows: min over horizontal offsets of g^2 + dx^2
    best = g2.copy()
    pad = np.full((n_r, n_c + 2 * K), float((K + 1) ** 2))
    pad[:, K:K + n_c] = g2
    for dx in range(1, K + 1):
        best = np.minimum(best, np.minimum(pad[:, K - dx:K - dx + n_c], pad[:, K + dx:K + dx + n_c]) + dx * dx)
    return np.sqrt(best)


def sdf(mask):
    wall = mask.astype(bool)
    out = (dist_to(wall) - 0.5) * GRID_RES
    inside = -(dist_to(~wall) - 0.5) * GRID_RES
    return np.where(wall, inside, out)


def encode(d):
    return np.clip(np.round(d * 10) + 128, 0, 255).astype(np.uint8)


def shifted(a, dr, dc, fill):
    """a moved so that out[r, c] = a[r + dr, c + dc]"""
    out = np.full_like(a, fill)
    n_r, n_c = a.shape
    out[max(0, -dr):n_r - max(0, dr), max(0, -dc):n_c - max(0, dc)] = \
        a[max(0, dr):n_r - max(0, -dr), max(0, dc):n_c - max(0, -dc)]
    return out


def dilate(mask, steps=1):
    out = mask.copy()
    for _ in range(steps):
        m = out.copy()
        for dr in (-1, 0, 1):
            for dc in (-1, 0, 1):
                if dr or dc:
                    m |= shifted(out, dr, dc, False)
        out = m
    return out


def components(mask):
    """8-connected components of a sparse mask, as lists of (r, c)"""
    left = set(zip(*np.nonzero(mask)))
    comps = []
    while left:
        start = left.pop()
        comp, todo = [start], deque([start])
        while todo:
            r, c = todo.popleft()
            for dr in (-1, 0, 1):
                for dc in (-1, 0, 1):
                    q = (r + dr, c + dc)
                    if q in left:
                        left.remove(q)
                        comp.append(q)
                        todo.append(q)
        comps.append(comp)
    return comps


def end_groups(cells, min_apart):
    """cluster cells (gaps up to 3 cells join) and return the cluster centres, merged when closer than min_apart"""
    left = set(cells)
    centres = []
    while left:
        start = left.pop()
        group, todo = [start], deque([start])
        while todo:
            r, c = todo.popleft()
            for dr in range(-3, 4):
                for dc in range(-3, 4):
                    q = (r + dr, c + dc)
                    if q in left:
                        left.remove(q)
                        group.append(q)
                        todo.append(q)
        centres.append(np.mean(group, axis=0))
    merged = []
    for p in centres:
        if all(np.hypot(*(p - m)) >= min_apart for m in merged):
            merged.append(p)
    return merged


def widen_narrow_streets(buildings, water, near_street):
    """Carve buildings back around the narrow parts of streets that connect two drivable areas.

    A tank (radius TANK_R) fits where the distance to the nearest wall is at least TANK_R. Cells on the
    middle line of a passage (local maxima of that distance) where it is between MIN_GAP / 2 and CLEAR, near
    an OSM street, form the narrow stretches. A stretch that opens into drivable space at two separate ends
    is a street the tank could enter but never get through: buildings within CLEAR of its middle line are
    removed. Dead ends and the corners of squares open at one end only and are left alone. Water is never
    carved, so a narrow strip along the river may need a few passes.
    """
    carved_total = np.zeros_like(buildings, dtype=bool)
    streets = 0
    for _ in range(4):
        wall = buildings | water
        d = (dist_to(wall) - 0.5) * GRID_RES
        ridge = np.zeros_like(wall)
        for dr, dc in ((0, 1), (1, 0), (1, 1), (1, -1)):
            ridge |= (d >= shifted(d, dr, dc, -1.0)) & (d >= shifted(d, -dr, -dc, -1.0))
        narrow = ~wall & (d >= MIN_GAP / 2) & (d < CLEAR)
        candidates = dilate(ridge & narrow & near_street) & narrow
        roomy = dilate(~wall & (d >= CLEAR))
        carve = np.zeros_like(wall)
        for comp in components(candidates):
            ends = [p for p in comp if roomy[p]]
            if len(end_groups(ends, 3.0 / GRID_RES)) < 2:
                continue
            rows, cols = zip(*comp)
            carve[rows, cols] = True
            streets += 1
        if not carve.any():
            break
        carve = (dist_to(carve) <= (CLEAR + 0.25) / GRID_RES) & buildings
        buildings = buildings & ~carve
        carved_total |= carve
    return buildings, carved_total, streets


def main():
    root = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'data')
    data = json.load(open(os.path.join(root, 'map.json')))
    streets = json.load(open(os.path.join(root, 'streets.json')))
    n = round(data['size'] / GRID_RES)
    buildings = rasterise(data, n, [('poly', data['buildings'], 1), ('line', data['passages'], 0)]).astype(bool)
    water = rasterise(data, n, [('poly', data['water'], 1), ('poly', data['bridgeAreas'], 0),
                                ('line', data['bridgeLines'], 0)]).astype(bool)
    near = rasterise(data, n, [('line', [{'pts': s['pts'], 'w': NEAR_STREET * 2} for s in streets], 1)]).astype(bool)
    buildings, carved, count = widen_narrow_streets(buildings, water, near)
    rgb = np.stack([encode(sdf(buildings)), encode(sdf(buildings)), encode(sdf(water))], axis=-1)
    Image.fromarray(rgb, 'RGB').save(os.path.join(root, 'collision.png'), optimize=True)
    print('collision.png', n, 'x', n, '· buildings', round(buildings.mean() * 100, 1), '% · water',
          round(water.mean() * 100, 1), '% · widened', count, 'narrow stretches,', round(carved.sum() * GRID_RES ** 2),
          'm² of buildings carved')
    if '--debug' in sys.argv:
        img = np.array(Image.open(os.path.join(root, 'ortho.jpg')).convert('RGB').resize((n, n)))
        img[buildings] = img[buildings] // 2
        img[carved] = [255, 40, 40]
        img[water] = img[water] // 3 + [0, 0, 120]
        Image.fromarray(img.astype(np.uint8)).save(os.path.join(root, 'narrow_debug.png'))


if __name__ == '__main__':
    main()
