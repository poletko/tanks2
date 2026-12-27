#!/usr/bin/env python3
"""Give houses their real looks, read by eye from photos: helps find which house is which, and what colour it is.

    python3 tools/facades.py links                       views in Google Earth that show the most houses not done yet
    python3 tools/facades.py outline NAME SHOT.png URL   draw the houses' outlines and numbers on a screenshot of such a view
    python3 tools/facades.py colour NAME 710=1240,980    the colour of a wall in it, at that pixel (several at once)
    python3 tools/facades.py set 710 wall=#e6d2a8 floors=3 ground=shop src=NAME    write a house down
    python3 tools/facades.py check                       is everything written down all right?

All take --map: ljubljana (default), piran, ljubljana3 (the houses round the small map) or zeliv. README.md has it step by step.
Screenshots, notes on them (shots.json) and drawings stay in foto/, which is not in git. Needs numpy and Pillow (links: numpy).
"""
import argparse
import json
import math
import os
import re
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from maps import DATA, MAPS

FOTO = os.path.join(DATA, '..', 'foto')
R = 6378137.0
FOV = 35                      # degrees from the top to the bottom of the view (the 35y in the address)
AWAY, TILT = 220, 56          # the views suggested: metres from the middle, degrees from straight down
TOP, BOTTOM = 0.089, 0.959    # where in a screenshot of the whole browser the view begins and ends (--top, --bottom)
PALE = (236, 235, 231)        # what a white wall is taken to be (--white)
MAX_LOOKS = 192               # different real looks the game has room for (src/facades.js)

# the fields of a house, described in src/facades.js
COLOURS = ('wall', 'trim', 'base', 'shutter', 'awning')
CHOICES = {
    'window': ('rect', 'arch', 'gothic', 'small', 'wide', 'blank'),
    'ground': ('shop', 'arcade', 'window', 'arch', 'plain'),
    'extra': ('balcony', 'washing', 'pots', 'triple', 'blank'),
    'kind': ('strip', 'glass', 'punched', 'grid', 'fins', 'ribbon'),
}
FLAGS = ('cornice', 'tall', 'bare', 'stone')


def mercator(lat, lon):
    return R * math.radians(lon), R * math.log(math.tan(math.pi / 4 + math.radians(lat) / 2))


class Place:
    """a map: its houses, where it is on the globe, how high (metres above the sea, for the views)"""
    def __init__(self, name):
        def houses(*path):
            with open(os.path.join(DATA, *path), encoding='utf-8') as f:
                d = json.load(f)
            return d['buildings'] if isinstance(d, dict) else d
        self.name = name
        self.file = os.path.join(DATA, {'ljubljana': '', 'piran': 'piran', 'ljubljana3': 'city', 'zeliv': 'zeliv'}[name], 'facades.json')
        if name == 'zeliv':                      # as in fetch_photos.py
            self.k = 1.541
            self.x0, self.y0 = 1683351 + 6144 * self.k, 6360437 + 2560 * self.k
            self.ground, self.buildings = 405, houses('zeliv', 'houses.json')
        else:
            lat, lon = MAPS['piran' if name == 'piran' else 'ljubljana']['center']
            self.k = 1 / math.cos(math.radians(lat))
            x, y = mercator(lat, lon)
            self.x0, self.y0 = x - 512 * self.k, y - 512 * self.k
            self.ground = 5 if name == 'piran' else 294
            self.buildings = houses(*{'ljubljana': ('map.json',), 'piran': ('piran', 'map.json'), 'ljubljana3': ('city', 'houses.json')}[name])
        with open(self.file, encoding='utf-8') as f:
            self.facades = json.load(f)
        self.done = self.facades['houses']
        self.rings = [np.array(b['o'][0], float) for b in self.buildings]

    def metres(self, lat, lon):
        x, y = mercator(lat, lon)
        return (x - self.x0) / self.k, (y - self.y0) / self.k

    def degrees(self, x, y):
        mx, my = self.x0 + x * self.k, self.y0 + y * self.k
        return math.degrees(2 * math.atan(math.exp(my / R)) - math.pi / 2), math.degrees(mx / R)

    def find(self, what):
        """a house by its number in the drawings or its OSM id"""
        for i, b in enumerate(self.buildings):
            if what == b['id'] or what == str(i):
                return i
        sys.exit(f'no house {what} on the map {self.name}')

    def save(self):
        line = lambda k, v: f'  {json.dumps(k)}: {json.dumps(v, ensure_ascii=False)}'
        f = self.facades
        part = lambda d: '{\n' + ',\n'.join(line(k, v) for k, v in d.items()) + '\n }' if d else '{}'
        text = f'{{\n "about": {json.dumps(f["about"], ensure_ascii=False)},\n "photos": {part(f["photos"])},\n "houses": {part(f["houses"])}\n}}\n'
        with open(self.file + '.new', 'w', encoding='utf-8') as out:
            out.write(text)
        os.replace(self.file + '.new', self.file)


