#!/usr/bin/env python3
"""Download the map of Ljubljana for Tromostovje: python3 get_ljubljana.py 3   (or 8), sizes in km.

Aerial photo from GURS (CC BY 4.0) in squares of 256 m, buildings, water and streets from OpenStreetMap (ODbL).
Can be stopped with Ctrl+C and started again: it goes on where it was. 8 uses what 3 has downloaded already.
Writes the folder Ljubljana_map next to this file (its photos later go to the Pi as they are), and Map_for_Claude_1of3.zip and so
on: buildings and streets of all of it, and the photos of the middle 3 km only. Needs nothing installed.
"""
import concurrent.futures, gzip, json, math, os, subprocess, sys, time, zipfile

WMS = os.environ.get("MAP_WMS", "https://ipi.eprostor.gov.si/wms-si-gurs-dts/wms")
OVERPASS = os.environ.get("MAP_OSM", "https://overpass.private.coffee/api/interpreter https://ovp.dresel.systems/api/interpreter https://overpass-api.de/api/interpreter").split()
LAT, LON, R = 46.05090, 14.50650, 6378137.0      # the centre of the present map; its squares fit into the new ones
K = 1 / math.cos(math.radians(LAT))
CX = R * math.radians(LON)
CY = R * math.log(math.tan(math.pi / 4 + math.radians(LAT) / 2))
TILE, PX, CELL = 256, 1024, 1024                 # metres and pixels of a photo square; metres of one question to OpenStreetMap
HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "Ljubljana_map")

SIZES = {"3": 12, "8": 32}                       # squares per side: 3072 m and 8192 m
if len(sys.argv) != 2 or sys.argv[1] not in SIZES:
    sys.exit("Usage: python3 get_ljubljana.py 3    or    python3 get_ljubljana.py 8")
N = SIZES[sys.argv[1]]


def curl(path, *args):
    """into path.part first, so a broken download is never taken for a good one"""
    r = subprocess.run(["curl", "-sS", "--fail", "--connect-timeout", "15", "--max-time", "100", "-A", "tromostovje-map/1.0 (hobby game)", "-o", path + ".part", *args],
                       capture_output=True, text=True)
    return r.returncode == 0, r.stderr.strip()[:160]


def photo(c, r):
    """square c to the east and r to the north of the centre"""
    path = os.path.join(OUT, "photo", f"{c}_{r}.jpg")
    if os.path.exists(path):
        return True
    x, y, s = CX + c * TILE * K, CY + r * TILE * K, TILE * K
    url = (f"{WMS}?service=WMS&version=1.3.0&request=GetMap&layers=SI.GURS.ZPDZ:DOF025&styles=&crs=EPSG:3857"
           f"&bbox={x:.3f},{y:.3f},{x + s:.3f},{y + s:.3f}&width={PX}&height={PX}&format=image/jpeg")
    for wait in (0, 4, 10, 30):
        time.sleep(wait)
        ok, why = curl(path, url)
        if ok:
            with open(path + ".part", "rb") as f:
                ok = f.read(2) == b"\xff\xd8"
            why = why or "no picture in the answer"
        if ok:
            os.replace(path + ".part", path)
            return True
    print(f"\n  square {c}_{r}: {why}")
    return False


