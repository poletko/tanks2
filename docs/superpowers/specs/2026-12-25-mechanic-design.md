# The mechanic in the Franciscan church: lasting tank upgrades

**Why:** coins should buy something that stays. Players (children and a parent on one screen) each build up a tank of
their own that drives, shoots and looks different.

## Decided with the user
- The workshop is inside the Franciscan church by Tromostovje. The player drives in, and there upgrades the tank for coins.
- Upgrades change driving and other properties, and the looks (new 3D parts). They last between visits.
- Upgrades asked for: wheels instead of tracks, wider tracks, a stronger engine, an aerial with the player's avatar
  floating over the tank (easier to find), another colour, a faster-firing gun, a gearbox for a higher top speed.
- They work in every mode, races included, and **each has a drawback**, so tanks differ and nobody is simply better.
- What is bought stays bought; fitted parts are swapped at the mechanic for free, back to the standard ones too.
- A real room in the church: in through the door, the roof over it disappears, a menu at the player's edge of the screen
  like the shop's, with an enlarged picture of the tank. Others play on; nobody can be hit in the church.
- Open only during a battle in Ljubljana. The upgrades count in Piran and in all modes.

## Not doing
Upgrades of upgrades (levels), selling parts, a mechanic in Piran or in other modes, stopping the game for anyone.
It would be a failure if a child without coins had no chance, or if the standard tank came to feel sluggish.

## Approaches
- **A room in the church (picked):** closest to the wish, most work.
- A marked spot outside the door: less work, but nobody drives into the church.
- A full-screen garage: nicest view of the tank, but on a shared screen it stops everyone.

## Parts
Numbers are starting values, to be tuned in a simulation. Factors multiply when parts are combined.

| Slot | Part | Price | Better | Worse |
|---|---|---|---|---|
| Undercarriage | standard tracks | - | | |
| | wheels | 20 | top speed x1.06 | turning x0.75, slides a little in corners |
| | wide tracks | 20 | turning x1.35, no slide | top speed x0.95 |
| Engine | standard | - | | |
| | strong | 25 | acceleration x2.2 | turning x0.88 |
| Gearbox | standard | - | | |
| | long gears | 25 | top speed x1.06 | acceleration x0.45 |
| Gun | standard | - | | |
| | quick-firing | 30 | time between shots x0.6, a shell back every 1.1 s, not 1.5 | shell speed x0.8, range x0.7 |
| On the turret | nothing | - | | |
| | automatic aim | 35 | turret follows the nearest enemy in sight within 45 m, in a 45° cone where it points | time between shots x1.4 |
| | tesla tower | 35 | 1 damage to the nearest within 16 m every 4 s | top speed x0.94, acceleration x0.7 |
| Repair | none | - | | |
| | automatic | 30 | 1 point back after 10 s unhurt | shells come back x1.4 slower |
| Aerial | none | - | | |
| | aerial | 10 | avatar floats over the tank | the others find you more easily too (hardly a drawback, so it is cheap) |
| Paint | own colour | - | | |
| | 10 more colours | 5 each | looks only | |

A right answer earns 3 coins, so a part is about 4 to 10 answers. A part must be felt: if it isn't in play, its numbers go up, drawback too.

## Behaviour
- **Acceleration is new.** Today a tank is at full speed at once. The standard tank will take about 0.3 s to full speed
  and stop faster than that, so it still feels direct. `build_tracks.py` need not be rerun; bot laps stay within the
  browser test's limits. Total top speed from parts is never over x1.13 (wheels and long gears).
- **Turbo** (pads, chains up to 5x, boxes) and catch-up multiply the upgraded speed, but the 5x chain keeps its present
  ceiling in m/s. Turbo raises speed at once, not through acceleration.
- **Jumps:** with turbo every tank flies the same arc, whatever its parts, so rings stay fair. Every tank with a run-up
  must still clear Piran's harbour.
