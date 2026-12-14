#!/usr/bin/env python3
"""Measure every building's roof on the orthophoto: the share of it covered in orange-red clay tiles.

Adds `rt` (0-1) to each building in data/map.json. The game gives tall buildings without a tiled roof
(flat, grey, glass) modern facades and everything else old-town plaster. fetch_map.py runs this after
writing map.json; it can also be run on its own:

    python3 tools/roof_colors.py
"""
import json
import os

import numpy as np
from PIL import Image, ImageDraw

root = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'data')


def tile_share(rgb):
    """fraction of pixels that look like clay roof tiles: orange to red, saturated enough"""
    px = rgb.reshape(-1, 3).astype(np.float32) / 255
    r, g, b = px[:, 0], px[:, 1], px[:, 2]
    mx, mn = px.max(1), px.min(1)
    sat = (mx - mn) / np.maximum(mx, 1e-6)
    # the orthophoto is washed out: tiles are only ~0.2-0.3 saturated, grey and flat roofs under 0.1
    tile = (r == mx) & (r > b + 0.06) & (sat > 0.15) & (g < r * 0.92) & (mx > 0.15)
    return float(tile.mean()) if len(px) else 0.0


def main():
    path = os.path.join(root, 'map.json')
    m = json.load(open(path))
    img = Image.open(os.path.join(root, 'ortho.jpg')).convert('RGB')
    k = img.size[0] / m['size']   # pixels per metre
    S = m['size']
    for b in m['buildings']:
        ring = b['o'][0]
        xs, ys = [p[0] for p in ring], [p[1] for p in ring]
        x0, x1 = max(0, int(min(xs) * k) - 1), min(img.size[0], int(max(xs) * k) + 2)
        y0, y1 = max(0, int((S - max(ys)) * k) - 1), min(img.size[1], int((S - min(ys)) * k) + 2)
        if x1 - x0 < 2 or y1 - y0 < 2:
            b['rt'] = 1.0
            continue
        mask = Image.new('L', (x1 - x0, y1 - y0))
        ImageDraw.Draw(mask).polygon([(x * k - x0, (S - y) * k - y0) for x, y in ring], fill=255)
        sel = np.array(mask) > 0
        crop = np.array(img.crop((x0, y0, x1, y1)))
        b['rt'] = round(tile_share(crop[sel]), 2) if sel.any() else 1.0
    with open(path, 'w') as f:
        json.dump(m, f, separators=(',', ':'))
    rt = np.array([b['rt'] for b in m['buildings']])
    print(f"roofs: {len(rt)} buildings, {np.mean(rt > 0.3):.0%} tiled (rt > 0.3)")


if __name__ == '__main__':
    main()
