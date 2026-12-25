// The help screen (? button, H or F1) and the names of the game modes, in Slovenian. The same texts in English are
// commented out below each block: to switch, comment out the Slovenian block and uncomment the English one.
// (The prompts during play are in main.js, the shop's item names in bank.js.)
import { ITEMS } from './bank.js';
import { iconURL } from './icons.js';
import { KB_MAPS, keyName } from './input.js';
import { fill } from './keytext.js';
import { REGION, WORDS } from './region.js';

// color: the mode's colour in the switcher and its banner; goal: one line on what to do
export const MODE_TEXT = {
  battle: { icon: '⚔️', name: 'BITKA', color: '#ff6a4d', goal: 'Vsak proti vsakemu: uniči druge tanke.' },
  race: { icon: '🏁', name: 'DIRKA', color: '#4db8ff', goal: `Trije krogi ${WORDS.round}: kdo bo prvi v cilju?` },
  coop: { icon: '🧟', name: 'ZOMBIJI', color: '#8fdc5a', goal: 'Vsi skupaj proti pošastim. Ne zaostanite za kamero!' },
  castle: { icon: '🏰', name: 'GRAD', color: '#ffc24d', goal: 'Branite obzidje pred valovi pošasti. Najprej nastavite mine!' },
};
/* English:
export const MODE_TEXT = {
  battle: { icon: '⚔️', name: 'BATTLE', color: '#ff6a4d', goal: 'Everyone for themselves: destroy the other tanks.' },
  race: { icon: '🏁', name: 'RACE', color: '#4db8ff', goal: 'Three laps through the city or countryside: who finishes first?' },
  coop: { icon: '🧟', name: 'ZOMBIES', color: '#8fdc5a', goal: 'All together against the monsters. Keep up with the camera!' },
  castle: { icon: '🏰', name: 'CASTLE', color: '#ffc24d', goal: 'Defend the walls from waves of monsters. Lay mines first!' },
};
*/

// the bosses of castle defence's waves (castle.js BOSSES): name and a tip, for the banner when one comes
export const BOSS_TEXT = {
  sheep: { icon: '🐑', name: 'Ovca', tip: 'Pripeljala se bo do obzidja in eksplodirala. Ustreli jo prej!' },
  worm: { icon: '🪱', name: 'Črv', tip: 'Pod zemljo rine proti obzidju. Ko pogleda ven, ga zadetki bolijo dvakrat bolj.' },
  hermit: { icon: '🧙', name: 'Puščavnik', tip: 'Strelja laser tja, kjer si bil pred 2 sekundama. Ne stoj pri miru!' },
  spider: { icon: '🕷️', name: 'Pajek', tip: 'Pleza na obzidje. Streljaj, preden pride gor.' },
  santa: { icon: '🎅', name: 'Hudobni Božiček', tip: 'S pestmi tolče po obzidju. Ne hodi mu preblizu na tleh!' },
  alien: { icon: '🐙', name: 'Vesoljec', tip: 'Lebdi nad obzidjem in ga stiska z lovkami.' },
  dino: { icon: '🦖', name: 'Dinozaver', tip: 'Zaleti se v obzidje. Ustavi ga, preden pride do njega!' },
};
/* English:
export const BOSS_TEXT = {
  sheep: { icon: '🐑', name: 'Sheep', tip: 'It trots up to the walls and goes off. Shoot it first!' },
  worm: { icon: '🪱', name: 'Worm', tip: 'It burrows towards the walls. While it is up, hits hurt it twice as much.' },
  hermit: { icon: '🧙', name: 'Hermit', tip: 'It fires a laser where you were 2 seconds ago. Keep moving!' },
  spider: { icon: '🕷️', name: 'Spider', tip: 'It climbs onto the walls. Shoot it before it gets up.' },
  santa: { icon: '🎅', name: 'Bad Santa', tip: 'He pounds the walls with his fists. Don\'t get too close on the ground!' },
  alien: { icon: '🐙', name: 'Alien', tip: 'It floats over the walls and squeezes them with its tentacles.' },
  dino: { icon: '🦖', name: 'Dinosaur', tip: 'It rams the walls. Stop it before it gets there!' },
};
*/