- **Special weapons** and tank health are untouched by parts. The magazine stays at 10 shells.
- **Colour** replaces the player's everywhere: tank, chip, gates, minimap marks, panels. The five people's own
  colours stay theirs alone and aren't sold; the 10 for sale are clearly different from them. Two players in the game can't have the
  same: one in use shows as taken. Whoever joins while their bought colour is in use plays in their own one, and keeps what they bought.
- **Avatar:** five drawn cartoon animals, one per person (Klara fox, Žiga bear, Tilen frog, Eva owl, Filip wolf), ringed in the player's colour, upright on the screen.

- **Size:** all tanks are drawn slightly larger (about 12 %); what bumps into walls and what counts as a hit stay as they are (user's wish).

## The church
- Building `w176487479` (nave about 23 x 30 m). The door is in the middle of the south front (x about 479, y 597),
  facing Prešernov trg, about 5 m wide, marked on the ground and with a sign.
- Inside: floor, five work bays, one for each possible player, the mechanic, tools. No altar or other church
  furniture, so nothing religious is made fun of.
- While a tank is inside, its roof is gone and the walls are cut low; otherwise it looks as now, but for the door.
- It can't be shot down in any mode. The door is open to tanks in a Ljubljana battle only (in its lobby and the other modes shut);
  a tank still inside when the battle ends is put outside the door.
- Inside, a tank can't fire, use items or be hurt, and shells don't fly in. Shield, turbo and reload run on. Driving out gives 2 s of protection,
  so nobody can lie in wait at the door. There is no time limit; the shared camera counts a tank inside like any other.
- No loot boxes in it, and no tank comes back to life in it.

## The menu
- Opens by itself when a tank stops in a bay, and closes when it drives out of it. The bought shop (Back, M, L) can't be open at the
  same time.
- Uses the shop's controls: D-pad and A, or digits and Enter; B, Backspace or Esc goes back a level or closes it. Closed by hand,
  it opens again after leaving the bay and coming back.
- Shows coins, the tank enlarged and turning slowly with the chosen part on it before it is bought, the slots, each part's price
  with its good and bad side in words, and bars for speed, acceleration, turning and firing.
- The last entry is a question for +3 coins, as in the shop, so nobody has to drive out to earn what is missing.
- A on a part: buys and fits it, or fits it if owned. Too few coins: says how many are missing.

```
MEHANIK · Klara · 34 cekinov
      [ turning tank ]        hitrost     ######..
                              pospešek    ####....
 1 Podvozje   KOLESA          obračanje   ###.....
 2 Motor      navaden         streljanje  ####....
 3 Menjalnik  navaden
 4 Top        navaden         ŠIROKE GOSENICE  20
 5 Antena     brez            + ostro zavijanje
 6 Barva      roza            - nižja hitrost
```

## Saving
- Per player name in the bank (`tromostovje.bank`), beside coins and items; old saves keep working.
- Started with `run.sh`, the bank is also written to `data/bank.json` (not in git), so every browser on that computer
  has the same. Joined per player, never overwritten as a whole:
  parts from both, coins and items from the one saved later (saves from before this carry no time: the higher number). Without the server (GitHub Pages, iPad) only the browser keeps it.
- Demo bots always drive the standard tank.

## Checks
- Simulation: each part does what the table says; a lap of all 16 tracks with the standard tank and with the extreme
  combinations, no falls or missed gates; rings and Piran's harbour cleared with all; standard laps within 5 % of today's;
  no combination over 10 % faster per lap than the standard tank on average.
- Browser tests: driving in and out, buying, swapping, colour in use, saved after a reload, no damage inside, the church
  can't fall, door shut in other modes. Run only when the user allows it.
- Screenshots of every part and of the room, looked at.

## Left to the builder
File layout, how roof and walls are hidden, the models' shapes, the palette, exact numbers within the checks above.
On-screen text Slovenian; help, README and CLAUDE.md updated.
