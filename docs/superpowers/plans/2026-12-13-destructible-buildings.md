# Destructible Buildings (option A) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** In battle mode, shells wear buildings down until a whole building collapses into drivable, shootable rubble; everything comes back for races, in the editor, and after a while.

**Architecture:** A new `src/destruction.js` owns building hit points, the collapse animation, rubble meshes and the list of rubble "open" areas. Collision reuses `applyAreas` from `src/map.js` (as the editor does): a destroyed footprint becomes an open area for both the tank field and the shell field. Visuals reuse the per-building vertex ranges in `src/world.js` (`setBuildingHeight`) plus a new per-vertex damage value the wall shader darkens and cracks.

**Tech Stack:** Three.js r160 (vendored), plain ES modules, no build step; Python 3 headless-Chrome test (`tools/browser_test.py`).

**Spec:** Option A as agreed in conversation (2026-12-13), restated here:
- whole buildings only, no partial holes; hit points from size; visible damage while hit; collapse with dust, rumble and a camera shake; rubble left on the ground (the orthophoto still shows the roof there, so rubble must cover it);
- battle mode only; races never see damage (all buildings restored when switching to race);
- not permanent: restored on entering the editor, on switching mode, and each ruin `REBUILD_TIME` after collapse once no tank is on it;
- Ljubljana Castle (`b.k === 'castle'`) cannot be destroyed.

## Global Constraints

- On-screen text Slovenian; code, comments and docs English (CLAUDE.md).
- No APIs newer than Safari 16; no npm, no build step (CLAUDE.md).
- Destruction never writes `data/corrections.json` and never changes `collision.png`.
- Correction areas apply before rubble areas: tank field areas = `[...game.corrections.areas, ...destruction.areas()]`.
- Shell field (`map.shot`) gets only rubble areas (corrections are tank-only, CLAUDE.md).
- `python3 tools/browser_test.py` must print `OK` at the end of every task.
- Not a git repository: there are no commit steps.

Constants (in `src/destruction.js`):

| Name | Value | Meaning |
|---|---|---|
| `HP_PER` | 600 | m³ of building per hit point: `hp = clamp(ceil(area * height / HP_PER), 2, 30)` |
| `COLLAPSE_TIME` | 1.2 | seconds a building takes to sink to the ground |
| `GROW` | 0.35 | metres a footprint is grown when opened, so no 0.5 m raster sliver of wall remains |
| `REBUILD_TIME` | 120 | seconds after collapse before a ruin rises again |
| `HIT_MARGIN` | 1.0 | metres outside a footprint a shell impact still counts for that building |
| `SHAKE` | 1.5 | metres of camera shake at the start of a collapse, fading over 0.6 s |

## Review Focus

1. A shell hitting the shared wall of two terraced houses: exactly one building (the one whose footprint is nearest the impact) takes the hit, never both.
2. A building restored while a tank stands on its rubble would trap the tank: rebuild must wait until no live tank centre is within the grown footprint plus `TANK_R`.
3. Entering the editor with ruins present: the editor must see the intact city (heights, picking, fields), and its height edits must keep working afterwards.
4. Switching to race mid-collapse: the collapsing building must come back whole, its rubble mesh and rubble area removed.
5. Collapse of a large building on iPad: the per-frame geometry upload must be limited to that building's vertex range (no whole-buffer upload each frame).

---

### Task 1: Building lookup, hit points and the `--only` test switch

**Files:**
- Create: `src/destruction.js`
- Modify: `src/game.js` (construct `this.destruction` in `start()` after `buildWorld`)
- Modify: `tools/browser_test.py` (`--only NAME` runs one numbered section; new section `8. destruction`)