// each section: a title, and rows of [what, explanation]; 'ITEMS' puts in the shop's items
const HELP = {
  title: 'NAVODILA',
  close: 'Zapri (H, {close})',
  paused: 'Igra je ustavljena, dokler so navodila odprta.',
  castleOnly: 'samo v načinu Grad',
  sections: [
    ['Hiter začetek', [
      ['1. Pridruži se', '{yes} na kontrolerju, preslednica (levi del tipkovnice) ali desni Ctrl (desni del). Igra do 5 igralcev.'],
      ['2. Izberi način', '{pad:y} na kontrolerju, Tab ali klik na ime načina levo zgoraj.'],
      ['3. Začni', 'Bitka teče takoj. Dirko in zombije začne (in prekine) {start}.'],
    ]],
    ['Načini igre', [
      ['⚔️ Bitka', 'Vsak proti vsakemu. Tank uničijo 3 zadetki; po 3 sekundah se vrne. Uničen nasprotnik prinese točko.'],
      ['🏁 Dirka', 'Trije krogi skozi označena vrata. Kdor zaostaja, je hitrejši. Uničen ali potopljen tank se vrne na progo.'],
      ['🧟 Zombiji', `Skupaj proti pošastim. Kamera vas vodi ${WORDS.round}; kdor zaostane za robom zaslona, ga lahko stisne ob zid. Kdor izpade, čaka do konca igre.`],
      ['🏰 Grad', `Pred vsakim valom je priprava: nastavi mine in pasti okoli ${WORDS.atFull} (vsak val 6 brezplačnih min in medvedja past; čakajo brez časovnika) in se z dvigalom na rumeni ploščadi pelji na obzidje. Z obzidja mino ali past vržeš tja, kamor kaže cev; top pa postaviš kar na obzidje. V trgovini ({pad:back}) so še avtomatski top, ledena mina, medvedja past, jama in bodeča žica: ostanejo od vala do vala, dokler se ne porabijo. Igre je konec, ko pade vse obzidje ali so uničeni vsi tanki.`],
    ]],
    ['Kontroler', [
      ['Leva palica', 'vožnja'],
      ['Desna palica', 'obračanje cevi'],
      ['{pad:fire}', 'strel'],
      ['{pad:special}', 'kupljeno orožje (v čakalnici dirke: drugo ime)'],
      ['{pad:cycle}', 'naslednje orožje'],
      ['{pad:lb} / {pad:rb}', 'prejšnja / naslednja proga ali pot (pred začetkom)'],
      ['{pad:y}', 'drug način igre'],
      ['{pad:start}', 'začni ali prekini'],
      ['{pad:back}', 'vprašanja in trgovina (v načinu Grad samo zate, ob robu zaslona: tank med tem vozi z levo palico in strelja, trgovino upravljaš z D-križem in {yes}, {pad:b} zapre)'],
      ['{pad:b}', 'izstop'],
      ['Tvoji gumbi', 'V nastavitvah ⚙ določiš, kateri gumb kaj dela. Ni treba nastaviti vseh: gumbi brez naloge v igri ne delajo nič.'],
    ]],
    ['Tipkovnica', [
      ...[['Vožnja', 'up', 'left', 'down', 'right'], ['Cev', 'ccw', 'cw'], ['Strel', 'fire'], ['Orožje', 'special'], ['Naslednje orožje', 'cycle'], ['Izstop', 'leave']]
        .map(([what, ...keys]) => [what, () => ['kb1', 'kb2'].map((h, i) => `${i ? 'desni' : 'levi'} ${keys.map(k => keyName(KB_MAPS[h][k])).join(' ')}`).join(' · ')]),
      ['Skupno', 'Tab način · Enter začni ali prekini · 1–0 ali {routekeys} proga · M trgovina (Grad: M levi, L desni igralec) · H navodila · N nastavitve (tudi druge tipke)'],
      ['Začetek bitke', `Na začetnem zaslonu izbereš kraj: dotik, 1–${REGION.starts.length + 3} ali {route}. 🎲 izbere tri nove naključne kraje.`],
      ['Ljubljana ali Želiv', 'Pred igro: gumba na začetnem zaslonu, {map} ali ⚙. Vsako mesto si zapomni svojo velikost in začetek.'],
      ['Zemljevid', 'Z ali dotik majhnega zemljevida pokaže ves zemljevid; dotakni se kraja in vsi tanki so tam. Velikost zemljevida: začetni zaslon ali ⚙'],
    ]],
    ['Novo od V2 naprej', [
      ['Samodejno merjenje', 'Cev sama meri v najbližjega nasprotnika, ki ga lahko zadeneš. Ko jo obračaš sam, za hip počaka. Izklopiš ga v nastavitvah.'],
      ['Dotik', 'Levo vožnja, desno strel; če rdeči gumb povlečeš, meriš sam. Nad njim sta kupljeno orožje in ⟳ naslednje. Odgovore in trgovino kar tapkaj.'],
      ['Naboji', 'Tank nosi 15 nabojev; vsake 3 sekunde dobi enega nazaj.'],
      ['Glasba', 'Iste pesmi kot v Tank Areni. Glasnost in izklop sta v nastavitvah ⚙.'],
      ['Imena', 'Imena igralcev spremeniš v nastavitvah ⚙. Cekini in orožje ostanejo pri igralcu.'],
    ]],
    ['Pošasti (Zombiji in Grad)', [
      ['Zombi', '2 zadetka. Grize od blizu.'],
      ['Zajec z bombo', '1 zadetek. Eksplodira ob tanku, zato ga ustreli od daleč.'],
      ['Metalec', '3 zadetki, večji zombi (Grad). Meče kamenje na obzidje: umakni se iz rdečega kroga.'],
      ['Ovca', '3 zadetki. Stoji čez ulico in eksplodira, če prideš preblizu.'],
      ['Črv', 'Pod zemljo ga izda razpokana sled. Čuti premikanje, zato obstani. Ko pogleda ven, ga zadetki bolijo dvakrat bolj.'],
      ['Pajek', '14 zadetkov. Pleza čez hiše; na strehi ga strel ne doseže.'],
      ['Dinozaver', '16 zadetkov. Zarjove in se zažene: umakni se, da se zaleti v zid in obstane.'],
      ['Puščavnik', '6 zadetkov. Z rdečimi očmi strelja laser tja, kjer si bil pred 2 sekundama: ne stoj pri miru.'],
      ['Hudobni Božiček', '10 zadetkov. Če te ujame, te dvigne nad glavo in vrže v hišo. 3 zadetki in te izpusti.'],
      ['Šefi (Grad)', 'V vsakem valu pride en šef z zlatim sijem pod sabo: po vrsti ovca, črv, puščavnik, pajek, Božiček, vesoljec, dinozaver.'],
    ]],
    ['Orožja in dodatki iz trgovine', 'ITEMS'],
    ['Za skrbnika igre', [
      ['Zagon', 'V mapi igre zaženi ./run.sh in odpri http://localhost:8000.'],
      ['iPad', 'Kontrolerji delujejo le na naslovu https. V Safariju izberi Deli → Dodaj na začetni zaslon za celozaslonsko igro.'],
      ['Zvok', 'Vklopi se po prvem kliku, dotiku ali pritisku tipke.'],
      ['Odmor z vprašanji', 'Vsakih 8 minut igranja (dirka se prej konča). Pravilen odgovor prinese 3 cekine; po 3 pravilnih se odpre trgovina. Esc odmor zapre.'],
      ['Cekini in orožja', 'Shranjeni so v brskalniku te naprave, za vsako ime posebej.'],
      ['Urejevalnik', 'F2 ali ✎ (samo ob zagonu z run.sh): zaprte in odprte površine, višine stavb in proge.'],
    ]],
  ],
};
/* English:
const HELP = {
  title: 'INSTRUCTIONS',
  close: 'Close (H, Esc or B)',
  paused: 'The game is paused while the instructions are open.',
  castleOnly: 'Castle mode only',
  sections: [
    ['Quick start', [
      ['1. Join', 'A on a controller, Space (left half of the keyboard) or Right Ctrl (right half). Up to 5 players.'],
      ['2. Pick a mode', 'Y on a controller, Tab, or click the mode\'s name at the top left.'],
      ['3. Start', 'A battle is always on. Start or Enter starts (and stops) a race or the zombies.'],
    ]],
    ['Game modes', [
      ['⚔️ Battle', 'Everyone for themselves. 3 hits destroy a tank; it is back after 3 seconds. A destroyed opponent is a point.'],
      ['🏁 Race', 'Three laps through the marked gates. Whoever is behind is faster. A destroyed or sunk tank comes back on the track.'],
      ['🧟 Zombies', 'Together against the monsters. The camera leads you through the city or countryside; the screen edge can crush whoever falls behind against a wall. Whoever is out waits until the game ends.'],
      ['🏰 Castle', 'There is time to prepare before every wave: lay mines and traps around the castle or monastery (6 free mines and a bear trap every wave; they wait without a timer) and take the elevator, the yellow platform, up to the walls. From the walls a mine or trap is thrown where the turret points; a gun is set down right on the walls. The shop (Back) also has an automatic gun, ice mine, bear trap, pit and barbed wire: they stay from wave to wave until used up. The game ends when all the walls have fallen or every tank is destroyed.'],
    ]],
    ['Controller', [
      ['Left stick', 'drive'],
      ['Right stick', 'turn the turret'],
      ['RT, RB or A', 'fire'],
      ['X or LT', 'bought weapon (in the race lobby: another name)'],
      ['LB', 'next weapon'],
      ['LB / RB', 'another track or route (before the start)'],
      ['Y', 'another game mode'],
      ['Start', 'start or stop'],
      ['Back', 'questions and shop (in Castle mode just yours, at the screen edge: the tank drives on with the left stick and fires with RT, the D-pad and A work the shop, B closes it)'],
      ['B', 'leave'],
    ]],
    ['Keyboard', [
      ['Drive', 'left player W A S D · right player arrows'],
      ['Turret', 'left Q, E · right comma, period'],
      ['Fire', 'left Space · right Right Ctrl'],
      ['Weapon', 'left F · right /'],
      ['Next weapon', 'left R · right Right Shift'],
      ['Leave', 'left X · right Delete'],
      ['Shared', 'Tab mode · Enter start or stop · 1–0 track · M shop (Castle: M left, L right player) · H instructions'],
      ['Map', 'Z (or a tap on the small map) shows the whole map; tap a place to go there with all tanks. Map size: start screen or ⚙'],
    ]],
    ['Monsters (Zombies and Castle)', [
      ['Zombie', '2 hits. Bites up close.'],
      ['Bomb rabbit', '1 hit. Goes off next to a tank, so shoot it from afar.'],
      ['Thrower', '3 hits, a bigger zombie (Castle). Throws rocks up at the walls: get out of the red circle.'],
      ['Sheep', '3 hits. Stands across a street and goes off if you come too close.'],
      ['Worm', 'Under the ground its cracked trail gives it away. It feels movement, so stand still. While it is up, hits hurt it twice as much.'],
      ['Spider', '14 hits. Climbs over houses; shells can\'t reach it on a roof.'],
      ['Dinosaur', '16 hits. It roars and charges: get out of the way, so it runs into a wall and stands dazed.'],
      ['Hermit', '6 hits. Its red eyes fire a laser where you were 2 seconds ago: don\'t stand still.'],
      ['Bad Santa', '10 hits. If he catches you, he lifts you over his head and throws you into a house. 3 hits make him let go.'],
      ['Bosses (Castle)', 'Every wave has one boss with a golden glow under it: in turn the sheep, worm, hermit, spider, Santa, alien, dinosaur.'],
    ]],
    ['Weapons and extras from the shop', 'ITEMS'],
    ['For whoever runs the game', [
      ['Starting', 'Run ./run.sh in the game\'s folder and open http://localhost:8000.'],
      ['iPad', 'Controllers work only on an https address. In Safari choose Share → Add to Home Screen to play full screen.'],
      ['Sound', 'Comes on after the first click, tap or key press.'],
      ['Question break', 'Every 8 minutes of play (a race finishes first). A right answer earns 3 coins; after 3 right ones the shop opens. Esc closes the break.'],
      ['Coins and weapons', 'Kept in this device\'s browser, for each name.'],
      ['Editor', 'F2 or ✎ (only when started with run.sh): closed and open areas, building heights and tracks.'],
    ]],
  ],
};
*/