def area(ring):
    x, y = ring[:, 0], ring[:, 1]
    return abs(np.dot(x, np.roll(y, 1)) - np.dot(y, np.roll(x, 1))) / 2


def camera(x, y, height, away, heading, tilt):
    """where Google Earth's camera is for an address, and which way is right, up and ahead in its view"""
    h, t = math.radians(heading), math.radians(tilt)
    ahead = np.array([math.sin(h) * math.sin(t), math.cos(h) * math.sin(t), -math.cos(t)])
    right = np.array([math.cos(h), -math.sin(h), 0])
    return np.array([x, y, height]) - ahead * away, right, np.cross(right, ahead), ahead


# ------------------------------------------------------------------ links

WAYS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west']


def links(place, args):
    todo = [i for i, r in enumerate(place.rings) if area(r) >= 60 and place.buildings[i]['id'] not in place.done]
    if not todo:
        return print('every house is done')
    at = np.array([[*place.rings[i].mean(0), place.ground + 8] for i in todo])
    step = 40 if np.ptp(at[:, :2], axis=0).max() < 1500 else 80
    (x0, y0), (x1, y1) = at[:, :2].min(0), at[:, :2].max(0)
    views, sees = [], []
    for x in np.arange(x0, x1 + step, step):
        for y in np.arange(y0, y1 + step, step):
            for h in range(0, 360, 45):
                eye, right, up, ahead = camera(x, y, place.ground, AWAY, h, TILT)
                v = at - eye
                z, half = v @ ahead, math.tan(math.radians(FOV / 2))
                see = (z > 60) & (z < 330) & (abs(v @ right) < z * half * 1.95) & (abs(v @ up) < z * half * 0.92)
                if see.sum() > 2:
                    views.append((x, y, h))
                    sees.append(see)
    sees, left = np.array(sees), np.ones(len(todo), bool)
    out = [f'# Google Earth: views of {place.name}', '',
           'Open one, wait until all of it has loaded (100 % at the bottom left), and take a screenshot of the whole browser window at full',
           'resolution, the address in sight. Copy that address too: `outline` needs it. The numbers of new houses are estimates: some',
           'will be hidden behind others.', '']
    for n in range(args.n):
        gain = (sees & left).sum(1)
        k = int(gain.argmax())
        if gain[k] < 3:
            break
        left &= ~sees[k]
        x, y, h = views[k]
        lat, lon = place.degrees(x, y)
        out += [f'{n + 1}. [ ] facing {WAYS[h // 45]}, about {gain[k]} new houses',
                f'   https://earth.google.com/web/@{lat:.6f},{lon:.6f},{place.ground}a,{AWAY}d,{FOV}y,{h}h,{TILT}t,0r']
    path = os.path.join(FOTO, f'links-{place.name}.md')
    os.makedirs(FOTO, exist_ok=True)
    with open(path, 'w', encoding='utf-8') as f:
        f.write('\n'.join(out) + '\n')
    print('\n'.join(out))
    print(f'\n{len(place.done)} houses done, {len(todo)} to go; the list is in {os.path.relpath(path)}')


