#!/usr/bin/env python3
"""Download the aerial photos of a map: python3 tools/fetch_photos.py [--map zeliv | --middle]     (without it all of Ljubljana)

Ljubljana's are the city's own of 2025 (Mestna občina Ljubljana, DOF_2025; free to use and pass on, not commercially), a true
orthophoto: squares of 128 m, 0.125 m a pixel, in data/photo/. The 8 x 8 in the middle are the small map (`--middle` fetches only
those), plan.webp is the same at 0.5 m a pixel. All of the 3 km, about 123 MB, is in git.
Želiv's from ČÚZK (CC BY 4.0) into data/zeliv/photo/: squares of 256 m, 0.25 m a pixel, about 40 MB, not in git.
Can be stopped and started again: it goes on where it was. Without a photo the game shows the plan there.
After Peter's get_ljubljana.py and get_zeliv.py.
"""
import concurrent.futures
import io
import math
import os
import sys
import time
import urllib.request

MOL = 'https://gis2.ljubljana.si/arcgis/rest/services/Podloge/DOF_2025/MapServer/export'
LAT, LON, R = 46.05090, 14.50650, 6378137.0   # the centre, as in fetch_map.py
K = 1 / math.cos(math.radians(LAT))
CX = R * math.radians(LON)
CY = R * math.log(math.tan(math.pi / 4 + math.radians(LAT) / 2))
SQ, PX, HALF = 256, 1024, 6                   # metres and pixels of a square; squares from the centre to the edge
ZELIV = '--map' in sys.argv and sys.argv[sys.argv.index('--map') + 1] == 'zeliv'
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'data', *(['zeliv'] if ZELIV else []), 'photo')
MIDDLE = 2                                    # squares from the centre to the edge of the small map


def address(c, r):
    """of the photo of square c to the east and r to the north of the centre"""
    if ZELIV:   # web map metres: 1.541 to a real one; the map's centre is (512, 512) in the game, 1683351, 6360437 is (-6144, -2560)
        k = 1.541
        x, y, s = 1683351 + (c * SQ + 512 + 6144) * k, 6360437 + (r * SQ + 512 + 2560) * k, SQ * k
        return ('https://ags.cuzk.gov.cz/arcgis1/rest/services/ORTOFOTO/MapServer/export'
                f'?bbox={x:.3f},{y:.3f},{x + s:.3f},{y + s:.3f}&bboxSR=3857&imageSR=3857&size={PX},{PX}&format=jpg&f=image')
    x, y, s = CX + c * SQ * K, CY + r * SQ * K, SQ * K
    return f'{MOL}?bbox={x:.3f},{y:.3f},{x + s:.3f},{y + s:.3f}&bboxSR=3857&imageSR=3857&size=4096,4096&format=jpg&f=image'


def files(c, r):
    """what square c, r is kept as: Želiv's as it comes, Ljubljana's in four"""
    return [f'{c}_{r}.jpg'] if ZELIV else [f'{c * 2 + i}_{r * 2 + j}.webp' for j in (0, 1) for i in (0, 1)]


def save(name, data):
    path = os.path.join(OUT, name)
    with open(path + '.part', 'wb') as f:
        f.write(data)
    os.replace(path + '.part', path)


def webp(img, quality=80):
    f = io.BytesIO()
    img.save(f, 'webp', quality=quality, method=6)
    return f.getvalue()


def cut(c, r, data):
    """asked for twice as fine as it is kept, and made smaller here: smoother than the server's own"""
    from PIL import Image
    img = Image.open(io.BytesIO(data)).convert('RGB').resize((2 * PX, 2 * PX), Image.LANCZOS)
    for k, name in enumerate(files(c, r)):
        i, j = k % 2, k // 2   # row 0 of the picture is north
        save(name, webp(img.crop((i * PX, (1 - j) * PX, (i + 1) * PX, (2 - j) * PX))))


def plan():
    """the small map in one coarse picture, shown until the photos are there"""
    from PIL import Image
    n = MIDDLE * 2
    img = Image.new('RGB', (n * 512, n * 512))
    for c in range(-n, n):
        for r in range(-n, n):
            img.paste(Image.open(os.path.join(OUT, f'{c}_{r}.webp')).resize((256, 256), Image.LANCZOS), ((c + n) * 256, (n - 1 - r) * 256))
    save('plan.webp', webp(img))


def photo(square):
    """square c to the east and r to the north of the centre"""
    c, r = square
    if all(os.path.exists(os.path.join(OUT, f)) for f in files(c, r)):
        return True
    why = ''
    for wait in (0, 4, 10, 30):
        time.sleep(wait)
        try:
            req = urllib.request.Request(address(c, r), headers={'User-Agent': 'tromostovje-map/1.0'})
            data = urllib.request.urlopen(req, timeout=60).read()
            if data[:2] == b'\xff\xd8':
                save(files(c, r)[0], data) if ZELIV else cut(c, r, data)
                return True
            why = 'no picture in the answer'
        except OSError as e:
            why = str(e)
    print(f'square {c}_{r}: {why}', flush=True)
    return False


if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True)
    n = MIDDLE if '--middle' in sys.argv else HALF
    todo = sorted(((c, r) for c in range(-n, n) for r in range(-n, n)), key=lambda q: math.hypot(q[0] + 0.5, q[1] + 0.5))
    with concurrent.futures.ThreadPoolExecutor(4) as pool:
        done = sum(pool.map(photo, todo))
    if not ZELIV and done == len(todo):
        plan()
    print(f'{done} of {len(todo)} squares in {os.path.normpath(OUT)}')
    sys.exit(done < len(todo))
