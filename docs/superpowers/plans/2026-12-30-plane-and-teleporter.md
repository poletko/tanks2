# Plane and teleporter: plan

Spec: `../specs/2026-12-30-plane-and-teleporter-design.md`. Built in one session, checked with `tools/browser_test.py --only air`.

1. **Prizes.** `ITEMS` get `letalo` and `teleport` with `won: true` (never in a shop). `house200` gives `{slot: 'air', id: 'letalo'}`,
   `route1000` `{slot: 'extra', id: 'teleport'}`. `Deeds.settle()` hands them to whoever won those before.
2. **Teleporter.** `parts.js` part (`extra`, `cool: 1.2`), `Weapons.control` shares the mortar's hold to aim (`t.aimFor`),
   `landing(t)` -> `[x, y, ok]`, `p.hopAt` the time it is charged again.
3. **Plane.** `src/plane.js`, `Planes` (`weapons.planes`): `call(t)`, `update(dt)`, `sync()`, `clear()`; `t.flight` holds the tank still.
   `p.flown` is reset by `Weapons.clear()` and before each wave.
4. **Texts**: help in both languages, README, CLAUDE.md. **Test**: section `air`.

Easily missed: the call's own button press must not drop a bomb; a dead tank's bombs still fall; a ring over a house, the water, the church
or off the co-op screen; walls in castle defence; a prize won before this existed; stopping the game in mid flight.
