# Tromostovje

A local multiplayer top-down tank game on the real centre of Ljubljana: the map is the city's 2025 orthophoto
(12.5 cm per pixel) of a 1 km square around Tromostovje, and buildings and the Ljubljanica are real obstacles
taken from OpenStreetMap. Bridges and passages through buildings are open; narrow streets a tank could
get stuck in are widened. Drive into the Ljubljanica and the tank sinks, then comes back on the same bank.
Four modes: a battle, races on ten loops through the city, co-op against zombies and monsters, and the defence of
Ljubljana Castle. The switcher at the
top left shows which one is on (click, Y or Tab to change it). In every mode, buildings can be shot down: each
takes more hits the bigger it is, then sinks in a cloud of dust into a heap of rubble you can drive and shoot over. Ruins rise again
after 2 minutes, and switching modes brings the whole city back; the castle only falls in its own mode. On-screen text is in Slovenian.

For now the game is locked to the small Ljubljana (`ONLY` in `src/maps.js`; `null` there, or `?maps=1` in the address, brings the others back).
Then the button under the mode switcher, P or L3 (left stick pressed in) in a lobby opens the list of maps; the big ones (3 x 3 km)
are tagged VELIK. The second map is **Piran**. Battle there has ? boxes strewn around town (extras, coins, rockets, mines; a taken one turns up elsewhere) and a
jump from the end of the pier over the harbour mouth: too slow and the tank lands in the water. Races run on six loops, and castle
defence holds the town walls instead.

**Snow** falls in winter (December to February), or whenever it is turned on with N or the button under the map's. It settles on
roofs and ground but not on water; tanks, monsters and blasts clear it, and new snow fills their tracks in. `?snow=1` or `0` sets it too.

The **?** button, H or F1 opens instructions for players and for whoever runs the game (in Slovenian; the English
texts are commented out next to them in `src/help.js`). The game pauses meanwhile.

## Run

    ./run.sh          # then open http://localhost:8000

There is no build step (Three.js is vendored in `vendor/`). `run.sh` starts `tools/server.py`, which also saves
editor changes; for playing only, any static web server works.

**iPad:** open the page in Safari and pair a Bluetooth Xbox or PlayStation controller. Browsers only expose
controllers on `https://` pages (or `localhost`), so for an iPad the game must be hosted on https, for example
on GitHub Pages. "Share → Add to Home Screen" runs it full screen. Sound starts after the first tap.

## Controls
**Touch:** touch the screen, then the red button to join: drive on the left, fire on the right (drag to aim), the rest is in the bar at the bottom; questions,
the shop and the mechanic are tapped. **Settings** (⚙ or O): volumes, music, minutes between breaks,
the players' names (coins, parts and questions stay with the player), other keys for both keyboard players and other buttons for the controllers.


Up to 8 players, each with their own name and colour: Klara (pink), Žiga (red), Tilen (green), Eva (purple), Filip (blue), Fando (orange),
Boss (yellow) and Biba (turquoise). Any mix of controllers and the two keyboard halves; Chrome before version 155 sees only 4 controllers, later ones 8. A controller or keyboard half joins as the name it
played as last time. Players join, leave and change before a game starts only, in every mode: X (F, /; in castle
defence only R3, C, End) switches to the next name; if somebody has it, the two swap. Before a battle starts tanks can drive around, but not fire.

A Shanwan controller in its Android mode numbers its buttons its own way; the game knows it (`LAYOUTS` in `src/input.js`).

