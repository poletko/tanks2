# Tromostovje V3 - Ljubljana and Želiv
One game on two real maps: Ljubljana, and Želiv in the Czech Republic with its monastery and the country up to Humpolec.
- `src/region.js` holds everything that differs between the two places (data folder, sizes, starting places, castle, words, names on the map) and the switch between them: buttons on the start screen and in the settings, K, L3. Only before a game; the mode stays.
- Each place keeps its own size and starting place. `?city=ljubljana|zeliv`, `?map=` the size.
- Data: `data/` is Ljubljana (its 1 km map is Poletko's own), `data/zeliv/city/` is Želiv.
- Tests: `tools/region_test.py`, `v4_test.py --city ljubljana|zeliv --km N`, `start_test.py [--ljubljana]`.

## Želiv
- The monastery is the middle, (512, 512) in game metres. Sizes: 1.6 km (`?map=1`), 3 km, 8 x 7 km (`?map=8`) and 19.5 x 12.3 km (`?map=20`) up to Hojanovice, Humpolec and Vystrkov. The map need not be square: `map.lox/hix/loy/hiy`.
- Houses, roads and water: OpenStreetMap (ODbL). Photos: CUZK orthophoto (CC BY 4.0), 3,648 squares, not in the branch; `tools/get_zeliv.py` downloads them. A missing one shows the plan.
- Grad defends the monastery: `castle` in `src/region.js`.
- Starting places: Klášter Želiv (on the big map also Humpolec, Hojanovice, Vystrkov) and three random ones from `places.json` (`src/start.js`).
- Race tracks use roads and open fields.

## The game, and Ljubljana
This was made as V3 (new graphics) and V4 (big map and the rest) and joined on the user's wish, 24 Dec 2026. In the code, `V4` in
comments, `tools/v4_test.py` and the storage keys `tromostovje.v4.*` are from then; keep the keys, they hold the user's settings.

Poletko's Tromostovje (branch `main`, commit 083724f) with the changes the user made to Tank Arena:
- auto-aim at the nearest enemy that can be hit (`turnTurret`, `pickTarget` in `src/game.js`), can be switched off
- touch controls (`src/touch.js`, `Pad` of kind `touch` in `src/input.js`); questions and shops can be tapped or clicked (`Quiz.tap`)
- settings (`src/settings.js`; button or N): volumes, music, auto-aim, minutes between breaks (3-15), subject, own keys for both keyboard players
- music (`src/music.js`): the songs in `/tank-arena/music/`, else `tunes/`
- 12 shells instead of 5
- `?info=1`: build, frame rate, music. Raise `BUILD` in `src/main.js` with every release.

Coins and bought items are shared with the original (same browser storage). Tests: `tools/browser_test.py` (his, adapted) and `tools/v2_test.py`.
V3 = V2 with new graphics, as the user asked: the look of Tank Arena V4. Rules are the same as in V2 (branch `v2`).
- `src/tankmodel.js`: Tank Arena V4's tank, drawn on a canvas; two flat pictures (hull, turret), GROW 1.12
- `src/rig.js`: the 3D monsters are shaded flat (one colour, one darker tone) with a dark outline (`outline`, `ink`); `fresh` brightens colours
- zombies (`src/coop.js`), spider (`src/monsters.js`) and race boxes (`src/powerups.js`) are drawn anew
- player names can be changed in the settings (`src/names.js`); coins stay under the first name
- 15 shells
- edges are smoothed; `?smooth=0` turns that off for slow devices

It is served as `/tromostovje/v3/`, next to `original`, which must never be changed.

## Big map
Chosen on the start screen or in the settings and remembered; `?map=1|3|8` in the address wins.
- `src/city.js` loads the city in squares of 256 m round the camera; `src/overview.js` is the small map and the big one (Z), where a tap takes everyone there.
- `data/city/` is made by `tools/build_city.py` and `tools/build_city_tracks.py` from the download of `get_ljubljana.py`.
- `data/city/photo/` holds the middle 3 km; the squares for 8 km go in beside them under the same names. A missing photo shows the drawn plan.
- Ten new race tracks each for 3 and 8 km, then the first map's ten. Coordinates are the first map's everywhere.
- Tests: `tools/v4_test.py [--km 8] [--webkit]`, `tools/v2_test.py`, `tools/browser_test.py` (these two on the 1 km map).
- `src/pads.js`: what each controller button does, set in the settings; anything not set is ignored. `src/keytext.js` puts the button and key names into the texts (`{mode}`, `{pad:fire}` ...). Test: `tools/pads_test.py`.
- `src/start.js`: where a battle starts (Tromostovje, Jamova cesta, three random places from `data/city/places.json`, made by `tools/build_places.py`). Test: `tools/start_test.py`.

## Aerial photos
They are not in this branch (too big). Without them the game shows the drawn plan (Ljubljana 1 km has its own).
- Ljubljana: `python3 tools/get_ljubljana.py 3` (or `8`), then the .jpg files into `data/city/photo/`
- Želiv: `python3 tools/get_zeliv.py 3` (or `1`, `8`, `20`); it puts them into `data/zeliv/city/photo/` itself
