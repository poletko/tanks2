// The players and what they are called. Each is known everywhere (coins, parts, questions, avatar) by the name here, which
// never changes; a name typed in the settings is only shown in its place (`shownName`, `Player.shown`). From Peter's branch.

export const PLAYER_COLORS = [
  [[255, 125, 195], 'Klara'],   // pink
  [[225, 50, 45], 'Žiga'],      // red
  [[80, 200, 80], 'Tilen'],     // green
  [[145, 80, 235], 'Eva'],      // purple, well apart from Klara's pink
  [[55, 135, 245], 'Filip'],    // blue
  // Czech, learning Slovenian: the game talks to them in Czech (vprasanja/fando.txt, lang.js). Uncomment to add this player:
  // [[245, 150, 35], 'Fando'],    // orange
];
export const NAME_MAX = 12;

let own = {};   // name -> what to show instead

export const shownName = name => own[name] || name;
export const ownNames = () => own;

// a new name to show for a player; false when it is empty or somebody else goes by it
export function setName(name, text) {
  const s = String(text).replace(/[<>&"'`]/g, '').replace(/\s+/g, ' ').trim().slice(0, NAME_MAX);
  const taken = PLAYER_COLORS.some(([, n]) => n !== name && shownName(n).toLowerCase() === s.toLowerCase());
  if (!s || taken || !PLAYER_COLORS.some(([, n]) => n === name)) return false;
  if (s === name) delete own[name];
  else own[name] = s;
  return true;
}

export function resetNames() { own = {}; }

// all of them as saved: taken in together, as two players may have swapped names
export function loadNames(saved) {
  resetNames();
  if (!saved || typeof saved !== 'object') return;
  const all = PLAYER_COLORS.map(([, n]) => (typeof saved[n] === 'string' ? saved[n] : n));
  if (new Set(all.map(n => n.toLowerCase())).size < all.length) return;
  PLAYER_COLORS.forEach(([, n], i) => {
    const s = all[i].replace(/[<>&"'`]/g, '').trim().slice(0, NAME_MAX);
    if (s && s !== n) own[n] = s;
  });
}