| Controller | Action |
|---|---|
| A | join / fire |
| Left stick / D-pad | drive (the tank turns toward the stick and drives) |
| Right stick | aim turret |
| RT / RB / A | fire |
| X / LT | use the selected special weapon (hold for the mortar's range); before the start: change player |
| LB | next special weapon |
| B | leave (before the start) |
| Y | switch battle / race / co-op / castle |
| LB / RB | previous / next track (race) or route (co-op) |
| Start | start the game; during one, stop it (the only way to stop it); in the castle's prepare phase, start the wave |
| Back | your own questions for coins during a battle; questions and shop in castle defence |

- **P1:** WASD drive, Q/E turret, Space join/fire, F special weapon, R next weapon, X leave
- **P2:** arrows drive, `,` `.` turret, Right Ctrl join/fire, `/` special weapon, Right Shift next weapon, Delete leave
- **Both:** Tab battle / race / co-op / castle (not during a game), 1–0 or Page Up/Down track, Enter start / abort, N snow; M / L own questions (battle) or shop (castle) of the left / right player

Shells bounce once off walls and fly over water. Shells and rockets fired ahead get 80 % of the tank's own speed on top. A tank carries 5 shells and gets one back every 3 seconds
(the chip at the top shows them). Three hits destroy a tank; it comes back after 3 seconds, somewhere on screen.
The camera follows everyone and zooms out as players spread, up to a limit; then the screen edge holds tanks back.

**Races:** three laps of one of ten tracks along real streets (1.5–1.9 km with plenty of corners, roughly 1 to
1.5 minutes a lap; some cross themselves, but none runs alongside itself for more than 30 m). Chevrons are
painted all the way round: amber through corners, a fainter white one every 16 m along the straights, and on the
roof where a track runs through a building. The start is a chequered line; the minimap top left shows the whole loop. A lap only counts once every checkpoint (one each 50 m) has been passed in
order. Every checkpoint is a faint gate across the road; each player's next gate glows in their colour, and a
gate flashes (with a ping) as it is driven through. Shells still fly; a tank that is destroyed (1.5 s) or falls in the river comes back
on the track where it was lost, or just behind the last of the others if they are further on.

- **Catch-up:** the further behind the leader, the faster a tank drives, turns and reloads, up to 40 %
  faster 200 m back; its gun is also truer (the leader's shells stray a little). The chip shows the boost.
- **Green crates with shells on them** among the ? boxes, in every mode, refill the gun; ? boxes never do.
- **? boxes** across the track every ~190 m give a random power-up (more often turbo the further behind):
  TURBO (1.5x speed for 3 s), TROJNI STREL (next 3 shots fire three shells), ŠČIT (5 s shield),
  POPRAVILO (full health), NABOJI (full ammo). A box comes back 6 s after it was taken.
- Tanks drive and turn 50 % faster in a race than in the other modes.
- **Turbo pads**, on tracks that were given some in the editor: 1.5x speed for 1.3 s. Taken in a row, each before the last wears off,
  they add up: 1.5x, 2x, 3x, 4x, 5x. A jump's own pad counts too, but a jump is never longer than at 1.5x.
- **Jumps**, on tracks that were given some in the editor: a turbo pad, a ramp and a burning ring some 9 m up; a tank looks larger the higher it flies. With turbo and driving
  straight a tank flies through the middle of the ring, without turbo under it. A hit makes the ring and the tank blaze, with waves of light round them. Once everyone is past (or 15 s after the
  first) the ring compares them: the nearest to its middle gets 3 random power-ups, those between one each, and the
  worst burns for 3 s (never the last health) and gets a POPRAVILO to heal with. Missing the ring counts as worst; alone,
  within 1 m of the middle wins.

**Castle defence (GRAD):** the tanks hold the walls of Ljubljana Castle against waves of monsters. A 7 m wide
wall-walk runs all the way round the top, wide enough to overtake; the elevator (yellow platform on the east side)
carries tanks up and down: drive onto it and wait, or wait beside it to call it. Before each wave there is time to
prepare (75 s, then 50 s; Start begins the wave at once): everyone gets 6 free mines and a bear trap to lay around the
castle; mines here have no timer and wait until something touches them. A mine or trap used up on the walls is thrown
out where the turret points. The castle's own shop also sells traps (below), which stay from wave to wave until used up. Back (keyboard: M for the left player, L for the right) opens that player's own questions and shop at the edge
of the screen, also during a wave, and nobody stops for it: with a controller the left stick and RT/RB still drive and
fire while the D-pad and A work the panel (B or Back closes it); at the keyboard the tank drives as usual, digits and
Enter answer, and in the shop 1-9 and 0 buy the numbered tiles (Enter: another question, Esc or M/L closes). Closed, a
small tab in that corner shows the player's coins and the key that opens it. Shells, rockets and the laser fired from the
walls fly over the first 25 m of lower walls and roofs below them. Zombies, rabbits and
dinosaurs tear at the walls, spiders climb them, throwers hurl rocks at the tanks (get out of the red circle). Standing
walls are patched up between waves, fallen stretches are not, and destroyed tanks come back for the next wave. The
game is over when all the walls are down or every tank is destroyed.

Every wave also has a **boss**, a third of the way in, with a banner (its name and a tip) and a golden glow under
it; the prepare phase says which one is next and the wave's line shows its health. They come in turn, gentlest first,
so everyone meets every monster: wave 1 a sheep (trots up to the walls and goes off at their foot), 2 a worm (burrows
to the walls and bursts up at their foot), 3 a hermit (lasers the tanks, up on the walls too, from up to 70 m), 4 a
spider, 5 a bad Santa (pounds the walls with his fists), 6 an alien (floats over the walls and squeezes them), 7 a
dinosaur, and then round again. A boss has its usual hit points.

**Co-op (ZOMBIJI):** everyone together against zombies. ? boxes (extras, coins, rockets, mines) are strewn along the way. The camera leads slowly along a route through the city
(one of the race tracks, round and round, a little faster as time goes on), close enough that there is room to
take a side street. Zombies trickle in one at a time, ahead of the camera and behind it, few at first, then more and more, and more of
them the more players are still in the game. They go for the nearest tank; a bite costs 1 of the tank's 5 hit points. Shells kill a zombie with 2 hits (each hit slows it), and
there's no friendly fire. The screen edge holds tanks in: a tank it pushes into a wall, left behind in a dead
end, is crushed. A destroyed or crushed tank is out until the game ends, which is when every tank is out. Meanwhile the first player out
has an **airstrike** every 30 s (fire calls the plane, the stick flies it, fire drops one of its seven bombs on the cross hairs on the ground ahead of it; while any are left
it comes back in on the other side of the screen, then it flies off by itself) and the second one
an **articulated LPP bus** that picks up zombies: with five on board it blinks for 2.5 s, still driving, and blows up, hurting the monsters
within 13 m; another one comes 12 s later. Everybody after them takes over the **strongest monster on the screen**, outlined in their colour: the stick drives it,
fire strikes the other monsters (3 damage). Every blow that lands costs it a hit point; once it is worn out the next one is theirs 5 s later (`src/possess.js`). None of this hurts a teammate (`src/fallen.js`). With two players the game ends when the second is out, so the bus needs three.
Start or Enter plays again.

Other monsters join in as the game goes on (the first of each on time: a bunny at 15 s, a sheep at 25 s, a worm at 40 s, a hermit at 60 s, a spider
at 80 s, a bad Santa at 95 s, a dinosaur at 110 s, an alien at 140 s):

| Monster | What it does |
|---|---|
| Kamikaze bunny | fast and hopping, a bomb on its back: next to a tank it goes off in a fountain of blood (2 hit points to everything within 4.5 m). Shot, it goes off too, so not too close |
| Sheep | stands across a narrow street on the route. A tank within 6.5 m sets it off half a second later: blood, wool and 2 hit points to everything within 7 m. Shoot it from a distance (3 hits; it goes off then too) |
| Worm | travels under the ground, a moving mound of earth that leaves a cracked trail on streets and roofs; it feels tanks that move and bursts up where it last felt one (2 hit points). It takes 8 hits under the ground, but only 4 while it is up. Standing still hides you |
| Hermit | an undead hermit in a white gown and tunic, long hair and a beard. It walks up until it sees a tank from 16 m, stands and stares; every ~3 s its red eyes blaze and it fires a laser at where that tank was 2 seconds before (a red spot shows where): keep moving. 1 hit point to every tank the beam crosses; takes 6 hits, 3 points |
| Spider | big, on long legs that step over walls and up onto roofs; slow, bites for 2, takes 14 hits (and can't be hit up on a roof) |
| Dinosaur | stalks the streets. With a clear run at a tank it stops, roars and charges (18 m/s, hardly turning): dodge, and it runs into a wall, damages the house and stands dazed for a moment. Bites for 2, takes 16 hits |
| Bad Santa | waddles after the nearest tank; catching it, he lifts it over his head and throws it at the nearest house he can see (2 hit points to the tank, 3 hits to the house), or onto the ground (1). 3 hits while he holds it make him drop it. Takes 10 hits, 5 points |
| | **How they die:** a spider and a dinosaur fall apart into their pieces (legs, body, tail, head and jaw), which fly off and stay lying on the ground; a bad Santa goes up in smoke and leaves his suit behind; a hermit turns into a column of light rising to the sky. Each has its own sound. What is left stays until the game restarts |
| Alien | an octopus from space, floating over roofs and the river straight at the nearest tank. Within 10 m it grabs one with a tentacle, reels it in and squeezes (1 hit point every 1.3 s, up to 5 s); 3 hits make it let go. Takes 12 hits, 5 points |
| Dung beetle | from 50 s: pushes a ball of dung and lets it roll at a tank. The tank is dirty for 10 s: it turns half as fast and its shells stray. A shield keeps it off. The beetle rolls itself a new ball. 8 hits |
| Mosquito | from 70 s, only with two or more tanks in the game: settles on a turret and drinks a hit point every 3 s. That tank can't hurt it, only a teammate can (2 hits). It flies off when one tank is left |
| Snake | from 100 s: creeps up and winds round a tank, which can't move and is squeezed every 2 s; but whatever that tank fires hits the snake. 9 hits |
| Yeti | from 125 s: grabs a zombie near it and throws it at a tank (a red spot shows where). With none about it pounds with its fists (2 hit points). 12 hits |


**Piran's town walls (GRAD on the Piran map):** the same waves, traps and shop, but monsters come only from outside the
walls. Where a stretch falls they run through to Tartinijev trg, and each one that gets there costs the town one of its
10 lives (a boss three); with none left the game is over. Fallen stretches are built up again, weaker, between waves.

## Math break and shop

Every 8 minutes of play (in a race, once it is over) each player answers math questions of their own (2nd grade, as in Tank Arena: adding and
subtracting within 30, and word problems) on two digit wheels: stick or D-pad up/down changes the digit,
left/right picks the digit, A submits. Keyboard players can also type the digits, Backspace and Enter.
The game waits until everyone is done. Demo bots don't take part.

Each player's questions come from their own file, `vprasanja/<name>.txt`, which includes sets from `vprasanja/sklopi/`: everyone has
maths for the 2nd grade (and the made-up sums above). Change the `vključi:` line to change that; there are sets for other grades and subjects too.
With a choice of answers up/down picks one, A submits; keyboard players can press 1, 2, 3 and Enter. Two wrong tries show the answer.
With `jezik: cs` in a player's file the game talks to them in Czech
(questions, shop and notes; `sklopi/slovenscina-cs.txt` teaches Slovenian to Czechs).

- A right answer earns **3 coins**, every third wrong try costs one. After 3 wrong tries the solution is shown
  and a new question asked.
- After 3 right answers the break is over. The **shop** is not part of it. In a battle in Ljubljana weapons are sold in the
  weapon shop (below), and Back, M, L open just questions for coins. In castle defence, and in Piran's battles, the shop is each player's own (Back, M, L) at the
  edge of the screen, while the game goes on: 3 right answers open it: buy weapons
  and power-ups, answer another question for more coins, or NAPREJ to close it.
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
| PLAMENOMET | 5 | 2 | burns for 2.5 s wherever the turret points, up to 16 m, not through walls: up to 2 damage to a tank, 1 every 0.35 s to a monster |
| TURBO, ŠČIT, TROJNI STREL, POPRAVILO | 2-3 | 1 | as the race power-ups |

### The weapon shop (Ljubljana, battle mode)

In the Palača Urbanc, across the street from the church, with cross hairs painted before its door. Before or during a battle drive up to one of the
eight counters and stop: left / right leaf through the weapons above, A buys, down is a question for coins; on a keyboard 1-9 and 0 (again: buy), Backspace the question.
Nobody can fire or be hit inside, and the building can't fall. On show: rockets and bombs of every kind, a bronze dinosaur and Santa's poster.

### The mechanic (Ljubljana, battle mode)

Before or during a battle drive from Prešernov trg into the Franciscan church and stop on one of the eight lifts: that bay's panel opens, always in the same place on
the screen and with the bay's number, with the tank enlarged and the part being picked in large letters. Parts are bought with coins, stay for good and work in every mode and on both maps; parts
owned are swapped for free. Nobody can fire or be hit inside.

| Part | Price | Better | Worse |
| --- | --- | --- | --- |
| buggy | 40 | speed +15 %, turning +15 %, picks up 1.6 times as fast | one hit point fewer, slides a little |
| heavy tank | 40 | two hit points more | speed -20 %, turning -25 %, picks up slowly |
| wheels | 20 | speed +6 % | turning -25 %, slides |
| wide tracks | 20 | turning +35 % | speed -5 % |
| strong engine | 25 | picks up 2.2 times as fast | turning -12 % |
| long gears | 25 | speed +6 % | picks up half as fast |
| quick-firing gun | 30 | 40 % less between shots, a shell back every 1.1 s | shells 20 % slower, range -30 % |
| automatic aim | 35 | the turret turns to the nearest enemy in sight within 45 m and 22.5° either side of where it points, ahead of a moving one; the player picks whom by turning it, and fires | 40 % longer between shots |
| tesla tower (instead of automatic aim) | 35 | every 4 s lightning for 1 damage at the nearest enemy in sight within 16 m | speed -6 %, picks up 30 % slower |
| automatic repair | 30 | a point back after every 10 s unhurt | a shell back every 2.1 s |
| aerial | 10 | the player's animal floats over the tank | others find it too |
| colour mixer | 10 | any colour from red, green and blue, as often as you like; not one too like another player's | |
| 5 camouflage patterns | 10 each | woodland, digital, tiger, splinter, leopard, in shades of the tank's colour | |

Coins, items and parts are kept in the browser, and by `run.sh`'s server in `data/bank.json` (not in git).

### Achievements

100 of them (`src/achievements.js`), counted for each player's name in any mode and on any map; bots win nothing. Each gives 10 coins, one of 10 limited-edition
guns, one of 26 stickers for the turret's roof, the plane (200 buildings) or the teleporter (1000 m in one co-op game). The 🏆 button, T, or Back in a lobby opens the list with everyone's progress; won guns and stickers
stay for good and are put on there (not during a game) or at the mechanic. *Uničevalec zgodovine*: a historic building (`src/historic.js`)
destroyed in a battle. *Uničevalec božiča*: 10 bad Santas. Like the mechanic's parts, every gun has something it does worse:

Both sit on the turret, one at a time, instead of automatic aim or the tesla tower; they are fitted in that list or at the mechanic's. The plane is picked with LB and called with X: 15 s of flying within the screen, machine guns and 3 bombs, once a battle or wave, while the
tank stands still. The teleporter: hold X, let go, and the tank is up to 60 m away, every 20 s. Neither works in a race.

| Gun | Better | Worse |
| --- | --- | --- |
| Plečnik's | a shell counts as three against a building | slow shells, fires less often |
| Christmas snow cannon | whoever is hit is slow for 2 s | fires less often |
| rabbit's shotgun | 3 shells at once | short range, fires less often |
| rubber | shells bounce off walls four times | slower shells |
| sniper's | very fast shells, long range | fires seldom |
| golden machine gun | fires like mad | shells scatter, short range |
| castle howitzer | a shell explodes and hurts all around | very slow |
| alien seeker | shells turn towards their target | slow shells, fires less often |
| two-way | fires forward and back at once | fires less often |
| dragon's | balls of fire go through every target | short range |

### Traps

Castle defence only (`src/traps.js`), first in its shop:

| Item | Price | Uses | What it does |
|---|---|---|---|
| AVTOMATSKI TOP | 6 | 1 | a gun behind sandbags, set down behind the tank (on the walls too): fires at the nearest monster it can see within 34 m, 70 rounds, 1 damage each |
| LEDENA MINA | 4 | 2 | a monster touching it freezes every monster within 10 m for 5 s (a boss 2.5 s) |
| MEDVEDJA PAST | 3 | 2 | snaps shut on the first monster to step on it: 2 damage, held for 5 s (a boss 2.5 s) |
| JAMA | 4 | 1 | a pit: zombies, rabbits and hermits fall in and are gone; bigger monsters and bosses take 3 damage and are stuck 3 s; full after 8 |
| BODEČA ŽICA | 3 | 1 | 12 m of barbed wire across the way: monsters in it go at half speed and take 1 damage every 0.8 s, until it wears through |

Special weapons never hurt the one who fired them. Rocket, mine and mortar blasts also wear down
buildings (3 hits each), and so does the flamethrower (a hit every 0.8 s). LB, R or right Shift switches to the next weapon a player owns; its icon shows on the
player's chip and beside the tank.

## Editor

Press **F2** (or ✎) while the game runs from `./run.sh` to correct the map. Every change is saved at once
to `data/corrections.json` and applies on top of the OpenStreetMap data, so downloading OSM again keeps it.

| Tool | Use |
|---|---|
| 1 Zaprto | draw an area tanks can't drive on (stairs, bollards, market stalls) |
| 2 Odprto | draw an area tanks can drive on (a passage OSM doesn't have) |
| 3 Višina | click a building, then + / − (Shift: 0.5 m) to change its height, 0 to go back to automatic |
| 4 Proge | fix a race track: drag its control points (the white square is the start), click the line to add one, right-click a point to remove it; Page Up / Page Down for the other tracks, H hides a track from the game, R goes back to the automatic line. Red on the line: too narrow for a tank. **J** puts a jump on the track at the mouse: ramp, turbo pad and burning ring in the right places. Drag any of them (the ramp takes the others along), + / − moves the ring up and down, right-click removes a part (the ramp: the whole jump). Dots show the flight with turbo (green: through the ring, red: past it or no room), grey ones without. **T** puts a turbo pad at the mouse; the number by each pad is the speed after it when all are taken flat out |

Click to add points, double-click or Enter to finish, Backspace removes the last point, Esc cancels.
Right-click an area to delete it. Drag with the right mouse button or use the arrow keys to pan; the wheel zooms.
Track changes go to `data/custom_tracks.json`, keyed by the track's name, so rerunning `tools/build_tracks.py`
keeps them as long as it still finds a track of that name. Leaving the editor sends a race back to its lobby.
The editor only appears with the local server, not on a static host.

## Map data

    python3 tools/fetch_map.py         # orthophoto + OSM buildings, water, bridges, streets -> data/ (--refresh for new OSM)
    python3 tools/build_collision.py   # data/map.json -> data/collision.png (distance fields), widens narrow streets
    python3 tools/build_tracks.py      # data/streets.json + collision.png -> data/tracks.json (~3 min)

**Ljubljana 3 km** (in the list: Ljubljana, VELIK) has its walls, houses and tracks in `data/city/`. Ljubljana's aerial photos, for both its maps, are in `data/photo/`:
about 123 MB, in git. `python3 tools/fetch_photos.py` downloads any that are missing (`--middle`: only the small map's).
Where there is none the game shows a drawn plan.
`data/ortho.jpg` (GURS) is now only for the tools, such as `roof_colors.py`.
**Želiv** (a big map in the Czech Republic) is made the same way, in `data/zeliv/`; its photos (© ČÚZK, CC BY 4.0) are not in git: `python3 tools/fetch_photos.py --map zeliv`.

All three take `--map piran` for Piran (`data/piran/`; settings of both maps in `tools/maps.py` and `src/maps.js`).
`python3 tools/street_test.py --map piran` then checks that a tank fits through every street.

`build_collision.py --debug` writes `data/narrow_debug.png` (widened spots in red) and `build_tracks.py --debug`
writes `data/tracks_debug.png`. Widening only changes collision: the buildings still look the same, and a tank
in a widened spot shows as a silhouette with a red outline through the wall.

Some houses look like the real ones: `data/facades.json` and `data/piran/facades.json` give their colours, storeys,
windows and ground floors by OSM id, read by eye from photos on Wikimedia Commons (each house names its photo; authors
and licences are in the files). The fields are described in `src/facades.js`; add a house there and reload.

`tools/facades.py` helps with adding more, on every map (`--map piran`, `zeliv`, or `ljubljana3` for the houses round the small
map). It needs numpy and Pillow. What a house looks like is still read by eye, yours or an AI assistant's:

1. `python3 tools/facades.py links` writes `foto/links-ljubljana.md`: the views in Google Earth that show the most houses not done yet.
2. Open one, wait until it has loaded, take a screenshot of the whole browser window and copy the address (it changes as you move).
3. `python3 tools/facades.py outline NAME shot.png 'ADDRESS' --tiles` draws each house's outline and number on it, in
   `foto/outlines/`: green with a * for those done. If they are off, `--ground` moves them up or down.
4. `python3 tools/facades.py colour NAME 710=1240,980 --white 940,550` gives house 710's colour at that pixel of the screenshot;
   `--white` is a white wall in the same light. Count the storeys above the ground floor and look at the windows yourself.
5. `python3 tools/facades.py set 710 wall=#e6d2a8 floors=3 ground=shop src=NAME --photo 'what it shows, author, licence'` writes it down.
6. `python3 tools/facades.py check` finds mistakes; `python3 tools/browser_test.py --only facades` checks that the game draws it so.

`colour`, `set` and `check` work with any photo, your own or one from Wikimedia Commons too. Screenshots stay in `foto/`, which is not in
git: Google's pictures may not be passed on, and its terms also limit making data from them, so prefer your own or free photos.

All other building walls get generated facades: old-town plaster with
windows and shop fronts, or one of eight concrete and glass styles for buildings at least 15 m tall whose roof
on the orthophoto isn't clay tiles (`fetch_map.py` measures that with `tools/roof_colors.py`), varied so
neighbouring high-rises differ. Ljubljana Castle gets pale stone walls, a few arched windows and battlements.

For another place in Slovenia add a map to `tools/maps.py` and `src/maps.js`. When moving the centre of an existing one,
delete its `tiles/` first: existing tiles are not downloaded again.

Sources: Ljubljana's aerial photos © Mestna občina Ljubljana, DOF 2025 (free to use and pass on, but not commercially); the tools' and
Piran's orthophoto © GURS, DOF025 (CC BY 4.0); Želiv's © ČÚZK (CC BY 4.0); buildings, water and bridges © OpenStreetMap contributors (ODbL);
looks of real houses after photos on Wikimedia Commons, listed in the `facades.json` files.

## Test

    python3 tools/browser_test.py --shots /tmp/shots   # headless Chrome; must print OK
