#!/usr/bin/env python3
"""Download the map data for the game: GURS orthophoto tiles and OpenStreetMap obstacles.

Writes data/tiles/r{row}c{col}.jpg, data/ortho.jpg (all tiles in one) and data/map.json; then run tools/build_collision.py. All coordinates in map.json are local metres:
x east, y north, (0, 0) at the map's south-west corner.

    python3 tools/fetch_map.py [--map piran] [--refresh]   # 1024 m square; the maps are in tools/maps.py
"""
import json
import math
import os
import sys
import time

import requests

import maps          # tools/maps.py and tools/roof_colors.py, next to this file
import roof_colors

MAP = maps.pick()
CENTER_LAT, CENTER_LON = MAP["center"]
SIZE_M = 1024          # map side in metres
TILE_PX = 1024         # orthophoto tile size in pixels
TILES = 4              # tiles per side -> 0.25 m per pixel
# Ljubljana Castle's courtyard: buildings within its radius get the castle facade (OSM tags none of them); the
# funicular station (railway=*) is left out
CASTLE = MAP["castle"]
WMS = "https://ipi.eprostor.gov.si/wms-si-gurs-dts/wms"
WMS_LAYER = "SI.GURS.ZPDZ:DOF025"
OVERPASS = ["https://overpass-api.de/api/interpreter", "https://overpass.kumi.systems/api/interpreter"]
UA = {"User-Agent": "tank-game-map-fetch/1.0"}

R = 6378137.0
K = 1 / math.cos(math.radians(CENTER_LAT))   # Web Mercator scale at the centre (constant to 0.02% over the map)


def merc(lat, lon):
    return R * math.radians(lon), R * math.log(math.tan(math.pi / 4 + math.radians(lat) / 2))


def unmerc(x, y):
    return math.degrees(2 * math.atan(math.exp(y / R)) - math.pi / 2), math.degrees(x / R)


CX, CY = merc(CENTER_LAT, CENTER_LON)
X0, Y0 = CX - SIZE_M / 2 * K, CY - SIZE_M / 2 * K   # mercator coords of the south-west corner


def local(lat, lon):
    x, y = merc(lat, lon)
    return round((x - X0) / K, 2), round((y - Y0) / K, 2)


