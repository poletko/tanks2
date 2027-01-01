# Tromostovje: notes for editing

Top-down local multiplayer tank game on real Ljubljana data, in the browser (Three.js, plain ES modules,
no build step, no npm). Driving, controls and tuning follow Tank Arena (`../game/tanks.py`) at
10 Arena pixels per metre.

## Files
- `index.html`: page, HUD styles. `src/main.js`: HUD and boot. `src/game.js`: everything in play.
- `src/maps.js`: the maps, Ljubljana (`data/`), Piran (`data/piran/`), Ljubljana 3 km (`ljubljana3`, city.js) and Želiv (`zeliv`, city.js; no `data`: nothing but squares), and what differs between them (`MAP`: spawn, jumps,
  loot, facades, defence); `switchMap` reloads the page with `?map=` and remembers it. For now `ONLY` locks it to the small Ljubljana (`LOCKED`: no list, no help on the others; the user's wish); `?maps=1` unlocks it, as the browser test's `open_page` does. `tools/maps.py` is the data tools'
  side: all of them take `--map piran`. P, L3 (`map` action) in a lobby or the button under the modes opens
  the list of them (`src/mapmenu.js`, `MapMenu`, `hud.maps`; the game is `paused` meanwhile, `paused.pad` gets the controllers); those with `city` are tagged VELIK.
- `src/city.js`: the 3 km map (`loadCity`): the 1 km one's houses, tracks and corrections plus `data/city/` (from Peter's branch), in the same coordinates,
  so x and y run from -1024 to 2048: use `map.x0`, `map.y0`, `map.size` and `Field.at`, never cells counted from 0. Its fields are bytes (`Field.scale` 10), `map.reach`
  comes ready. Its aerial photos are photos.js's; the drawn plan shows where there are none.
  The editor is off there: edit on the small map. Želiv (`data/zeliv/`, the middle 3 km of Peter's 19.5 km) has only these files, no small map, corrections or
  mechanic; its monastery is `MAP.castle` with `whole`: several buildings under one wall-walk. `MAP.words`: what the HUD calls each map's castle.
- `src/photos.js`: `Photos` (`map.photos`, both Ljubljanas and Želiv; `MAP.photo` says where from) keeps the aerial photos round the camera on the graphics card, a coarse plan
  under them. Ljubljana's (`data/photo/`, the city's of 2025, not for commercial use, `tools/fetch_photos.py`) are in git, Želiv's aren't.
- `src/jumps.js`: ramps over the water (`Jumps`, from the end of Piran's pier over the harbour mouth, battle and race only): `t.fly` while in the air (no driving, no
  water, `t.lift` drawn); below `need` of full speed the tank lands short, in the water.
- `src/stunts.js`: jumps on race tracks (`Stunts`, `game.stunts`; race only): turbo pad, ramp and burning ring, saved per track in
  `custom_tracks.json` (`jumps`), placed in the track editor (J: `newJump` finds a straight, wide spot). `arc(u, s)` is the flight by speed (changing it: saved rings hold their height, move them too);
  `t.fly.stunt` marks a tank in it (jumps.js skips those). `pass` notes who went by a ring and how far off, `judge` gives
  the prizes once everyone has (3 / 1 / burning and a repair: agreed with the user).
  Turbo pads on their own are a track's `boosts` (T in the editor); pads in a row chain (`roll`, `t.chain`, `rush`) up to `CHAIN`'s 5 times
  the speed, over `MAX_SPEED`; `chains(track)` predicts it for the editor. A tank then covers metres per step: check things along its way.
- `src/townwall.js`: Piran's castle defence (`TownWall extends Castle`, as `game.castle`): an open wall-walk (`PLAN`, see `Deck`) over a
  breakable wall in place of the real one and its gate. A fallen stretch opens the tank field (`ground()`), monsters follow
  `Flow` (Dijkstra on a 1 m grid, recomputed when a stretch falls) through it to Tartinijev trg and take the town's
  `lives`; `z.coming`/`z.through` mark those on the way. Its camera (`look`) follows the tanks, never past `view`, the whole of it (`bounds()`). Fallen stretches are rebuilt weaker between waves.
- `src/world.js`: ground (`map.photos`, on Piran `ortho.jpg`), drivable-area overlay (shader on `collision.png`), buildings
  extruded to `buildingHeight()` with orthophoto roofs and sun-shaded walls. `Z` holds layer heights.