# ------------------------------------------------------------------ screenshots

def shots():
    try:
        with open(os.path.join(FOTO, 'shots.json'), encoding='utf-8') as f:
            return json.load(f)
    except FileNotFoundError:
        return {}


def view_of(url):
    """latitude, longitude, height, distance, heading and tilt from an address of Google Earth"""
    m = re.search(r'@(-?[\d.]+),(-?[\d.]+),(-?[\d.]+)a,([\d.]+)d,([\d.]+)y,(-?[\d.]+)h,([\d.]+)t', url)
    if not m:
        sys.exit('the address has no view in it: it should go on like @46.05,14.50,290a,190d,35y,81h,53t,0r')
    lat, lon, height, away, fov, heading, tilt = map(float, m.groups())
    return dict(lat=lat, lon=lon, height=height, away=away, fov=fov, heading=heading, tilt=tilt)


def outline(place, args):
    from PIL import Image, ImageDraw, ImageFont
    v = view_of(args.url)
    im = Image.open(args.shot).convert('RGB')
    W, H = im.size
    top = args.top if args.top is not None else round(H * TOP)
    bottom = args.bottom if args.bottom is not None else round(H * BOTTOM)
    ground = args.ground if args.ground is not None else v['height']
    eye, right, up, ahead = camera(*place.metres(v['lat'], v['lon']), v['height'], v['away'], v['heading'], v['tilt'])
    f = (bottom - top) / 2 / math.tan(math.radians(v['fov'] / 2))
    d, size = ImageDraw.Draw(im), max(12, W // 148)
    try:
        font = ImageFont.truetype('DejaVuSans-Bold.ttf', size)
    except OSError:
        font = ImageFont.load_default(size)
    found = []
    for i, ring in enumerate(place.rings):
        p = np.c_[ring, np.full(len(ring), ground)] - eye
        z = p @ ahead
        if (z < 30).any() or z.mean() > 420:
            continue
        q = np.c_[W / 2 + p @ right / z * f, (top + bottom) / 2 - p @ up / z * f]
        mid = q.mean(0)
        if not (0 < mid[0] < W and top < mid[1] < bottom):
            continue
        done = place.buildings[i]['id'] in place.done
        d.line([tuple(a) for a in q], fill='#00ff40' if done else '#ffff00', width=max(1, W // 1280))
        e = min(range(len(ring) - 1), key=lambda j: z[j] + z[j + 1])   # the number goes on the side facing the camera
        x, y = (q[e] + q[e + 1]) / 2
        text = ('*' if done else '') + str(i)
        w, h = d.textlength(text, font=font), size * 0.6
        d.rectangle([x - w / 2 - 3, y - h, x + w / 2 + 3, y + h], fill='#003000' if done else 'black')
        d.text((x - w / 2, y - h), text, font=font, fill='white')
        found.append(i)
    # nothing but the view: the browser's tabs and the desktop are nobody's business (the picture keeps its size, and so its pixels)
    d.rectangle([0, 0, W, top - 1], fill='black')
    d.rectangle([0, bottom, W, H], fill='black')
    out = os.path.join(FOTO, 'outlines')
    os.makedirs(out, exist_ok=True)
    path = os.path.join(out, args.name + '.jpg')
    im.save(path, quality=90)
    if args.tiles:   # nine parts, a little over each other: easier to look at
        for r in range(3):
            for c in range(3):
                h = bottom - top
                box = (W * c * 3 // 10, top + h * r * 3 // 10, W * (c * 3 + 4) // 10, top + h * (r * 3 + 4) // 10)
                im.crop(box).save(os.path.join(out, f'{args.name}-{r + 1}{c + 1}.jpg'), quality=90)
    known = shots()
    known[args.name] = dict(map=place.name, file=os.path.abspath(args.shot), url=args.url)
    with open(os.path.join(FOTO, 'shots.json'), 'w', encoding='utf-8') as g:
        json.dump(known, g, indent=1, ensure_ascii=False)
    done = sum(place.buildings[i]['id'] in place.done for i in found)
    print(f'{len(found)} houses in sight, {done} of them done (green, *): {os.path.relpath(path)}')
    print('Outlines beside their houses? They are drawn on the ground: try --ground with a few metres more or less '
          f'(now {ground:.0f}), and --top / --bottom (now {top}, {bottom}: the first and last row of the 3D view).')


def patch(im, x, y, r):
    """the colour round a pixel: the middle one of its lighter half, so windows and shadows don't count"""
    H, W = im.shape[:2]
    if not (0 <= x < W and 0 <= y < H):
        sys.exit(f'{x},{y} is outside the picture ({W} x {H})')
    p = im[max(0, y - r):y + r, max(0, x - r):x + r].reshape(-1, 3).astype(float)
    light = p.sum(1)
    return np.median(p[light >= np.percentile(light, 55)], 0)


def colour(place, args):
    from PIL import Image
    known = shots()
    path = known[args.name]['file'] if args.name in known else args.name
    if not os.path.exists(path):
        sys.exit(f'no picture {path}: outline NAME SHOT URL first, or give the path of any photo')
    im = np.asarray(Image.open(path).convert('RGB'))
    at = lambda s: tuple(int(v) for v in s.split(','))
    r = args.size // 2 or max(3, im.shape[1] // 640)
    gain = np.array(PALE) / np.maximum(1, patch(im, *at(args.white), r)) if args.white else np.ones(3)
    for p in args.places:
        who, sep, where = p.rpartition('=')
        c = np.clip(patch(im, *at(where), r) * gain, 0, 255).astype(int)
        i = place.find(who) if sep else None
        print('#%02x%02x%02x' % tuple(c), f'{i} {place.buildings[i]["id"]} height {place.buildings[i].get("h")} {place.done.get(place.buildings[i]["id"], "")}' if sep else where)


# ------------------------------------------------------------------ the houses written down

def wrong(house):
    """what is wrong with a house's fields"""
    out = [f'{k} is missing' for k in ('wall', 'trim', 'bay', 'src') if k not in house]
    for k, v in house.items():
        if k in COLOURS:
            ok = isinstance(v, str) and re.fullmatch('#[0-9a-f]{6}', v)
        elif k in CHOICES:
            ok = v in CHOICES[k]
        elif k == 'floors':
            ok = type(v) is int and 0 <= v <= 40
        elif k == 'bay':
            ok = type(v) in (int, float) and 1.5 <= v <= 12
        elif k in FLAGS:
            ok = v is True or (k == 'bare' and type(v) is float and 0 < v < 1)
        else:
            ok = k == 'src' and isinstance(v, str)
        if not ok:
            out.append(f'{k}={v}' + (f' (one of {", ".join(CHOICES[k])})' if k in CHOICES else ''))
    return out


def looks(houses):
    """how many looks the game draws for them: useReal and sameLook in src/facades.js"""
    seen = []
    rgb = lambda c: [int(c[k:k + 2], 16) for k in (1, 3, 5)]
    same = lambda a, b: a.keys() == b.keys() and all(
        max(abs(p - q) for p, q in zip(rgb(a[k]), rgb(b[k]))) <= 8 if k in ('shutter', 'awning') else a[k] == b[k] for k in a)
    for h in houses:
        look = {k: v for k, v in h.items() if k not in ('floors', 'bay', 'src', 'wall', 'base', 'trim')}
        if not any(same(look, s) for s in seen):
            seen.append(look)
    return len(seen)


def write(place, args):
    b = place.buildings[place.find(args.house)]
    house = {'trim': '#f4f1ea', 'bay': 3.0, **place.done.get(b['id'], {})}
    for f in args.fields:
        k, sep, v = f.partition('=')
        if not sep:
            sys.exit(f'{f}: a field is written like wall=#e6d2a8')
        if v == '':
            house.pop(k, None)   # shutter= takes it away
        elif k == 'floors' and v.isdigit():
            house[k] = int(v)
        elif k in ('bay', 'bare') and re.fullmatch(r'\d+(\.\d+)?', v):
            house[k] = float(v)
        else:
            house[k] = True if v in ('yes', 'true') else v.lower() if k in COLOURS else v
    if args.photo and house.get('src'):
        place.facades['photos'][house['src']] = args.photo
    bad = wrong(house)
    if house.get('src') and house['src'] not in place.facades['photos']:
        bad.append(f'{house["src"]} is a new source: say what it is with --photo "what it shows, author, licence"')
    if bad:
        sys.exit('not written: ' + '; '.join(bad))
    order = ['wall', 'trim', 'floors', 'bay', 'window', 'extra', 'shutter', 'awning', 'cornice', 'tall', 'bare', 'stone', 'kind', 'ground', 'base', 'src']
    place.done[b['id']] = {k: house[k] for k in order if k in house}
    place.save()
    print(b['id'], json.dumps(place.done[b['id']]))


def check(place, args):
    ids, bad = {b['id'] for b in place.buildings}, []
    for i, h in place.done.items():
        bad += [f'{i}: {w}' for w in wrong(h)]
        if i not in ids:
            bad.append(f'{i}: no such house on this map')
        if h.get('src') not in place.facades['photos']:
            bad.append(f'{i}: its source {h.get("src")} is not listed under photos')
    n = looks(place.done.values())
    if n > MAX_LOOKS:
        bad.append(f'{n} different looks, the game has room for {MAX_LOOKS}')
    print('\n'.join(bad))
    print(f'{place.name}: {len(place.done)} of {len(place.buildings)} houses, {n} looks of at most {MAX_LOOKS}, {len(bad)} mistakes')
    sys.exit(bool(bad))


def main():
    every = argparse.ArgumentParser(add_help=False)
    every.add_argument('--map', default='ljubljana', choices=['ljubljana', 'piran', 'ljubljana3', 'zeliv'])
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest='what', required=True)
    p = sub.add_parser('links', parents=[every])
    p.add_argument('-n', type=int, default=10, help='how many views')
    p.set_defaults(do=links)
    p = sub.add_parser('outline', parents=[every])
    p.add_argument('name', help='short, as it will be called in src')
    p.add_argument('shot')
    p.add_argument('url', help='the address in the browser when the screenshot was taken, in quotes')
    p.add_argument('--ground', type=float, help="height the houses stand at (else the address's)")
    p.add_argument('--top', type=int, help='first row of pixels of the 3D view')
    p.add_argument('--bottom', type=int, help='last row of the 3D view')
    p.add_argument('--tiles', action='store_true', help='nine enlarged parts as well')
    p.set_defaults(do=outline)
    p = sub.add_parser('colour', parents=[every])
    p.add_argument('name', help="an outlined screenshot's name, or the path of any photo")
    p.add_argument('places', nargs='+', help='HOUSE=x,y or x,y: pixels in the picture, on a bare piece of wall')
    p.add_argument('--white', help='x,y of a white wall in the same light, to take the tint of the light out')
    p.add_argument('--size', type=int, default=0, help='side of the square looked at, in pixels (else 12 of 3840): none of it on a window frame')
    p.set_defaults(do=colour)
    p = sub.add_parser('set', parents=[every])
    p.add_argument('house', help='its number in the drawings or OSM id')
    p.add_argument('fields', nargs='+', help='wall=#e6d2a8 floors=3 ... (src/facades.js says what there is; cornice=yes; shutter= removes)')
    p.add_argument('--photo', help='what a new src is: what it shows, author and licence')
    p.set_defaults(do=write)
    sub.add_parser('check', parents=[every]).set_defaults(do=check)
    args = ap.parse_args()
    args.do(Place(args.map), args)


if __name__ == '__main__':
    main()
