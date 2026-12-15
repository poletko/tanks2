# Tromostovje

A local multiplayer top-down tank game on the real centre of Ljubljana: the map is the GURS orthophoto
(25 cm per pixel) of a 1 km square around Tromostovje, and buildings and the Ljubljanica are real obstacles
taken from OpenStreetMap. Bridges and passages through buildings are open; narrow streets a tank could
get stuck in are widened. Drive into the Ljubljanica and the tank sinks, then comes back on the same bank.
Two modes: a battle, and races on ten loops through the city. In every mode, buildings can be shot down: each
takes more hits the bigger it is, then collapses into rubble you can drive and shoot over. Ruins rise again
after 2 minutes, and switching modes brings the whole city back; the castle cannot be destroyed. On-screen text is in Slovenian.

## Run

    ./run.sh          # then open http://localhost:8000

There is no build step (Three.js is vendored in `vendor/`). `run.sh` starts `tools/server.py`, which also saves
editor changes; for playing only, any static web server works.

**iPad:** open the page in Safari and pair a Bluetooth Xbox or PlayStation controller. Browsers only expose
controllers on `https://` pages (or `localhost`), so for an iPad the game must be hosted on https, for example
on GitHub Pages. "Share → Add to Home Screen" runs it full screen. Sound starts after the first tap.

## Controls

Up to 5 players, each with their own name and colour: Klara (pink), Žiga (red), Tilen (green), Eva (purple) and
Filip (blue). Any mix of controllers and the two keyboard halves. A controller or keyboard half joins as the name it
played as last time; in the race lobby X (F, /) switches to the next free name.