- `src/snow.js`: snowfall (`Snow`, `game.snow`; N): `level` 0-1 lies everywhere but on water; `snowy(material)` lets it settle on a basic
  material (ground, roofs, rubble), the facades, wall-walk and `Rig`s take `SNOW_LEVEL`. Marks (`track`, `clear`: treads, monsters' feet, every
  scorch) are pressed into the GPU texture `bare` and a coarse CPU grid; `at(x, y)` says how much lies there, `take(x, y)` picks some up
  (meant for monsters that will throw snowballs). Hidden while the editor is open. `?snow=1|0`, else as last time, else in winter only.
- `src/facades.js`: generated facades: a canvas atlas (6 old-town plaster styles, concrete strip, glass; an
  upper-floor bay and ground-floor shop/door bays each) and the wall shader that fits whole bays along each wall
  and whole floors up it. Tall buildings (>= 15 m) whose roof isn't clay tiles get one of 8 modern styles,
  neighbours (within 90 m) different where possible; Ljubljana Castle (`k: 'castle'` from `fetch_map.py`) gets
  pale stone, a few arched windows and battlements on a parapet above its roof. Piran has its own set (`PIRAN`: Venetian
  colours, each style with its own windows, shutters and an alternative bay with a balcony, washing, flowers ...), picked
  in `facadeStyles` by what the building is (`u` church, palace, gothic; `d` a detached villa) and unlike its neighbours.
  Real houses: `data/facades.json`, `data/piran/facades.json` (by OSM id, read by eye from Commons photos, `src` says which): colours,
  `floors`, `bay`, window and ground floor kinds, described above `useReal`, which gives each different one an atlas column after the
  generated ones (`COLS` per band, room for 192). Wall, ground floor and trim colours are not in the atlas but per building (`facadeColours`, attributes
  `paint*`), so they don't make a look different: the atlas is transparent where the wall shows, and drawn twice, with black and with white trim; `b.real` in `map.json`'s buildings, set by `loadMap`. A real house's storeys go to the shader as a negative `wall.z`.
- `src/map.js`: loads `data/map.json` + `data/collision.png`; `Field.at/normal/collideCircle`; `reachable`;
  `applyAreas` recomputes the tank field around an edit from `field.base` plus every correction area in order.
