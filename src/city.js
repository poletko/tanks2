// The 3 km maps (maps.js, those with `city`): Želiv, data/zeliv/, and Ljubljana (`ljubljana3`), data/city/, the latter round the same middle and in the same coordinates as the 1 km one, so it runs
// from -1024 to 2048 and the castle, the workshop, corrections and tracks stay where they are. Data from Peter's branch:
// walls and water in squares of 256 m, the houses the small map doesn't have, and a drawn plan. Walls and houses are all
// loaded at the start, as on the other maps. The aerial photos (tools/fetch_photos.py) are photos.js's: where there is
// none the plan shows.
import { fetchRetry, loadImage } from './load.js';
import { Field, GRID_RES } from './map.js';
import { Photos } from './photos.js';

const SQ = 256, FIRST = -4, SIDE = 12;   // metres, a square; the first one's number (it begins at SQ * FIRST); squares along the map
const CELLS = SQ / GRID_RES;
const nameOf = (i, j) => `${i - 2}_${j - 2}`;   // files are counted from the middle of the map

// as map.js loadMap; small: what that gives for the 1 km map in the middle, where there is one (else just its credits)
// photo: the aerial photos' folder and squares (maps.js)
export async function loadCity(base, small, photo) {
  const n = SIDE * CELLS, origin = FIRST * SQ;
  const walls = new Int8Array(n * n), water = new Int8Array(n * n), reach = new Uint8Array(n * n);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = CELLS;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const todo = Array.from({ length: SIDE * SIDE }, (_, k) => [k % SIDE, Math.floor(k / SIDE)]);
  const line = async () => {
    for (let sq = todo.pop(); sq; sq = todo.pop()) {
      const [c0, r0] = sq, img = await loadImage(`${base}field/${nameOf(c0 + FIRST, r0 + FIRST)}.png`);
      ctx.drawImage(img, 0, 0);
      const px = ctx.getImageData(0, 0, CELLS, CELLS).data;
      for (let r = 0; r < CELLS; r++) {   // the picture's row 0 is north
        let s = (CELLS - 1 - r) * CELLS * 4;
        for (let d = (r0 * CELLS + r) * n + c0 * CELLS, e = d + CELLS; d < e; d++, s += 4) {
          walls[d] = px[s] - 128;
          reach[d] = px[s + 1] ? 1 : 0;
          water[d] = px[s + 2] - 128;
        }
      }
    }
  };
  const [plan, more, real] = await Promise.all([loadImage(base + 'plan.png'), fetchRetry(base + 'houses.json').then(r => r.json()),
    fetchRetry(base + 'facades.json').then(r => (r.ok ? r.json() : {}), () => ({})), ...Array.from({ length: 6 }, line)]);
  for (const b of more) if (real.houses?.[b.id]) b.real = real.houses[b.id];   // how a house really looks, as in map.js
  const field = (data, base = null) => Object.assign(new Field(data, n, origin, 10), { base });   // base: map.js applyAreas
  return {
    ...small,
    x0: origin, y0: origin, size: SIDE * SQ,
    buildings: [...(small.buildings || []), ...more],   // the small map's keep their numbers, and with them their looks
    tank: field(walls.slice(), walls), shot: field(walls.slice(), walls), water: field(water), reach,
    photos: new Photos(photo, plan, origin, SIDE * SQ),
  };
}
