// The players. V3: their names can be changed in the settings; coins and items stay with the player, as they are kept
// under the first name (bank.js), which the original game and V2 use too.
// the players, by name: each keeps their colour, and their coins and items (bank.js) between visits
export const PLAYER_COLORS = [
  [[255, 125, 195], 'Klara'],   // pink
  [[225, 50, 45], 'Žiga'],      // red
  [[80, 200, 80], 'Tilen'],     // green
  [[145, 80, 235], 'Eva'],      // purple, well apart from Klara's pink
  [[55, 135, 245], 'Filip'],    // blue
];

const FIRST = PLAYER_COLORS.map(([, name]) => name);
export const NAME_MAX = 12;
export const baseName = name => FIRST[PLAYER_COLORS.findIndex(([, n]) => n === name)] || name;
export const names = () => PLAYER_COLORS.map(([, name]) => name);

// a new name for player i; false when it is empty or somebody else's
export function setName(i, text) {
  const name = String(text).replace(/[<>&"'`]/g, '').replace(/\s+/g, ' ').trim().slice(0, NAME_MAX);
  if (!PLAYER_COLORS[i] || !name || PLAYER_COLORS.some(([, n], k) => k !== i && n.toLowerCase() === name.toLowerCase())) return false;
  PLAYER_COLORS[i][1] = name;
  return true;
}
export function resetNames() { FIRST.forEach((n, i) => { PLAYER_COLORS[i][1] = n; }); }
