# Plane and teleporter: design

Status: approved 2026-12-30, with the camera staying with the tanks.

## What and why
Two new prizes that change how the game is played, for two hard achievements that give only coins now: a propeller plane the player
calls in and flies, and a teleporter for the turret. The achievements stay exactly 100.

## Decided by the user
- The plane: propellers, flown by the player over the map for at most 15 s, 3 bombs with X, machine guns at enemies.
- The teleporter: an addition to the turret that takes the tank to a chosen place.
- Both are prizes for achievements that exist already.

## Proposed (the builder's calls, to be corrected)
**Prizes**
- "Mesto v prahu" (200 buildings) gives the plane, "Dolga pot" (1000 m in one co-op game) the teleporter, instead of 10 coins.
- Whoever has already won one of them gets the prize too, and keeps the coins.

**Plane**
- Yours for good once won, but it has to be fitted on the turret (the user's change after the first version): the "Na kupoli" slot, so it is the
  plane, the teleporter, automatic aim or the tesla tower. Its drawback: a heavier, slower tank. Both prizes can be fitted in the 🏆 list too. One flight per battle or co-op game, one per wave in castle defence. Not in races.
- Picked with LB like the special weapons, called with X. It comes in from the edge of the screen nearest the tank.
- Always flies forward; the left stick turns it. Fire: machine guns straight ahead, no ammunition to count. X: a bomb straight down,
  a mortar-sized blast (hurts enemies and houses). The guns don't hurt houses.
- It stays inside what the camera shows and turns back at the edge. The camera follows the tanks as now.
- The flight ends after 15 s, or when the player's tank is destroyed. A bar over the plane shows the time and the bombs left.
- Meanwhile the player's tank stands where it is and can be hit. The plane itself can't be shot down.
- Can't be called from the church, in the water, in the air or while carried.

**Teleporter**
- In the mechanic's "Na kupoli" slot, so it is that or automatic aim or the tesla tower. Its drawback: the gun reloads 1.2 times slower.
- Picked with LB, then hold X: a ring moves out where the turret points, up to 60 m; let go to jump. Red ring: no room there, no jump.
- Only onto ground the tank could drive to (`reachable`): not into water, houses, the church or a closed yard. In co-op only on screen;
  in castle defence only between places on the ground, not onto or off the walls. Not in races.
- 20 s to recharge, shown on the player's chip. A flash and a sound at both ends.

## Approaches
1. **The shared camera stays with the tanks and the plane flies within its view (picked by the user).** Fair to the others and works alike in every mode;
   the plane can't go to the far side of the map by itself.
2. The camera also follows the plane. More of the map to fly over, but the view zooms out for everybody and tanks get tiny; in co-op the
   screen's edge is a wall for the tanks, so it can't be done there.
3. A separate window for the pilot. Free flight, but a second drawing of the whole scene (slow on an iPad) and one more thing on a full screen.

## How it fits the code
- `src/plane.js` (new): flight, guns, bombs, its 3D model on `Rig`. Damage goes through `game.foe` / `game.damage`, bombs through `Weapons.blast`.
- `src/weapons.js`: both show up in `cycle` / `selected` for whoever has them; the teleporter's ring works as the mortar's.
- `src/parts.js`, `src/tankmodel.js`: the teleporter as an `award` part with its look. `src/achievements.js`: the two prizes, the plane as a new kind.
- `src/trophies.js`, `src/help.js` (Slovenian and English), `CLAUDE.md`, `README.md`: texts.
- Touch: the existing sticks and special button do both.

## Tests (tools/browser_test.py)
Each prize is given, also to somebody who won it earlier; a flight lasts at most 15 s and has 3 bombs, hurts foes only, ends with the tank; once per
battle; jumps land only on reachable ground; recharging; neither works in a race.

## Not doing
Shooting planes down, bots flying, buying either for coins, new achievements.