**Interfaces:**
- Produces:
  - `export class Destruction` with `constructor(game)`.
  - `buildingAt(x: number, y: number, margin = HIT_MARGIN): number` — index into `game.map.buildings`, or -1. Uses a bucket grid of building bounds (32 m cells, built in the constructor) and the smallest distance from the point to each candidate's outer rings (0 when inside); among buildings within `margin`, the nearest wins, ties to the lower index, so a shared wall belongs to exactly one building.
  - `state: Array<{ hp: number, max: number, phase: 'standing' | 'collapsing' | 'ruin', t: number }>`, one entry per building, `max` from `HP_PER` using `buildingHeight(b, i, game.corrections.heights)` and the outer ring area; castle buildings get `max = Infinity`.
- Consumes: `buildingHeight` (`src/world.js`), `pointInPolygon` (`src/map.js`).

- [ ] **Step 1: Add `--only` to `browser_test.py`:** `ap.add_argument('--only', help='run one section: demo, keyboard, controller, editor, river, races, ammo, destruction')`; each section in `run()` is skipped unless `args.only` is unset or equals its name.
- [ ] **Step 2: Write the failing test (section `destruction`, page `?demo=0`):**

```python
# a free-standing house near Tromostovje: 80-400 m2, its centroid inside its own outer ring
# (window.__house is reused by the later steps of this section)
r = await page.eval("""(() => { const g = window.game, d = g.destruction, B = g.map.buildings;
  const area = r => Math.abs(r.reduce((s, p, k) => k ? s + r[k - 1][0] * p[1] - p[0] * r[k - 1][1] : s, 0) / 2);
  const cen = r => [r.reduce((s, p) => s + p[0], 0) / r.length, r.reduce((s, p) => s + p[1], 0) / r.length];
  const i = B.findIndex(b => !b.k && area(b.o[0]) > 80 && area(b.o[0]) < 400 &&
                             Math.hypot(cen(b.o[0])[0] - 490, cen(b.o[0])[1] - 555) < 200 &&
                             g.map.tank.at(...cen(b.o[0])) < -1);
  const [cx, cy] = cen(B[i].o[0]);
  window.__house = { i, cx, cy };
  const castle = B.findIndex(b => b.k === 'castle');
  return { i, found: d.buildingAt(cx, cy, 0), none: d.buildingAt(10, 10, 0),
           hp: d.state[i].hp, max: d.state[i].max, castleSafe: d.state[castle].max === Infinity }; })()""")
assert r['i'] >= 0 and r['found'] == r['i'] and r['none'] == -1, r
assert 2 <= r['max'] <= 30 and r['hp'] == r['max'] and r['castleSafe'], r
```

- [ ] **Step 3: Run:** `python3 tools/browser_test.py --only destruction` — expected FAIL (`g.destruction` undefined).
- [ ] **Step 4: Implement** the `Destruction` constructor, bucket grid, `buildingAt` and `state` as in Interfaces.
- [ ] **Step 5: Run** `python3 tools/browser_test.py --only destruction` — PASS; then the full test — `OK`.

### Task 2: Damage from shells and visible wear

**Files:**
- Modify: `src/destruction.js`
- Modify: `src/world.js` (wall attribute `damage`, roof vertex colours, `setBuildingDamage`)
- Modify: `src/facades.js` (shader reads `damage`)
- Modify: `src/game.js` (`updateBullets`: report wall impacts)
- Test: `tools/browser_test.py` section `destruction`

**Interfaces:**
- Produces:
  - `Destruction.hit(x: number, y: number): void` — battle mode only (`game.mode === 'battle'`), else no-op; finds `buildingAt(x, y)`, ignores castle and non-`standing`, `hp -= 1`, calls `setBuildingDamage`, sprays grey debris with `game.burst(x, y, 10, [170, 160, 145], 8, 0.5, 1.4)`; calls `collapse(i)` (Task 3) when `hp <= 0`.
  - `export function setBuildingDamage(city, i: number, k: number): void` in `src/world.js`, `k` in 0..1 (`1 - hp / max`); writes the wall `damage` attribute and roof colour (`1 - 0.45 k` grey) for building `i`'s vertex ranges only, using `attribute.addUpdateRange(start * itemSize, count * itemSize)`.