def fetch_tiles(out):
    os.makedirs(out, exist_ok=True)
    step = SIZE_M / TILES * K
    for r in range(TILES):          # row 0 is the south edge
        for c in range(TILES):
            path = os.path.join(out, f"r{r}c{c}.jpg")
            if os.path.exists(path):
                continue
            bbox = (X0 + c * step, Y0 + r * step, X0 + (c + 1) * step, Y0 + (r + 1) * step)
            params = dict(service="WMS", version="1.3.0", request="GetMap", layers=WMS_LAYER, styles="",
                          crs="EPSG:3857", bbox=",".join(f"{v:.3f}" for v in bbox),
                          width=TILE_PX, height=TILE_PX, format="image/jpeg")
            for attempt in range(4):
                resp = requests.get(WMS, params=params, headers=UA, timeout=90)
                if resp.ok and resp.headers.get("content-type", "").startswith("image/"):
                    break
                time.sleep(3 * (attempt + 1))
            else:
                sys.exit(f"tile {r},{c} failed: {resp.status_code} {resp.text[:200]}")
            with open(path, "wb") as f:
                f.write(resp.content)
            print("tile", r, c, len(resp.content) // 1024, "KB")


def stitch_tiles(tiles, out):
    """One orthophoto for the whole map (4096 px), used for the ground and the roofs."""
    from PIL import Image
    big = Image.new("RGB", (TILES * TILE_PX, TILES * TILE_PX))
    for r in range(TILES):
        for c in range(TILES):
            big.paste(Image.open(os.path.join(tiles, f"r{r}c{c}.jpg")), (c * TILE_PX, (TILES - 1 - r) * TILE_PX))
    big.save(out, quality=88, optimize=True)


def overpass(bbox, what="obstacles"):
    s, w, n, e = bbox
    b = f"({s},{w},{n},{e})"
    if what == "streets":
        q = f"""[out:json][timeout:90];
way["highway"]{b};
out body geom;"""
    else:
        q = f"""[out:json][timeout:90];
(
  way["building"]{b}; relation["building"]{b};
  way["natural"="water"]{b}; relation["natural"="water"]{b};
  way["waterway"="riverbank"]{b}; relation["waterway"="riverbank"]{b};
  way["man_made"="bridge"]{b}; relation["man_made"="bridge"]{b};
  way["bridge"]["highway"]{b};
  way["tunnel"="building_passage"]{b};
  way["natural"="coastline"]{b};
  way["man_made"~"^(pier|breakwater|quay)$"]{b};
);
out geom;"""
    for attempt in range(6):
        url = OVERPASS[attempt % len(OVERPASS)]
        try:
            resp = requests.post(url, data={"data": q}, headers=UA, timeout=180)
            if resp.ok:
                return resp.json()["elements"]
            print("overpass", url, resp.status_code)
        except requests.RequestException as e:
            print("overpass", url, e)
        time.sleep(5 * (attempt + 1))
    sys.exit("overpass failed")


def join_rings(ways):
    """Join way segments (lists of points) end to end into closed rings."""
    segs = [list(w) for w in ways if len(w) >= 2]
    rings = []
    while segs:
        ring = segs.pop()
        changed = True
        while ring[0] != ring[-1] and changed:
            changed = False
            for i, s in enumerate(segs):
                if s[0] == ring[-1]:
                    ring += s[1:]
                elif s[-1] == ring[-1]:
                    ring += s[-2::-1]
                elif s[-1] == ring[0]:
                    ring = s[:-1] + ring
                elif s[0] == ring[0]:
                    ring = s[:0:-1] + ring
                else:
                    continue
                segs.pop(i)
                changed = True
                break
        if len(ring) >= 4 and ring[0] == ring[-1]:
            rings.append(ring)
    return rings


def to_local(geom):
    return [local(p["lat"], p["lon"]) for p in geom]


def width_of(tags, default):
    try:
        return float(tags.get("width", "").split()[0])
    except (ValueError, IndexError):
        return default


def num(v):
    try:
        return float(str(v).replace(",", ".").split()[0].rstrip("m"))
    except (ValueError, IndexError):
        return None


def osm_height(tags):
    """Wall height in metres from OSM tags, or None when OSM doesn't know."""
    h = num(tags.get("height", ""))
    if h is not None:
        return h - (num(tags.get("roof:height", "")) or 0) * 0.5   # count half the roof
    lv = num(tags.get("building:levels", ""))
    if lv is not None:
        return lv * 3.2 + (num(tags.get("roof:levels", "")) or 0) * 1.5
    return None


def near_castle(rings):
    if not CASTLE:
        return False
    ring = rings["o"][0]
    cx, cy = local(*CASTLE[0])
    x, y = sum(p[0] for p in ring) / len(ring), sum(p[1] for p in ring) / len(ring)
    return math.hypot(x - cx, y - cy) < CASTLE[1]


def build(elements):
    """Polygons are {"o": outer rings, "i": inner rings}; lines are {"pts": [...], "w": width in metres}."""
    out = {"buildings": [], "water": [], "bridgeAreas": [], "bridgeLines": [], "passages": [], "coast": []}
    for el in elements:
        tags = el.get("tags", {})
        if el["type"] == "way":
            if "geometry" not in el:
                continue
            pts = to_local(el["geometry"])
            closed = pts[0] == pts[-1] and len(pts) >= 4
            rings = {"o": [pts], "i": []} if closed else None
        else:
            ways = lambda roles: [to_local(m["geometry"]) for m in el.get("members", [])
                                  if m["type"] == "way" and "geometry" in m and m.get("role") in roles]
            rings = {"o": join_rings(ways(("outer", ""))), "i": join_rings(ways(("inner",)))}
            if not rings["o"]:
                rings = None
        if tags.get("natural") == "coastline" and el["type"] == "way":   # the sea is on the right of it
            out["coast"].append(pts)
            continue
        if tags.get("man_made") in ("pier", "breakwater", "quay") and el["type"] == "way":   # out over the sea
            if rings:
                out["bridgeAreas"].append(rings)
            else:
                out["bridgeLines"].append({"pts": pts, "w": width_of(tags, 5.0)})
            continue
        if tags.get("man_made") == "bridge":
            if rings:
                out["bridgeAreas"].append(rings)
        elif "building" in tags:
            # roofs and canopies (building=roof) stand on posts: tanks drive under them
            if tags["building"] not in ("roof", "no") and rings:
                rings["id"] = el["type"][0] + str(el["id"])   # stable key for height corrections
                h = osm_height(tags)
                if h is not None:
                    rings["h"] = round(h, 1)
                # Piran's "castles" in OSM are palaces; its town walls are what is defended there
                castle = tags.get("historic") == "citywalls" if not CASTLE else \
                    tags.get("historic") == "castle" or tags["building"] == "castle"
                if castle or ("railway" not in tags and near_castle(rings)):
                    rings["k"] = "castle"
                if MAP.get("uses"):   # what it is, where that shows on its facade (facades.js)
                    if tags["building"] in ("church", "cathedral", "chapel", "bell_tower") or \
                            tags.get("amenity") == "place_of_worship":
                        rings["u"] = "church"
                    elif rings["id"] in MAP["uses"]:
                        rings["u"] = MAP["uses"][rings["id"]]
                out["buildings"].append(rings)
        elif tags.get("natural") == "water" or tags.get("waterway") == "riverbank":
            if rings:
                out["water"].append(rings)
        elif tags.get("tunnel") == "building_passage" and el["type"] == "way":
            out["passages"].append({"pts": pts, "w": width_of(tags, 4.0)})
        elif "bridge" in tags and el["type"] == "way":
            out["bridgeLines"].append({"pts": pts, "w": width_of(tags, 6.0)})
    return out


def mark_detached(buildings):
    """d: 1 on houses with no other building within 2 m: villas on the hillside, not part of a terrace"""
    boxes = [(min(p[0] for p in b["o"][0]), min(p[1] for p in b["o"][0]),
              max(p[0] for p in b["o"][0]), max(p[1] for p in b["o"][0])) for b in buildings]

    def gap(p, ring):
        best = 1e9
        for (x0, y0), (x1, y1) in zip(ring, ring[1:]):
            dx, dy = x1 - x0, y1 - y0
            k = max(0, min(1, ((p[0] - x0) * dx + (p[1] - y0) * dy) / ((dx * dx + dy * dy) or 1)))
            best = min(best, math.hypot(p[0] - x0 - k * dx, p[1] - y0 - k * dy))
        return best

    for i, b in enumerate(buildings):
        x0, y0, x1, y1 = boxes[i]
        near = [c for j, c in enumerate(buildings) if j != i and boxes[j][0] < x1 + 2 and boxes[j][2] > x0 - 2
                and boxes[j][1] < y1 + 2 and boxes[j][3] > y0 - 2]
        if not any(gap(p, c["o"][0]) < 2 for c in near for p in b["o"][0]) and \
                not any(gap(p, b["o"][0]) < 2 for c in near for p in c["o"][0]):
            b["d"] = 1


# street centrelines: where narrow streets are (tools/build_collision.py) and what race tracks follow
# (tools/build_tracks.py). Not loaded by the game.
SKIP_HIGHWAYS = {"steps", "elevator", "corridor", "proposed", "construction", "platform", "bus_stop", "raceway"}


def build_streets(elements):
    out = []
    for el in elements:
        tags = el.get("tags", {})
        skip = SKIP_HIGHWAYS - {"steps"} if MAP.get("steps") else SKIP_HIGHWAYS
        if el["type"] != "way" or "geometry" not in el or tags.get("highway") in skip:
            continue
        if tags.get("area") == "yes" or tags.get("indoor") == "yes":
            continue
        out.append({"id": el["id"], "nodes": el["nodes"], "pts": to_local(el["geometry"]),
                    "kind": tags["highway"], "sub": tags.get("footway", ""), "name": tags.get("name", ""),
                    "bridge": "bridge" in tags and tags["bridge"] != "no",
                    "tunnel": tags.get("tunnel", "no") != "no"})
    return out


def main():
    root = MAP["dir"]
    os.makedirs(root, exist_ok=True)
    fetch_tiles(os.path.join(root, "tiles"))
    stitch_tiles(os.path.join(root, "tiles"), os.path.join(root, "ortho.jpg"))
    margin = 60 * K
    s, w = unmerc(X0 - margin, Y0 - margin)
    n, e = unmerc(X0 + SIZE_M * K + margin, Y0 + SIZE_M * K + margin)
    raw = os.path.join(root, "osm_raw.json")   # cached; pass --refresh to download again
    if "--refresh" in sys.argv or not os.path.exists(raw):
        with open(raw, "w") as f:
            json.dump(overpass((s, w, n, e)), f)
    with open(raw) as f:
        data = build(json.load(f))
    if MAP.get("uses"):
        mark_detached(data["buildings"])
    raw_streets = os.path.join(root, "osm_streets_raw.json")
    if "--refresh" in sys.argv or not os.path.exists(raw_streets):
        with open(raw_streets, "w") as f:
            json.dump(overpass((s, w, n, e), "streets"), f)
    with open(raw_streets) as f:
        streets = build_streets(json.load(f))
    with open(os.path.join(root, "streets.json"), "w") as f:
        json.dump(streets, f, separators=(",", ":"))
    print("streets", len(streets))
    data.update(size=SIZE_M, tiles=TILES, center=[CENTER_LAT, CENTER_LON],
                attribution=MAP.get("photo", "Ortofoto: GURS DOF025 (CC BY 4.0)") + " · Stavbe in voda: © OpenStreetMap (ODbL)")
    with open(os.path.join(root, "map.json"), "w") as f:
        json.dump(data, f, separators=(",", ":"))
    print({k: len(v) for k, v in data.items() if isinstance(v, list)})
    roof_colors.main()   # how much of each roof is clay tiles, for the facades


if __name__ == "__main__":
    main()
