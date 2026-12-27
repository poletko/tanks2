// Which controller button does what, for all controllers alike; changed in the settings (settings.js), after Peter's branch.
// Buttons are numbered as in the W3C "standard gamepad": Pad.poll (input.js) has already put odd ones (LAYOUTS) in that order.
// The D-pad always drives and works the menus, so its buttons can't be given away.

const XBOX = { 0: 'A', 1: 'B', 2: 'X', 3: 'Y', 4: 'LB', 5: 'RB', 6: 'LT', 7: 'RT', 8: 'Back', 9: 'Start', 10: 'L3', 11: 'R3' };
const SONY = { 0: '✕', 1: '○', 2: '□', 3: '△', 4: 'L1', 5: 'R1', 6: 'L2', 7: 'R2', 8: 'Share', 9: 'Options', 10: 'L3', 11: 'R3', 17: 'ploščica' };
const HOME = 16;   // belongs to the computer or iPad

// [action, label, its buttons unless changed]
export const PAD_ACTIONS = [
  ['fire', 'Strel', [7, 5, 0]], ['special', 'Orožje', [2, 6]], ['cycle', 'Naslednje orožje', [4]], ['back', 'Trgovina', [8]],
  ['start', 'Začni, prekini', [9]], ['a', 'Pridruži se, potrdi', [0]], ['b', 'Izstop, zapri', [1]], ['rename', 'Zamenjaj igralca', [11]],
  ['y', 'Drug način igre', [3]], ['lb', 'Prejšnja proga', [4]], ['rb', 'Naslednja proga', [5]], ['map', 'Izbira zemljevida', [10]],
];
// these two groups may share a button: the first counts while playing, the second in a lobby or an open menu
const PLAY = ['fire', 'special', 'cycle'], LOBBY = ['a', 'rename', 'y', 'lb', 'rb', 'map'];
const beside = (a, b) => (PLAY.includes(a) && LOBBY.includes(b)) || (PLAY.includes(b) && LOBBY.includes(a));

const or = list => (list.length < 2 ? list.join('') : `${list.slice(0, -1).join(', ')} ali ${list[list.length - 1]}`);

export const buttons = {
  map: {},
  sony: false,       // every controller here is PlayStation's (Input.poll)
  waiting: null,     // the action a new button is awaited for
  note: '',
  changed() {},      // told when a button was given (the settings' panel)

  reset() { this.map = Object.fromEntries(PAD_ACTIONS.map(([id, , b]) => [id, [...b]])); },

  load(saved) {
    this.reset();
    for (const [id] of PAD_ACTIONS) {
      if (Array.isArray(saved?.[id])) this.map[id] = saved[id].filter(i => Number.isInteger(i) && this.free(i));
    }
  },

  free(i) { return i >= 0 && i !== HOME && !(i >= 12 && i <= 15); },
  label(i) { return (this.sony ? SONY : XBOX)[i] || `gumb ${i}`; },
  name(id) { return or(this.map[id].map(i => this.label(i))); },              // 'RT, RB ali A', '' without a button
  first(id) { return this.map[id].length ? this.label(this.map[id][0]) : ''; },
  yes() { return this.first('a') || this.first('fire'); },                    // joins and confirms

  // the actions held, from the buttons held
  read(down) {
    const held = new Set(), on = id => this.map[id].some(i => down.has(i));
    for (const [id] of PAD_ACTIONS) if (on(id)) held.add(id);
    if (held.has('fire') && !this.map.a.length) held.add('a');
    // what fires with a menu open: not the button that confirms there
    if (this.map.fire.some(i => down.has(i) && !this.map.a.includes(i))) held.add('shoot');
    return held;
  },

  wait(id) { this.waiting = this.waiting === id ? null : id; this.note = ''; },
  cancel() { this.waiting = null; this.note = ''; },

  // a button newly pressed while one is awaited
  press(i) {
    const id = this.waiting;
    if (!id) return;
    if (!this.free(i)) this.note = i === HOME ? 'Ta gumb pripada računalniku. Pritisni drugega.' : 'D-križ vozi tank in izbira v menijih. Pritisni drug gumb.';
    else {
      this.give(id, i);
      this.waiting = null;
    }
    this.changed();
  },

  give(id, i) {
    const taken = [];
    for (const [other, text] of PAD_ACTIONS) {
      if (other === id || !this.map[other].includes(i) || beside(id, other)) continue;
      this.map[other] = this.map[other].filter(b => b !== i);
      if (!this.map[other].length) taken.push(text);
    }
    this.map[id] = [i];
    this.note = taken.length ? `Zdaj brez gumba: ${taken.join(', ')}.` : '';
  },

  clear(id) { this.map[id] = []; },
};
buttons.reset();
