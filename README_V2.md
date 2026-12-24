# Tromostovje V2

Poletko's Tromostovje (branch `main`, commit 083724f) with the changes the user made to Tank Arena:
- auto-aim at the nearest enemy that can be hit (`turnTurret`, `pickTarget` in `src/game.js`), can be switched off
- touch controls (`src/touch.js`, `Pad` of kind `touch` in `src/input.js`); questions and shops can be tapped or clicked (`Quiz.tap`)
- settings (`src/settings.js`; button or N): volumes, music, auto-aim, minutes between breaks (3-15), subject, own keys for both keyboard players
- music (`src/music.js`): the songs in `/tank-arena/music/`, else `tunes/`
- 12 shells instead of 5
- `?info=1`: build, frame rate, music. Raise `BUILD` in `src/main.js` with every release.

Coins and bought items are shared with the original (same browser storage). Tests: `tools/browser_test.py` (his, adapted) and `tools/v2_test.py`.
It is served as `/tromostovje/v2/`, next to `original`, which must never be changed.