| Controller | Action |
|---|---|
| A | join / fire |
| Left stick / D-pad | drive (the tank turns toward the stick and drives) |
| Right stick | aim turret |
| RT / RB / A | fire |
| X / LT | use the selected special weapon (hold for the mortar's range); in the race lobby: next name |
| LB | next special weapon |
| B | leave |
| Y | switch battle / race / co-op |
| LB / RB | previous / next track (race) or route (co-op) |
| Start | start the race or co-op game; during one, abort it (the only way to stop it) |
| Back | the math break and shop (between games) |

- **P1:** WASD drive, Q/E turret, Space join/fire, F special weapon, R next weapon, X leave
- **P2:** arrows drive, `,` `.` turret, Right Ctrl join/fire, `/` special weapon, Right Shift next weapon, Delete leave
- **Both:** Tab battle / race / co-op (not during a race or co-op game), 1–0 or Page Up/Down track, Enter start / abort, M shop

Shells bounce once off walls and fly over water. A tank carries 5 shells and gets one back every 3 seconds
(the chip at the top shows them). Three hits destroy a tank; it comes back after 3 seconds, somewhere on screen.
The camera follows everyone and zooms out as players spread, up to a limit; then the screen edge holds tanks back.

**Races:** three laps of one of ten tracks along real streets (1.5–1.9 km with plenty of corners, roughly 1 to
1.5 minutes a lap; some cross themselves, but none runs alongside itself for more than 30 m). Chevrons are
painted all the way round: amber through corners, a fainter white one every 16 m along the straights, and on the
roof where a track runs through a building. The start is a chequered line; the minimap top left shows the whole loop. A lap only counts once every checkpoint (one each 50 m) has been passed in
order. Every checkpoint is a faint gate across the road; each player's next gate glows in their colour, and a
gate flashes (with a ping) as it is driven through. Shells still fly; a destroyed tank comes back at its last checkpoint after 1.5 s.

- **Catch-up:** the further behind the leader, the faster a tank drives, turns and reloads, up to twice as
  fast 200 m back; its gun is also truer (the leader's shells stray a little). The chip shows the boost.
- **? boxes** across the track every ~190 m give a random power-up (more often turbo the further behind):
  TURBO (1.5x speed for 3 s), TROJNI STREL (next 3 shots fire three shells), ŠČIT (5 s shield),
  POPRAVILO (full health), NABOJI (full ammo). A box comes back 6 s after it was taken.

**Co-op (ZOMBIJI):** everyone together against zombies. The camera leads slowly along a route through the city
(one of the race tracks, round and round, a little faster as time goes on), close enough that there is room to
take a side street. Zombies trickle in one at a time, ahead of the camera and behind it, and go for the nearest
tank; a bite costs 1 of the tank's 5 hit points. Shells kill a zombie with 3 hits (each hit slows it), and
there's no friendly fire. The screen edge holds tanks in: a tank it pushes into a wall, left behind in a dead
end, is crushed. A destroyed or crushed tank is out until the game ends, which is when every tank is out.
Start or Enter plays again.

## Math break and shop

Every 8 minutes of play (in a race, once it is over) each player answers math questions of their own (2nd grade, as in Tank Arena: adding and
subtracting within 30, and word problems) on two digit wheels: stick or D-pad up/down changes the digit,
left/right picks the digit, A submits. Keyboard players can also type the digits, Backspace and Enter.
The game waits until everyone is done. Demo bots don't take part.

**For now the break asks social studies instead** (`QUIZ_SUBJECT = 'druzba'` in `src/quiz.js`; set it to `'math'` to go
back): questions from the 5th grade textbook Radovednih pet, Družba, pages 10-37 (`src/druzba.js`), each with three
answers. Up/down picks one, A submits; keyboard players can press 1, 2, 3 and Enter. Two wrong tries show the answer.

- A right answer earns **3 coins**, every third wrong try costs one. After 3 wrong tries the solution is shown
  and a new question asked.
- After 3 right answers the **shop** under the question opens: buy weapons and power-ups, answer another
  question for more coins (B leaves it for the shop), or NAPREJ to finish.
- Coins and bought items belong to the player's name and are kept in the browser (localStorage), so they last
  between visits. An item lasts until it is used, in any mode
  (in co-op the weapons hurt only zombies).

| Item | Price | Uses | What it does |
|---|---|---|---|
| RAKETA | 4 | 3 | fast rocket that explodes on the first wall or tank: 2 damage within 6 m |
| MINA | 3 | 3 | dropped behind the tank, armed after 1 s, goes off under the next enemy, or by itself after 10 s: 2 damage within 6 m |
| MINOMET | 5 | 3 | hold to walk the target out (15-80 m), let go to fire over the rooftops: 2 damage within 6 m |
| TESLA | 5 | 2 | zaps the nearest enemy within 28 m, then jumps to anyone within 9 m of the last one: 1 damage each |
| LASER | 6 | 2 | an instant beam to the first wall that hits everyone along it: 2 damage each |
| TURBO, ŠČIT, TROJNI STREL, POPRAVILO | 2-3 | 1 | as the race power-ups |

Special weapons never hurt the one who fired them. Rocket, mine and mortar blasts also wear down
buildings (3 hits each). LB, R or right Shift switches to the next weapon a player owns; its icon shows on the
player's chip and beside the tank.

## Editor

Press **F2** (or ✎) while the game runs from `./run.sh` to correct the map. Every change is saved at once
to `data/corrections.json` and applies on top of the OpenStreetMap data, so downloading OSM again keeps it.

| Tool | Use |
|---|---|
| 1 Zaprto | draw an area tanks can't drive on (stairs, bollards, market stalls) |
| 2 Odprto | draw an area tanks can drive on (a passage OSM doesn't have) |
| 3 Višina | click a building, then + / − (Shift: 0.5 m) to change its height, 0 to go back to automatic |
| 4 Proge | fix a race track: drag its control points (the white square is the start), click the line to add one, right-click a point to remove it; Page Up / Page Down for the other tracks, H hides a track from the game, R goes back to the automatic line. Red on the line: too narrow for a tank |

Click to add points, double-click or Enter to finish, Backspace removes the last point, Esc cancels.
Right-click an area to delete it. Drag with the right mouse button or use the arrow keys to pan; the wheel zooms.
Track changes go to `data/custom_tracks.json`, keyed by the track's name, so rerunning `tools/build_tracks.py`
keeps them as long as it still finds a track of that name. Leaving the editor sends a race back to its lobby.
The editor only appears with the local server, not on a static host.

## Map data

    python3 tools/fetch_map.py         # orthophoto + OSM buildings, water, bridges, streets -> data/ (--refresh for new OSM)
    python3 tools/build_collision.py   # data/map.json -> data/collision.png (distance fields), widens narrow streets
    python3 tools/build_tracks.py      # data/streets.json + collision.png -> data/tracks.json (~3 min)

`build_collision.py --debug` writes `data/narrow_debug.png` (widened spots in red) and `build_tracks.py --debug`
writes `data/tracks_debug.png`. Widening only changes collision: the buildings still look the same, and a tank
in a widened spot shows as a silhouette through the wall.

Building walls get generated facades (no real facade photos exist as open data): old-town plaster with
windows and shop fronts, or one of eight concrete and glass styles for buildings at least 15 m tall whose roof
on the orthophoto isn't clay tiles (`fetch_map.py` measures that with `tools/roof_colors.py`), varied so
neighbouring high-rises differ. Ljubljana Castle gets stone walls, arched windows and battlements.

Change `CENTER_LAT`, `CENTER_LON` and `SIZE_M` in `fetch_map.py` for another place in Slovenia
(then `SPAWN_CENTER` in `src/game.js`). Delete `data/tiles/` first: existing tiles are not downloaded again.

Sources: orthophoto © GURS, DOF025 (CC BY 4.0); buildings, water and bridges © OpenStreetMap contributors (ODbL).

## Test

    python3 tools/browser_test.py --shots /tmp/shots   # headless Chrome; must print OK