def ask(x0, y0, size, depth=0):
    """everything in a square (metres east and north of the centre) as {(type, id): element}; None if no server gives it.
    A square that is too much for a busy server is asked for in four quarters."""
    deg = lambda x, y: (math.degrees(2 * math.atan(math.exp(y / R)) - math.pi / 2), math.degrees(x / R))
    s, w = deg(CX + x0 * K, CY + y0 * K)
    n, e = deg(CX + (x0 + size) * K, CY + (y0 + size) * K)
    b = f"({s:.7f},{w:.7f},{n:.7f},{e:.7f})"
    kinds = ['way["building"]', 'relation["building"]', 'way["natural"="water"]', 'relation["natural"="water"]', 'way["waterway"]',
             'relation["waterway"="riverbank"]', 'way["man_made"="bridge"]', 'relation["man_made"="bridge"]', 'way["highway"]', 'way["railway"]']
    query = "[out:json][timeout:60];(" + "".join(k + b + ";" for k in kinds) + ");out body geom;"
    path = os.path.join(OUT, "osm", "answer")
    for wait in (0, 5) if depth < 2 else (0, 5, 20, 60):
        time.sleep(wait)
        for server in OVERPASS:
            ok, why = curl(path, "--data-urlencode", "data=" + query, server)
            if ok:
                try:
                    with open(path + ".part", encoding="utf-8") as f:
                        data = json.load(f)
                    if data.get("remark"):
                        raise ValueError(data["remark"][:100])
                    return {(q["type"], q["id"]): q for q in data["elements"]}
                except (ValueError, KeyError) as x:
                    why = str(x)
            print(f"\n  {server.split('/')[2]}: {why}", end="", flush=True)
    if depth == 2:
        return None
    print("\n  asking in smaller pieces", flush=True)
    found = {}
    for i in (0, 1):
        for j in (0, 1):
            part = ask(x0 + i * size / 2, y0 + j * size / 2, size / 2, depth + 1)
            if part is None:
                return None
            found.update(part)
    return found


def osm(c, r):
    path = os.path.join(OUT, "osm", f"{c}_{r}.json.gz")
    if os.path.exists(path):
        return True
    found = ask(c * CELL, r * CELL, CELL)
    if found is None:
        return False
    with gzip.open(path + ".new", "wt", encoding="utf-8") as f:
        json.dump(list(found.values()), f, separators=(",", ":"))
    os.replace(path + ".new", path)
    return True


def run(what, job, side, workers):
    h = side // 2
    todo = sorted(((c, r) for c in range(-h, side - h) for r in range(-h, side - h)), key=lambda q: max(abs(q[0] + .5), abs(q[1] + .5)))
    good = done = 0
    t = time.time()
    with concurrent.futures.ThreadPoolExecutor(workers) as pool:
        for ok in pool.map(lambda q: job(*q), todo):
            done += 1
            good += ok
            left = (time.time() - t) / done * (len(todo) - done)
            print(f"\r{what}: {done} of {len(todo)}, about {left / 60:.0f} min left   ", end="", flush=True)
    print()
    return len(todo) - good


for d in ("photo", "osm"):
    os.makedirs(os.path.join(OUT, d), exist_ok=True)
try:
    # 1 km squares of OpenStreetMap cover the photo; for 3 km they reach half a km further
    missing = run("Aerial photo", photo, N, 3) + run("Buildings and streets", osm, {12: 4, 32: 8}[N], 1)
except KeyboardInterrupt:
    os._exit(print("\nStopped. Run the same command again to go on.") or 1)
if missing:
    sys.exit(f"{missing} parts are missing. Run the same command again: it gets only those.")
files = [os.path.join("photo", f"{c}_{r}.jpg") for c in range(-6, 6) for r in range(-6, 6)]
o = {12: 2, 32: 4}[N]
files = [os.path.join("osm", f"{c}_{r}.json.gz") for c in range(-o, o) for r in range(-o, o)] + files
parts, size = [[]], 0
for f in files:                                  # at most 25 MB each, so they can be attached in the chat
    n = os.path.getsize(os.path.join(OUT, f))
    if size + n > 25e6:
        parts.append([])
        size = 0
    parts[-1].append(f)
    size += n
print("\nDONE. Attach these in the chat:")
for i, part in enumerate(parts, 1):
    name = os.path.join(HERE, f"Map_for_Claude_{i}of{len(parts)}.zip")
    with zipfile.ZipFile(name, "w", zipfile.ZIP_STORED) as z:
        for f in part:
            z.write(os.path.join(OUT, f), f)
    print(" ", name, f"{os.path.getsize(name) / 1e6:.0f} MB")