- Consumes: Task 1 `buildingAt`, `state`.

- [ ] **Step 1: Write the failing tests:** (a) in battle mode, put a demo tank on open ground 8 m from `window.__house` facing its centroid (`t.x, t.y, t.turret`), call `g.fire(t)` and step `g.update(1/60)` for 1 s; assert `d.state[i].hp == d.state[i].max - 1`. Then `g.setMode('race')`, fire again, step 1 s; assert hp unchanged; `g.setMode('battle')`. (b) Shared wall: find two buildings whose outer rings share a vertex; call `d.hit(x, y)` at that vertex; assert exactly one of the two lost 1 hp and the other is untouched.
- [ ] **Step 2: Run** `--only destruction` — FAIL (hp unchanged).
- [ ] **Step 3: Implement** `hit`; in `updateBullets` call `this.destruction.hit(b.x, b.y)` at both places a shell meets `map.shot` (bounce and death).
- [ ] **Step 4: Implement** the `damage` float attribute (0 at build) on walls and a `color` attribute on roofs (white; roof material gets `vertexColors: true`); `setBuildingDamage` as in Interfaces.
- [ ] **Step 5: Shader:** in the facade fragment shader, `col *= 1.0 - 0.35 * vDamage`, and darken cracks where `fract(sin(dot(floor(vec2(vUv.x * 6.0, z * 2.0)), vec2(12.9898, 78.233))) * 43758.5453) < vDamage * 0.5` by a further 0.5.
- [ ] **Step 6: Run** `--only destruction` — PASS; full test — `OK`. Take a screenshot of a damaged building with the facade-shot approach (camera fixed near it) and check cracks are visible but not noisy.

### Task 3: Collapse, rubble and opened fields

**Files:**
- Modify: `src/destruction.js`
- Modify: `src/game.js` (`refreshArea` signature, `update` calls `destruction.update(dt)`, camera shake in `applyCamera`)
- Modify: `src/audio.js` (`sound.collapse()`)
- Test: `tools/browser_test.py` section `destruction`

