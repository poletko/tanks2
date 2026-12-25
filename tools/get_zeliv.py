#!/usr/bin/env python3
"""Download the aerial photos of the Želiv map: python3 tools/get_zeliv.py [1|3|8|20]     (the size of the map; 20 is all of it, about 1 GB)

From the Czech land survey office CUZK (CC BY 4.0), in squares of 256 m, 0.25 m a pixel, straight into data/zeliv/city/photo/.
Can be stopped with Ctrl+C and started again: it goes on where it was. Needs only Python and curl. Without the photos the game
shows the drawn plan. The rest of the map (walls, houses, water, tracks) is in data/zeliv/city/ ready made, from OpenStreetMap (ODbL).
"""
import concurrent.futures
import os
import subprocess
import sys
import time

URL = ("https://ags.cuzk.gov.cz/arcgis1/rest/services/ORTOFOTO/MapServer/export?bbox={0:.3f},{1:.3f},{2:.3f},{3:.3f}"
       "&bboxSR=3857&imageSR=3857&size=1024,1024&format=jpg&f=image")
K = 1.541                              # web map metres (EPSG:3857) in a real metre here
LEFT, BOTTOM = 1683351, 6360437        # the south-west corner of the 19.5 x 12.3 km map in them
X0, Y0 = -6144, -2560                  # and in the game's metres
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "data", "zeliv", "city", "photo")
SIZES = {1: (-288, -288, 1312, 1312), 3: (-1024, -1024, 2048, 2048), 8: (-3584, -2560, 4608, 4608), 20: (-6144, -2560, 13312, 9728)}


def photo(square):
    i, j = square
    path = os.path.join(OUT, f"{i - 2}_{j - 2}.jpg")
    if os.path.exists(path):
        return True
    x, y, s = LEFT + (i * 256 - X0) * K, BOTTOM + (j * 256 - Y0) * K, 256 * K
    for wait in (0, 4, 10, 30):
        time.sleep(wait)
        r = subprocess.run(["curl", "-sS", "--fail", "--connect-timeout", "15", "--max-time", "100", "-o", path + ".part", URL.format(x, y, x + s, y + s)], capture_output=True)
        if r.returncode == 0:
            with open(path + ".part", "rb") as f:
                good = f.read(2) == b"\xff\xd8"
            if good and os.path.getsize(path + ".part") > 12000:      # an empty picture is smaller
                os.replace(path + ".part", path)
                return True
    return False


def main():
    x0, y0, x1, y1 = SIZES[int(sys.argv[1]) if len(sys.argv) > 1 else 3]
    os.makedirs(OUT, exist_ok=True)
    todo = [(i, j) for i in range(x0 // 256, -(-x1 // 256)) for j in range(y0 // 256, -(-y1 // 256))]
    todo.sort(key=lambda q: max(abs(q[0] - 1.5), abs(q[1] - 1.5)))      # from the middle outwards
    good = 0
    with concurrent.futures.ThreadPoolExecutor(3) as pool:
        for n, ok in enumerate(pool.map(photo, todo), 1):
            good += ok
            print(f"\r{n} of {len(todo)}", end="", flush=True)
    print("\nDONE" if good == len(todo) else f"\n{len(todo) - good} are missing. Run the same command again.")


if __name__ == "__main__":
    main()
