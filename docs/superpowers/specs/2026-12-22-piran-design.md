# Piran: a second map, jumps, loot boxes and the defence of the town walls

**Why:** a second real town to play in, built like the Ljubljana one.

**Agreed with the user**
- Piran from the same sources as Ljubljana (GURS orthophoto, OpenStreetMap), chosen in the game.
- One or two jumps over the mandrač (inner harbour); too slow and the tank falls in the water.
- Random loot boxes strewn around town in battle; a taken one comes back somewhere else.
- Defence of the town walls (OSM "Mestno obzidje", two pieces). When a stretch falls, monsters pour through it
  towards Tartinijev trg, and each one that gets there costs the town a life. No lives left: game over.
- Ljubljana stays as it is.

**Approaches**
- Map: own data folder + switch (picked), one big map (the towns are too far apart), drawn by hand (not real).
- Fallen wall: the castle's rules (rest of the wall attacked next) or a breach into the town (picked by the user).

**Builder's calls**
- `data/piran/`, `src/maps.js` holds what differs per map; switching reloads the page (`?map=piran`).
- The sea comes from OSM coastlines, flooded on the collision raster.
- Terrain is flat; the wall is a raised walk as on the castle, joined over the gate between the two pieces.
- Monsters come only from the outer side. Race tracks come from `build_tracks.py`.
- Loot: the race power-ups, now and then coins or a rocket / mine.
