#!/usr/bin/env python3
"""Download the aerial photos of the 3 km map of Ljubljana: python3 tools/fetch_photos.py

From GURS (DOF025, CC BY 4.0) in squares of 256 m, 0.25 m a pixel, into data/city/photo/ (about 40 MB, not in git). Can be stopped
and started again: it goes on where it was. Without a photo the game shows the drawn plan there. After Peter's get_ljubljana.py.
"""
import concurrent.futures
import math
import os
import sys
import time
import urllib.request

WMS = 'https://ipi.eprostor.gov.si/wms-si-gurs-dts/wms'
LAT, LON, R = 46.05090, 14.50650, 6378137.0   # the centre, as in fetch_map.py
K = 1 / math.cos(math.radians(LAT))
CX = R * math.radians(LON)
CY = R * math.log(math.tan(math.pi / 4 + math.radians(LAT) / 2))
SQ, PX, HALF = 256, 1024, 6                   # metres and pixels of a square; squares from the centre to the edge
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'data', 'city', 'photo')


def photo(square):
    """square c to the east and r to the north of the centre"""
    c, r = square
    path = os.path.join(OUT, f'{c}_{r}.jpg')
    if os.path.exists(path):
        return True
    x, y, s = CX + c * SQ * K, CY + r * SQ * K, SQ * K
    url = (f'{WMS}?service=WMS&version=1.3.0&request=GetMap&layers=SI.GURS.ZPDZ:DOF025&styles=&crs=EPSG:3857'
           f'&bbox={x:.3f},{y:.3f},{x + s:.3f},{y + s:.3f}&width={PX}&height={PX}&format=image/jpeg')
    why = ''
    for wait in (0, 4, 10, 30):
        time.sleep(wait)
        try:
            req = urllib.request.Request(url, headers={'User-Agent': 'tromostovje-map/1.0'})
            data = urllib.request.urlopen(req, timeout=60).read()
            if data[:2] == b'\xff\xd8':
                with open(path + '.part', 'wb') as f:
                    f.write(data)
                os.replace(path + '.part', path)
                return True
            why = 'no picture in the answer'
        except OSError as e:
            why = str(e)
    print(f'square {c}_{r}: {why}', flush=True)
    return False


if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True)
    todo = sorted(((c, r) for c in range(-HALF, HALF) for r in range(-HALF, HALF)), key=lambda q: math.hypot(q[0] + 0.5, q[1] + 0.5))
    with concurrent.futures.ThreadPoolExecutor(4) as pool:
        done = sum(pool.map(photo, todo))
    print(f'{done} of {len(todo)} photos in {os.path.normpath(OUT)}')
    sys.exit(done < len(todo))