- `src/race.js`: tracks from `data/tracks.json` with the track editor's changes, their markings (`TrackMarks`: amber in corners, every
  `STRAIGHT_GAP` on straights, on the roof over a passage via `roofAt`, back on the ground once that building is down),
  checkpoint gates (`Gates`: each player's next one lit in their colour), laps and checkpoints (`Race`; `race.all`
  includes tracks hidden in the editor, `race.tracks` doesn't).
- `src/tracks.js`: edited tracks: control points (`ctrl`) -> points, clearance, corners, checkpoints (`buildTrack`, as
  `build_tracks.py`); saved in `data/custom_tracks.json` by track name (`{ctrl}` or `{hidden: true}`).
- `src/load.js`: data loads with retries (headless Chrome sometimes aborts the first image request at startup).
  `game.mode` is 'battle', 'race', 'coop' or 'castle' (Y / Tab cycles, `Game.nextMode`); a race goes lobby -> countdown -> racing -> done. While racing,
  `p.boost` (0-1, from metres behind the leader, `Race.metres`) scales speed, turning, reload and aim (`CATCHUP`).
  In a race everything drives `RACE_PACE` faster (`game.js`); `build_tracks.py` still times its laps at the normal speed.
- `src/powerups.js`: ? boxes along the track (`PowerUps`) and, on maps with `loot`, strewn around town in battle (`Loot`: also coins and
  items for the bank; a taken one turns up elsewhere) and in co-op along the route (`Loot.along`); `Game.powerUp` applies what one gives. The boxes are 3D cubes, one geometry for all. Shells come only in green crates of their own (`b.ammo`, `fill`), never out of a ? box: the user's wish.
- `src/destruction.js`: destructible buildings, in every mode (`Destruction`): hit points from volume
  (`HP_PER`), shell impacts via `hit` (nearest footprint, so a shared wall counts once), wear shown by
  `setBuildingDamage` (`world.js`), collapse with rubble and opened fields, `restoreAll` on mode switch and
  on opening the editor, and a ruin rising again after `REBUILD_TIME` once no tank is on it. The castle can't fall.
  The fall takes about 2 s (`sinkBuilding` in world.js sinks the shape `buildingShape` made); everything slow is a job (generators, a few ms per step):
  the heap, `solveAreas` in map.js, whose result `commitAreas` puts in the tank field once the building is a ruin. `heightAt(x, y)`: how high the rubble lies there;
  tanks, monsters, boxes and traps stand on it. `hit(x, y, by)`/`collapse(i, by)`: `by` is the tank that did it, for the achievements.
- `src/rubble.js`: `Heap` (a height grid over the footprint and its mesh, at most `HEAP_MAX`), `Debris` (lumps and dust, two instanced meshes of a
  fixed size; when all lumps are in use the oldest ruin loses its own), `footing` (how a tank stands on it). Rubble slows nobody and stops no shells.
- `src/achievements.js`: the 100 achievements (`ACHIEVEMENTS`: a `stat` and its `goal`, prize 10 coins or a `part`) and `Deeds` (`game.deeds`), told
  what happens by hooks all over the game: `did`/`best`/`saw` count only while a game is running, `add`/`most`/`note` always. Kept in the bank per name
  (`won`, `tally`, `seen`; merged by union and maximum). Exactly 100: the user's wish. Bots win nothing. `src/historic.js`: the historic buildings by OSM id.
- `src/trophies.js`: the list of achievements (`Trophies`, `hud.trophies`; 🏆, T, Back in a lobby; pauses the game), where won guns and stickers are
  put on on any map, and the note when one is won (`deeds.news`). `src/sticker.js`: the stickers' badges.
- `src/help.js`: the help screen (`Help`; ? button, H, F1; sets `game.paused`) and the modes' names (`MODE_TEXT`, for
  `Hud.showMode`'s switcher and banner), in Slovenian with the English twin of each block commented out below it: change both.
- `src/icons.js`: canvas icons for the shop's items: in shop tiles, player chips, and beside each tank (`Tank.icon`).
- `src/parts.js`: what the mechanic sells (`SLOTS`; a mixed colour is the fit's `mix`, camouflage is drawn by rig.js's `coat`; `Game.clash`: too like another's), each part with a drawback (agreed with the user), and `statsOf(fit)`: the factors
  `Game.update` and `fire` apply (`t.stats`). `Game.dress(p)` puts a player's saved fit and colour on (bots: standard); `p.own` is their own colour,
  `p.color` what they wear. Driving eases in: `t.go` is the share of full speed (`PICK_UP`, `BRAKE`), `t.way` where it moves (wheels slide).
  Tanks are drawn `DRAW_SCALE`, larger than what collides and is hit (`TANK_R`): the user's wish.
  Vehicles are the slot `body` (`BODIES` in tankmodel.js draws them, under the usual turret); `hp` in a part's stats adds to what the mode gives (`Tank.baseHp`, `fitHp`).
  Guns and stickers won with achievements are parts too (`award: true`, `GUNS`, `STICKERS`): no price, `bank.award` gives them, the mechanic shows only
  those owned. What such a gun's shells do (`pellets`, `bounces`, `pierce`, `splash`, `seek`, `chill`, `wall`, `back`) is in `Game.fire`/`updateBullets`, its looks in tankmodel.js's `GUNS`.
- `src/gadgets.js`: parts that work by themselves (`autoAim` or `autoZap`, one slot; `autoMend`), called per tank from `Game.update`.
- `src/hall.js`: a building tanks drive into (`Hall`, `game.halls`, `Game.indoors`; `ok` false on Piran): open in battle mode, its lobby too (`setOpen`,
  through `Game.refreshArea`), roof off while someone is near (`fold`), bays, `t.housed` (the hall it is in: no firing, no harm), `t.grace` after it. It can't fall.
  Two of them: `src/garage.js` (`Garage`, `game.garage`, `MAP.garage`), the mechanic's in the Franciscan church, and `src/armoury.js` (`Armoury`, `game.armoury`, `MAP.armoury`), the weapon
  shop in the Palača Urbanc (`src/counter.js`: `Counter extends Workshop`, its menu). Where there is one, a battle's weapons are sold only there and `toggleDesk` opens just questions (`slot.shop` null, `askOn`): agreed with the user.
  Every open panel (but touch) has a place of its own on the screen, in a hall the one of its bay (`Hud.seats`, `.seat` in index.html, font from container units; the castle's shop is then `QuizView.stall`: icons, and the one picked in large letters); large text is the user's wish.
  `src/workshop.js`: a player's menu there (`Workshop`, stands in for `p.desk`) and the turning tank in it (`Preview`, drawn on the
  game's canvas behind the panel's window `.gview`). `src/avatars.js`: each person's animal, over a tank with an aerial.
- `src/bank.js`: coins, bought items and tank parts per player name in localStorage (`Bank`) and, with the dev server, `data/bank.json` (`link`, `merge`), the shop's `ITEMS`. Also the
  name each controller or keyboard half played as last time (`padName`).
- `src/quiz.js`: the math break every `settings.breakMinutes` (8) of play, a race first finishing (`Game.checkQuiz`; `Quiz`, drawn by `QuizView` as HTML over the game): questions as in
  `../game` (`makeQuestion`, 2nd grade, within `QUIZ_MAX`), coins via the bank, no shop. The shop is each player's own panel (`Game.toggleDesk`, `shopOpen`), only during
  a battle or castle defence (the user asked for that). While `game.quiz` is set,
  `Game.update` runs only the quiz: the game is frozen. Only players at a real controller or keyboard take part.
  What each player is asked comes from `src/questions.js`: their own plain text file `vprasanja/<name>.txt` (`fileOf`:
  klara, ziga, tilen, eva, filip, fando, boss, biba), which the user edits by hand: questions with `+` right and `-` wrong answers (a choice,
  up/down or keys 1-3, two tries; wrongly tried options struck through and skipped), `= n` numbers for the wheels,
  `vključi:` other files (the sets in `vprasanja/sklopi/`: 5th grade English and social studies, maths for grades 2-4, Slovenian for Czechs),
  `jezik: cs`: the game talks to that player in Czech (`src/lang.js`; nobody at present: new notes to a player go in `NOTES_CS` too),
  `računi do N` made-up sums (`makeQuestion(max)`), `naslov:` the subject. Each player has a shuffled deck of their own.
  The format is described at the top of each player's file and of questions.js; keep them in step.
- `src/weapons.js`: special weapons bought in the shop (`Weapons`): rocket, mine (goes off when touched or after
  `MINE_FUSE`, except in castle defence), mortar (hold to aim), tesla, laser, flamethrower (`streams` following
  the turret, drawn by `Flames`); the cycle button picks the next one owned (`Weapons.cycle`);
  power-up items go through `Game.powerUp`. They hurt `game.targets()` allowed by `game.foe()` via `game.damage()`.
- `src/plane.js`: the plane won with an achievement (`Planes`, `weapons.planes`): `t.flight` holds its player's tank still, `p.flown` says this game's
  or wave's flight is used up (`Weapons.clear`, `Castle.prepare` give it back). A flight's x, y is the ground seen under it; `sync` draws it high above that.
  Both the plane and the teleporter are `extra` parts (`parts.js`), so one at a time and only while fitted (the user's wish). The teleporter is in weapons.js: `t.hop` while aiming, `landing`, `jump`, `p.hopAt`. Both are `ITEMS` with `won`, never sold.
- `src/coop.js`: co-op (`Coop`, `game.mode === 'coop'`, state lobby -> play -> over). The camera follows the selected
  track as a route (`d` metres along it, `centre()` smoothed, `COOP_VIEW`); `holdTanks` keeps tanks on screen and
  crushes one the edge pushes into a wall; zombies trickle in off screen (`spawn`, as often as `pace` says: more with
  time and with the players still in), steer at the nearest tank (`walk`). Tanks there have `COOP_HP`; `p.out` means out until
  the game ends (`Game.killTank`). Shells and weapons hit only zombies (`Game.foe`, `updateBullets`).
  `coop.zombies` holds every monster, by `kind` (zombie, bunny, sheep, worm, hermit, spider, santa, dino, alien, and those of beasts.js; `pickKind`; an alien holding a tank sets its position each frame, after tanks move). A hermit fires
  at `past(t, HERMIT_LAG)`, from `t.past` (each tank's recent positions, recorded in `updateZombies`). A bad Santa sets `t.carried` on a
  tank he holds (no driving, `holdTanks` skips it) and throws it at `throwSpot` (`flights`); `t.lift`/`t.tumble` only draw it higher
  (`Tank.sync`), unlike `t.z`, which means up on the castle walls. A worm under the ground
  has `under` set; it can be hit there too, and hits count `WORM_SOFT` times while it is up.
- `src/detour.js`: how a monster on foot (`walkTo`) gets round what stops it: backs off in an arc, then drives the shorter path along the wall
  (`plan`, tried both ways first) until its target is free ahead. `z.jostled`/`z.crowded`: others were in the way, `z.lost`: no way round.
  Pushes between monsters go through `Coop.nudge`, never through a wall. The castle's courtyard is closed in castle defence (`Castle.ground`).
- `src/fallen.js`: what those out of co-op do (`Fallen`, `coop.extras`; the user's wish): the first an airstrike every 30 s (`r.plane`, flown by the player, bombs fall on the cross hairs `LEAD` ahead, wraps round the screen until they are gone), the second the articulated LPP bus that takes 5 zombies and blows up,
  the rest the strongest monster on the screen (`src/possess.js`): `z.rider` is its player; `Coop.updateZombies` skips it, nobody else hurts it, blows wear it. Its outline is child meshes (`outline`): drop them before the rig goes to remains.js.
  Roles go by pad id, in the order they fell; `status` is on the player's chip, `news` in the prompt.
- `src/castle.js`: castle defence (`Castle extends Coop`, `game.mode === 'castle'`, lobby -> prepare -> wave -> ... ->
  over; `game.horde` is whichever of the two is on). `Deck`: the wall-walk along `RING` (`WALK` wide, over the castle,
  which is lowered to `CASTLE_H` in this mode); `Lift`: the elevator. A tank's height is `t.z`, and `fieldFor(t)` gives
  the field it drives on (walk, platform or ground). What a tank on the walls fires starts from `below()`, the ground
  point seen under its barrel, and is drawn over everything (`Game.drawOver`). Walls are `SEGMENTS` with hit points
  (`hitWall`); monsters attack `foot` points (`quarry`). Each player's questions and shop are their own `Quiz` in
  `p.desk` (`Game.toggleDesk`, `updateDesks`, in battle too, drawn by `Hud.drawDesks`), not `game.quiz`, so nothing freezes, the owner's tank
  neither: a controller's D-pad and A go to the panel and the tank uses `pad.stick` and `shoot` (RT/RB); a keyboard's
  digits and Enter go through `Game.deskKey` (`Quiz.shopKey` in the shop). What a tank on the walls fires ignores the
  shell field for its first `HIGH_CLEAR` metres (weapons.js), flying over the lower walls and roofs below. `p.free`:
  free mines on top of bought ones (`Weapons.count/take`). Each wave has a boss (`BOSSES`, `bossOf(n)`, queued as
  `boss:kind`; `c.boss`, `bossNews` for the HUD banner, names in `BOSS_TEXT` in help.js). Here a sheep walks to the walls
  (`updateSheep`), a worm goes for their foot (`updateWorm`, `erupt`), an alien squeezes them instead of grabbing tanks,
  Santa pounds them, and a hermit fires at any tank within `HERMIT_REACH`, up on the walls too (`laserTarget`).
  `c.traps` (`src/traps.js`, `Traps`): what the castle's own shop sells (`ITEMS` with `castle: true`, `CASTLE_SHOP` in
  quiz.js; `Weapons.owned` hides them in other modes): automatic gun, ice mine, bear trap, pit, barbed wire, laid with
  the special button (`Traps.place`) and kept from wave to wave. A monster held or frozen has `z.stop` (seconds), and
  `Coop.updateZombies` skips it meanwhile. Towers (`TOWER_KEYS`: the gun, tesla, fire, mortar and frost towers) work
  as long as they stand; monsters within `TOWER_LURE` go for them (`Castle.quarry`), hit them (`Traps.hurt`, `TOWER_BLOW`)
  and blasts wreck them (`Traps.blast`). A stretch of wall that is hit glows red (`alarm`, `updateAlarm`); a monster hidden
  by the castle shows as a red outline drawn with `GreaterDepth` at `GHOST_Z` (`updateGhosts`). Waves from the 3rd bring
  hermits, from the 5th bad Santas too.
- `src/beasts.js`: mosquito, yeti, snake and dung beetle (`BEASTS[kind]`: make, update, draw, release, die; coop.js calls them), looks in `src/beastrigs.js`.
  A mosquito on a tank has `z.host`: that tank can't hurt it (`Game.foe`, `Coop.hurt`, `zombieAt`'s `by`), only a teammate; none come with one tank left (`crew`): the user's wish.
  A zombie a yeti holds is `o.held`, one in the air `o.air` (`aloft`); skip both wherever monsters walk or are hit by the ground. `t.bound`: the snake round a tank, which
  can't move, and all it fires hits the snake (`Game.fire`). `c.balls`: beetles' balls rolling; `t.dirt`: seconds a tank is dirty (`DIRTY`, `DIRT_STRAY`; `TankModel.soil`).
- `src/monsters.js`: the other monsters' looks: 3D bunny, sheep, dinosaur and worm (`BunnyRig`, `SheepRig`, `DinoRig`, `WormRig`), the worms' `Trail`, the spider's canvas texture, the alien octopus (`AlienRig`: tentacle chains, a bead arm along a curve to the tank it grabs), the hermit (`HermitRig`, glowing eyes unbaked) and bad Santa (`SantaRig`, returns his hands), the spider's legs (`SpiderRig`: 3D bones, feet
  stepping onto the ground or a roof, `Coop.groundAt`) and the blood fountain (`Gore`: drops with height and gravity).
  `SuitRig`: the suit a bad Santa leaves.
- `src/taunts.js`: victory dances. A monster that destroyed a tank (`Game.killTank`'s `by`, so monsters pass themselves to
  `hitTank`) or got to Piran's square (`z.won`) does nothing else for `z.taunt` seconds (`Coop.celebrate`), drawn by
  `poseTaunt` after `drawPlain`, with a bubble (`z.bubble`); once the game is over all of them keep at it. A tank that got
  another one has `t.cheer` seconds of spinning its turret and hopping, drawn only (`cheerPose`); firing ends it.
- `src/remains.js`: how the big monsters die (`Remains`, `coop.remains`, shared with castle defence): `shatter` /
  `shatterRig` (a spider's or dinosaur's meshes fly apart and stay lying, as corpses, up to `MAX_CORPSES`), `vanish`
  (Santa: smoke, then his suit), `ascend` (hermit: a column of light). Cleared when a game restarts.
- `src/editor.js`: in-game editor (F2), shown only when `/api/ping` answers. Tool 4 edits race tracks (POST `/api/tracks`). Block/open areas and building
  heights go to `game.corrections` and are POSTed to `/api/corrections` -> `data/corrections.json`.
  Corrections apply on top of OSM at runtime (areas: tank field only; heights: by OSM id), never baked into
  `collision.png`, so refetching OSM keeps them.
- `tools/server.py`: the dev server `run.sh` starts (127.0.0.1 only): static files + `/api/ping` + `/api/corrections` + `/api/tracks` + `/api/bank`.
- `src/input.js`: `Pad` per device (kb1, kb2, gamepads in the W3C standard layout), as Tank Arena's `Pad`. Actions
  include `special` (X/LT, F, /), `cycle` (LB, R, right Shift) and `up/down/left/right` for menus. A controller without the standard
  layout (e.g. a Shanwan PS3 clone) gives its D-pad as a hat axis or the last two axes (`Pad.axisDpad`);
  `LAYOUTS` says which button is which on ones that number them differently (the user's Shanwan, USB 2563:0526).
- `src/settings.js`: the settings (`SettingsPanel`; ⚙ or O; sets `game.paused`), kept in localStorage: volumes, music, `breakMinutes`, and the keys, written
  into input.js's `KB_MAPS`; texts name them with `keyName`. A new key with a meaning for everybody goes in `SHARED`.
- `src/names.js`: the players (`PLAYER_COLORS`) and the names shown for them, typed in the settings: on screen use `p.shown`, everywhere else
  (bank, questions, avatars) `p.name`, which never changes.
- `src/pads.js`: which controller button does what (`buttons.map`, standard numbers, one for all controllers; `PAD_ACTIONS` has the defaults), read in
  `Pad.poll` after `LAYOUTS`. `src/keytext.js`: the buttons' and keys' present names for texts; help.js uses marks (`{fire}`, `{first:back}`, `{yes}`). Never write a button's name out.
- `src/touch.js`: touch controls (`touch`, the `Pad` of kind 'touch'; from Peter's branch `peter-v2`, as are the settings and music): two sticks and a bar of buttons, shown once a finger is used.
  Panels are tapped: `Quiz.tap` (`data-opt`, `data-pad`, `data-tile`), `Workshop.tap` (`data-g`), wired in main.js, where `Hud.touchPrompt` has the prompts.
- `src/music.js`: background music (`tunes/`: lobby, battle, race; or songs of one's own in `/tank-arena/music/` on the same server), chosen by `Hud.playMusic`.
- Players join (A), leave (B) and change names (X, F, / or R3, C, End: `special` and `rename` actions, in castle defence only `rename`: the user's wish; `Game.rename`: through all eight names, swapping with whoever has the next one) only in a lobby (`Game.inLobby`:
  race lobby/done, co-op and castle defence between games, battle until `startBattle`: `game.battle` 'lobby' or 'play', nobody fires or picks up
  boxes before; Start stops it again; demo bots start it at once; coming to it and starting it puts everyone at `MAP.spawn`, `Game.toCentre`). The user asked for joining before the start only. In a
  lobby LB/RB pick the track and `Weapons.control` does nothing.
- `src/rig.js`: 3D models made of simple parts (`Rig`): their own light from the map's sun (`SUN`), and `bake`, which
  merges parts that don't move into one mesh, shared per kind. `src/tankmodel.js`: the 3D tank (`TankModel`), also the
  wreck, squashed so tanks drive over it.
- `src/sprites.js`: a tank's flat shadow and ghost, the ghost's red outline, glow and scorch textures. `src/audio.js`: synthesised sounds, and an `Engine`
  voice per tank (rumble + tread rattle from its speed, panned by screen position; `Game.updateEngines`).
- `vendor/three.module.js`: Three.js r160, vendored so it works offline.
- `tools/fetch_map.py`: GURS WMS orthophoto tiles (stitched into `data/ortho.jpg`) and Overpass OSM data
  (cached in `data/osm_raw.json`, `--refresh` to redownload) -> `data/map.json`. Buildings carry `h` from OSM
  height/levels when known (~36%).
- `tools/roof_colors.py`: share of each roof in clay tiles on the orthophoto -> `rt` per building in `map.json`
  (run by `fetch_map.py`, or on its own).
- `tools/facades.py`: for adding real houses to a `facades.json` (README has the steps): `links` (views worth a screenshot), `outline` (houses' numbers
  drawn on one, from the camera in its address), `colour`, `set`, `check` (`wrong` lists the fields allowed: keep it in step with facades.js).
  The houses only the 3 km maps have are in `data/city/facades.json` and `data/zeliv/facades.json` (read by city.js; still empty).
- `tools/build_collision.py`: rasterises obstacles at 0.5 m and stores signed distance fields in `collision.png`
  (R tanks = buildings, G shells = buildings, B water; 128 + 10 * metres; row 0 north). Computing them in the
  browser took ~2 s per field. First widens narrow streets (passages near an OSM street that open into drivable
  space at both ends) by carving buildings back to `CLEAR`; only collision changes, not the 3D buildings.
  Piran's sea is flooded from OSM coastlines (`coast`), and with `street_clear` every OSM street, steps too, gets that much
  room either side of its centreline (never through the town walls).
- `tools/street_test.py`: checks that a tank fits through every street and gets there from the main square (`--map piran`; the
  browser test's `piran` section runs it). Run it after `build_collision.py`.
- `tools/build_tracks.py`: race loops along `data/streets.json` (OSM centrelines, written by `fetch_map.py`),
  kept where a bot lap simulated with the game's driving model takes `LAP_TIME`, scored mostly on corners per km.
  Loops may cross themselves (a junction passed twice, never a street twice) but not run alongside themselves
  (`SIDE_DIST`) for more than `SIDE_MAX`; the start goes on a straight. Rerun after changing
  `collision.png` or the tank speed/size (its constants mirror `game.js`).
- `tools/browser_test.py`: headless Chrome over the DevTools protocol, with a fake gamepad and real mouse input
  for the editor (saves to a temp file, never to `data/corrections.json`); also drives into the river and has a bot
  lap every track by calling `game.update(1/60)` in a loop (bot laps must be 30-60 s, Piran 22-60); it shoots a house down and checks it comes back;
  it answers a math break (right, wrong, digit wheels), buys in the shop, and fires every special weapon; in co-op it
  checks the camera, zombies spawning off screen, shells and bites, crushing, game over and restart; in castle defence
  a full circle of the walls both ways with overtaking, the elevator, waves, falling walls, every boss, each trap and a player's own questions.
  `tracks`: checkpoint gates light up and flash, and the track editor drags, adds and removes points, hides and resets, a jump is placed, flown and judged
  (saving to a temp file, never to `data/custom_tracks.json`).
  `piran` (streets, jumps, loot, facades, bot laps) and `townwall` (Piran's defence: a breach, every kind of monster running through it, lives).
  `snow`: what gets covered, tracks, blasts, picking up, filling in, melting.
  `mechanic`: into the church and out, buying, a preview, saving; nobody hurt inside. The bank goes to a temp file there too.
  `armoury`: the weapon shop, and (as `mechanic`) every panel in its place on three screen sizes (`seats`). `fallen`: the airstrike and the bus.
  `air`: the plane and the teleporter: winning them, flying, bombs, guns, where one can land.
  `eight`: eight players: where they start, their colours and questions, nothing over anything else on the screen.
  `beasts`: the monsters of beasts.js in co-op and at the castle, and the vehicles.
  `achievements`: what is counted and won, every won gun's shells, the list, stickers, keeping it all.
  `city`: the 3 km map against the small one, photos, snow, a ruin, every mode, a bot lap of its ten tracks.
  `zeliv`: it loads by itself, a ruin, the monastery's defence, a bot lap of its ten tracks.
  `controls`: the settings, other keys, music, and touch in every mode, the shop and the mechanic.
  `facades`: every house in `facades.json` is drawn in its colour and with its storeys.
  `taunts`: the red outline, a tank's cheer and every kind of monster's taunt.
  `--gpu` draws on the real graphics card: much faster where the software renderer crawls.
  `--only SECTION` runs one part. Two parts at once are fine, three or more overload the machine: pages then time out loading.

## Conventions
- World units are metres, x east, y north, (0, 0) the map's SW corner. Pads report y down; the game flips it.
- Perspective camera looking straight down (`FOV`); height set so the shorter screen side shows `cam.view` metres
  of ground. Everything is depth-tested so buildings hide what's behind them; flat layers sit at `Z` heights and
  are ordered by `renderOrder` (`L`). A tank under a building shows as a `GreaterDepth` ghost with a red outline.
- Water is not a wall: a tank whose centre goes 0.2 m over it sinks (`SINK_TIME`) and respawns at `t.safe`, the
  last spot it was more than `TANK_R + 0.6` from the water, facing away from it (in a race on the track).
- A tank lost in a race comes back on the track (`Race.respawnSpot`): beside where it was lost, or just behind the last
  of the others further on, with the checkpoints up to there counted. A tank that drives on past its next gate without going through
  it (`Race.pastGate`) is warned at `MISS_WARN` metres and blown up at `MISS_LIMIT`, so it comes back before that gate.
- Building heights: LiDAR `hl` (planned: nDMP sheets from clss.si, D96/TM km sheets E461-462 x N100-101),
  else OSM `h`, else a 12-14 m guess.
- Destruction is never saved: it doesn't touch `corrections.json` or `collision.png`. `Game.refreshArea` applies
  correction areas first, then rubble areas (`destruction.areas()`), to the tank field; the shell field gets rubble only.
  `setBuildingHeight` uploads only that building's vertices (`addUpdateRange`).
- On-screen text is Slovenian; code, comments and docs English.
- Players are fixed people (`PLAYER_COLORS` in `names.js`: Klara pink, Žiga red, Tilen green, Eva purple, Filip
  blue, Fando orange, Boss yellow, Biba turquoise); coins and items belong to the name. The user asked for these names and colours.
- The browser test drives timing-sensitive steps (keys, the quiz) with `game.update(1/60)` from `page.eval`: on a
  busy machine the headless renderer can drop to a frame every few seconds.
- Must work in Safari on iPad: no APIs newer than Safari 16, controllers via `navigator.getGamepads()` only.
- Run `python3 tools/browser_test.py` after changes; it must print OK. It runs on a software renderer
  (~20 FPS), so it waits on `game.time` rather than wall-clock time.