**Interfaces:**
- Produces:
  - `Destruction.collapse(i: number): void` — `phase = 'collapsing'`, `t = 0`, `sound.collapse()`, `game.cam.shake = SHAKE`.
  - `Destruction.update(dt: number): void` — advances collapsing buildings: height `h0 * (1 - t / COLLAPSE_TIME)²` via `setBuildingHeight`, dust bursts along the footprint; at the end `phase = 'ruin'`, rubble mesh added, rubble area added, `game.refreshArea(bounds, { reach: false })`.
  - `Destruction.areas(): Array<{ kind: 'open', pts: number[][] }>` — one per outer ring of every ruin, ring grown by `GROW` (miter offset outward along the ring's signed-area orientation, miter length capped at `2 * GROW`).
  - `Game.refreshArea(bounds, { reach = true } = {})` — tank field from `[...corrections.areas, ...destruction.areas()]`, then `applyAreas(this.map.shot, this.destruction.areas(), bounds)`, field texture as now, `updateReach()` only when `reach` (opening space never makes a spawn spot invalid, and the full-map flood fill would stall a frame).
  - `sound.collapse()` — `burst(1.6, 500, 0.7, 0.6); thump(1.2, 70, 0.7)`.
  - Rubble mesh: footprint `ShapeGeometry` at `Z.overlay - 0.01`, `renderOrder` 0.5, a canvas rubble texture (broken grey-brown blocks, 256 px) repeating every 6 m in world UVs.
  - `game.cam.shake`: seconds left; `applyCamera` adds a random offset of `shake / 0.6 * SHAKE` metres while it decays to 0.
- Consumes: Task 2 `hit`, `setBuildingDamage`; `setBuildingHeight` (`src/world.js`), `applyAreas` (`src/map.js`).

- [ ] **Step 1: Write the failing test:** call `d.hit(px, py)` `max` times at the house's wall (`px, py`: the midpoint of its first edge moved 0.3 m outward), step one frame and assert `city.walls.geometry.attributes.position.updateRanges.length > 0` and every range lies inside `city.ranges[i].wallStart*3 .. wallEnd*3` (only this building is uploaded); step 2 s, then assert `d.state[i].phase == 'ruin'`, `g.map.tank.at(cx, cy) > 0`, `g.map.shot.at(cx, cy) > 0`, and the building's top wall vertex z is 0.
- [ ] **Step 2: Run** `--only destruction` — FAIL.
- [ ] **Step 3: Implement** `collapse`, `update`, `areas`, the rubble mesh, `sound.collapse`, `refreshArea` options and camera shake as in Interfaces. Pass `{ reach: false }` from destruction; the editor keeps the default.
- [ ] **Step 4: Make `setBuildingHeight` upload only building `i`'s ranges** (`addUpdateRange`) instead of whole buffers, and skip `computeBoundingSphere` while collapsing (bounds only shrink).
- [ ] **Step 5: Run** `--only destruction` — PASS; full test — `OK`. Screenshot a collapse mid-way and the rubble afterwards.

### Task 4: Restoring buildings

**Files:**
- Modify: `src/destruction.js`
- Modify: `src/game.js` (`setMode` restores all), `src/editor.js` (`toggle` on opening restores all)
- Test: `tools/browser_test.py` section `destruction`

**Interfaces:**
- Produces:
  - `Destruction.restore(i: number): void` — height back to `buildingHeight(b, i, game.corrections.heights)`, damage 0, rubble mesh removed, area removed, `game.refreshArea(bounds, { reach: false })`, `hp = max`, `phase = 'standing'`.
  - `Destruction.restoreAll(): void` — `restore` every non-standing or damaged building, then a single `refreshArea` over their combined bounds.
  - In `update`: a ruin with `t >= REBUILD_TIME` restores itself when no live tank centre lies within `GROW + TANK_R` of its footprint (`buildingAt(t.x, t.y, GROW + TANK_R) !== i` for every tank).
- Consumes: Task 3 `areas`, rubble mesh, `refreshArea`.

- [ ] **Step 1: Write the failing tests:** (a) after a collapse from Task 3's test, `g.setMode('race')` → `phase == 'standing'`, `hp == max`, `g.map.tank.at(cx, cy) < 0`, `g.map.shot.at(cx, cy) < 0`; (b) collapse again in battle, park a tank on the rubble at `(cx, cy)`, step `REBUILD_TIME + 1` s with `g.update(1/60)` in a loop → still `'ruin'`; move the tank 30 m away, step 1 s → `'standing'`; (c) collapse, then `g.editor.toggle()` → `'standing'`; `g.editor.toggle()` back; (d) start a collapse, step 0.5 s (mid-fall), `g.setMode('race')` → `'standing'`, top wall z equals `buildingHeight`, `d.areas().length == 0`, no rubble mesh left in `g.scene`.
- [ ] **Step 2: Run** `--only destruction` — FAIL.
- [ ] **Step 3: Implement** `restore`, `restoreAll`, the rebuild timer, and the calls from `setMode` and `Editor.toggle` (when becoming active).
- [ ] **Step 4: Run** `--only destruction` — PASS; full test — `OK` (the editor section must still pass: it edits heights after a possible `restoreAll`).

### Task 5: Docs

**Files:**
- Modify: `CLAUDE.md` (Files: `src/destruction.js`; Conventions: destruction battle-only, rubble areas after correction areas, never saved), `README.md` (battle paragraph: buildings can be shot down, come back after 2 minutes, never in races).

- [ ] **Step 1: Update both files** with the lines above, in the existing style.
- [ ] **Step 2: Run** the full `python3 tools/browser_test.py` — `OK`.