export class Help {
  constructor(el, button, game) {
    this.el = el;
    this.game = game;
    button.addEventListener('click', () => { button.blur(); this.toggle(); });   // so Space doesn't press it again
    el.addEventListener('click', e => { if (e.target === el || e.target.closest('.close')) this.toggle(false); });
    // before the game sees the keys, so none of them act while the help is open
    addEventListener('keydown', e => {
      const key = e.code === 'KeyH' || e.code === 'F1';
      if (!this.open && (!key || e.repeat || game.quiz || game.editor?.active)) return;
      if (['PageUp', 'PageDown', 'Home', 'End'].includes(e.code)) return e.stopImmediatePropagation();   // scrolling
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.repeat) return;
      if (key) this.toggle();
      else if (e.code === 'Escape') this.toggle(false);
      else if (e.code === 'ArrowDown' || e.code === 'ArrowUp') this.el.firstChild.scrollBy(0, e.code === 'ArrowDown' ? 120 : -120);
    }, { capture: true });
  }

  get open() { return !this.el.hidden; }

  toggle(open = !this.open) {
    if (open && (this.game.quiz || this.game.editor?.active)) return;
    if (open && !this.open && this.game.paused) return;   // the settings are open
    if (open) this.el.innerHTML = this.html();   // anew: the keys may have changed
    this.el.hidden = !open;
    this.game.paused = open ? () => this.toggle(false) : null;   // a controller's B closes it (Game.update)
  }

  html() {
    const row = ([what, text]) => `<dt>${what}</dt><dd>${typeof text === 'function' ? text() : text}</dd>`;
    const items = () => Object.entries(ITEMS).map(([key, it]) =>
      row([`<img src="${iconURL(key)}" alt="">${it.label}`, `${it.desc}${it.castle ? ` · ${HELP.castleOnly}` : ''} · ${it.price} 🪙 (×${it.count})`])).join('');
    return fill(`<div class="panel"><header><h1>${HELP.title}</h1><button class="close">${HELP.close}</button></header>` +
      `<p>${HELP.paused}</p><div class="cols">` +
      HELP.sections.map(([title, rows]) =>
        `<section><h2>${title}</h2><dl>${rows === 'ITEMS' ? items() : rows.map(row).join('')}</dl></section>`).join('') +
      '</div></div>');
  }
}
