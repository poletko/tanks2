// The hundred achievements (`ACHIEVEMENTS`) and the counting for them (`Deeds`, game.deeds). Each belongs to a person's name and is
// kept with their coins (bank.js: `tally` numbers, `seen` lists of different things, `won` ids), so it stays theirs. Winning one gives
// COINS, or a gun or sticker nobody can buy (parts.js, `award`). trophies.js shows them. Bots win nothing, and what is done
// in a lobby doesn't count (`did`, `best`, `saw`); answers, shopping and the mechanic do anywhere (`add`, `most`, `note`).
import { HISTORIC } from './historic.js';
import { SLOTS } from './parts.js';
import { ITEMS } from './bank.js';
import { MAP_KEY } from './maps.js';

export const COINS = 10;
const SAVE_EVERY = 5;       // seconds between saves of numbers that keep growing
const QUICK = 5;            // seconds for two tanks in a row
const DOMINO = 15;          // seconds for three houses
const ON_RUBBLE = 0.15;     // metres of rubble under a tank that count as driving over it
const IN_SNOW = 0.2;
const WEAPONS = ['raketa', 'mina', 'minomet', 'tesla', 'laser', 'plamen'];
const KINDS = ['zombie', 'bunny', 'sheep', 'worm', 'hermit', 'spider', 'santa', 'dino', 'alien', 'beetle', 'snake', 'yeti'];   // (not the mosquito: it never comes to a player alone)

const gun = id => ({ slot: 'gun', id }), sticker = id => ({ slot: 'sticker', id });
const PLANE = { slot: 'extra', id: 'letalo' }, TELEPORTER = { slot: 'extra', id: 'teleport' };   // both sit on the turret, one at a time (the user's wish)
// id, icon, name, what to do, what is counted, how much of it, and what it gives if not coins
const GROUPS = [
  ['Tank proti tanku', [
    ['tank1', '⚔️', 'Prvi plen', 'Uniči nasprotnikov tank.', 'tanks', 1],
    ['tank10', '🔫', 'Lovec na tanke', 'Uniči 10 tankov.', 'tanks', 10],
    ['tank25', '😱', 'Strah in trepet', 'Uniči 25 tankov.', 'tanks', 25, gun('ostro')],
    ['tank100', '🦁', 'Tankovska legenda', 'Uniči 100 tankov.', 'tanks', 100, sticker('lev')],
    ['quick', '✌️', 'Dvojni udarec', 'Uniči 2 tanka v 5 sekundah.', 'quick', 2],
    ['streak3', '🔥', 'Trojček', 'Uniči 3 tanke, preden kdo uniči tebe.', 'streak', 3, sticker('ogenj')],
    ['streak5', '💀', 'Nepremagljivi tank', 'Uniči 5 tankov, preden kdo uniči tebe.', 'streak', 5, sticker('lobanja')],
    ['bounce1', '↩️', 'Od zidu', 'Uniči tank z odbito granato.', 'bounced', 1],
    ['bounce5', '🎱', 'Biljardni mojster', 'Uniči 5 tankov z odbito granato.', 'bounced', 5, gun('gumi')],
    ['far', '🔭', 'Čez pol mesta', 'Uniči tank, ki je več kot 50 m daleč.', 'far', 50],
    ['revenge', '😤', 'Maščevanje', 'Uniči tank, ki je nazadnje uničil tebe.', 'revenge', 1],
    ['last', '🩹', 'Na zadnjih gosenicah', 'Uniči tank, ko imaš samo še 1 življenje.', 'last', 1],
    ['score10', '🔟', 'Deset točk', 'Zberi 10 točk v eni bitki.', 'score', 10],
  ]],
  ['Rušenje', [
    ['house1', '🏠', 'Rušilec', 'Poruši stavbo.', 'houses', 1],
    ['house10', '🔨', 'Podiralec', 'Poruši 10 stavb.', 'houses', 10],
    ['house50', '🧨', 'Rušitvena ekipa', 'Poruši 50 stavb.', 'houses', 50, sticker('dinamit')],
    ['house200', '🌫️', 'Mesto v prahu', 'Poruši 200 stavb.', 'houses', 200, PLANE],
    ['historic1', '🏛️', 'Uničevalec zgodovine', 'V bitki poruši zgodovinsko stavbo: cerkev, palačo, muzej … (Ljubljana ali Piran)', 'historic', 1, gun('plecnik')],
    ['historic5', '📜', 'Zgodovina v ruševinah', 'V bitkah poruši 5 različnih zgodovinskih stavb.', 'historic', 5, sticker('tempelj')],
    ['historic12', '😭', 'Nočna mora muzealcev', 'V bitkah poruši 12 različnih zgodovinskih stavb.', 'historic', 12],
    ['giant', '🏢', 'Velikan na tleh', 'Poruši eno od največjih stavb.', 'giant', 1],
    ['domino', '🎲', 'Domino', 'Poruši 3 stavbe v 15 sekundah.', 'domino', 3],
    ['rubble', '🚧', 'Čez drn in strn', 'Prevozi 200 m po ruševinah.', 'rubble', 200],
    ['heap', '⛰️', 'Na vrhu kupa', 'Zapelji 1 meter visoko na kup ruševin.', 'heap', 1],
  ]],
  ['Streljanje', [
    ['shot100', '💨', 'Ogrevanje', 'Izstreli 100 granat.', 'shots', 100],
    ['shot1000', '🎖️', 'Topničar', 'Izstreli 1000 granat.', 'shots', 1000],
    ['shot5000', '💥', 'Kanonada', 'Izstreli 5000 granat.', 'shots', 5000, sticker('pok')],
    ['row5', '👁️', 'Ostro oko', 'Zadeni s 5 granatami zapored.', 'row', 5],
    ['row10', '🎯', 'Vsak strel zadetek', 'Zadeni z 10 granatami zapored.', 'row', 10, sticker('tarca')],
    ['by_raketa', '🚀', 'Raketar', 'Uniči 5 nasprotnikov z raketo.', 'by_raketa', 5],
    ['by_mina', '💣', 'Miner', 'Uniči 5 nasprotnikov z mino.', 'by_mina', 5],
    ['by_minomet', '🌠', 'Minometalec', 'Uniči 5 nasprotnikov z minometom.', 'by_minomet', 5],
    ['by_tesla', '🌩️', 'Gospodar strel', 'Uniči 5 nasprotnikov s teslo.', 'by_tesla', 5],
    ['by_laser', '🔦', 'Laserski mojster', 'Uniči 5 nasprotnikov z laserjem.', 'by_laser', 5],
    ['by_plamen', '♨️', 'Ognjemojster', 'Uniči 5 nasprotnikov s plamenometom.', 'by_plamen', 5],
    ['arms', '🧰', 'Cela orožarna', 'Uporabi vseh 6 vrst kupljenega orožja.', 'arms', 6, sticker('raketa')],
    ['multi3', '🎳', 'Tri na mah', 'Z enim strelom kupljenega orožja uniči 3 nasprotnike.', 'multi', 3],
    ['multi6', '☄️', 'Čista miza', 'Z enim strelom kupljenega orožja uniči 6 nasprotnikov.', 'multi', 6, sticker('komet')],
  ]],
  ['Pošasti', [
    ['monster25', '👾', 'Lovec na pošasti', 'Ustavi 25 pošasti.', 'monsters', 25],
    ['monster150', '🪖', 'Krotilec pošasti', 'Ustavi 150 pošasti.', 'monsters', 150],
    ['monster500', '🦸', 'Rešitelj mesta', 'Ustavi 500 pošasti.', 'monsters', 500, gun('strojnica')],
    ['monster2000', '👹', 'Pošast za pošasti', 'Ustavi 2000 pošasti.', 'monsters', 2000, sticker('posast')],
    ['zombie50', '🌙', 'Nočna straža', 'Ustavi 50 zombijev.', 'zombie', 50],
    ['zombie300', '🧟', 'Konec zombijev', 'Ustavi 300 zombijev.', 'zombie', 300, sticker('zombi')],
    ['bunny15', '🐰', 'Zajčji golaž', 'Ustavi 15 zajcev z bombo.', 'bunny', 15, gun('dvocevka')],
    ['sheep5', '🧶', 'Volna po zraku', 'Ustavi 5 ovc.', 'sheep', 5],
    ['sheep15', '🐑', 'Hudi pastir', 'Ustavi 15 ovc.', 'sheep', 15, sticker('ovca')],
    ['worm5', '🪱', 'Ribiška vaba', 'Ustavi 5 črvov.', 'worm', 5],
    ['spider5', '🕸️', 'Kdo se boji pajkov?', 'Ustavi 5 pajkov.', 'spider', 5],
    ['spider15', '🕷️', 'Pajkolovec', 'Ustavi 15 pajkov.', 'spider', 15, sticker('pajek')],
    ['dino3', '🦴', 'Izumrtje', 'Ustavi 3 dinozavre.', 'dino', 3],
    ['dino12', '🦖', 'Gospodar jure', 'Ustavi 12 dinozavrov.', 'dino', 12, sticker('dino')],
    ['santa1', '🎁', 'Letos brez daril', 'Ustavi hudobnega Božička.', 'santa', 1],
    ['santa10', '🎅', 'Uničevalec božiča', 'Ustavi 10 hudobnih Božičkov.', 'santa', 10, gun('ledomet')],
    ['hermit5', '🏜️', 'Mir v puščavi', 'Ustavi 5 puščavnikov.', 'hermit', 5],
    ['alien1', '🛸', 'Bližnje srečanje', 'Ustavi vesoljca.', 'alien', 1],
    ['alien5', '🌌', 'Branilec planeta', 'Ustavi 5 vesoljcev.', 'alien', 5, gun('vesoljski')],
    ['zoo', '🎪', 'Živalski vrt', `Ustavi vse vrste pošasti, komarja ni treba (${KINDS.length}).`, 'zoo', KINDS.length, sticker('cirkus')],
    ['rescue', '🤝', 'Izpusti ga!', 'S streli prisili Božička ali vesoljca, da izpusti tank.', 'rescue', 1],
    ['chain', '⛓️', 'Verižna reakcija', '3 pošasti naj uniči eksplozija zajca ali ovce, ki jo sprožiš.', 'chain', 3],
  ]],
  ['Zombiji', [
    ['route300', '🚶', 'Sprehod z zombiji', 'V eni igri pridi 300 m daleč.', 'route', 300],
    ['route1000', '🥾', 'Dolga pot', 'V eni igri pridi 1000 m daleč.', 'route', 1000, TELEPORTER],
    ['route2000', '🏃', 'Maraton preživelih', 'V eni igri pridi 2000 m daleč.', 'route', 2000, sticker('tekac')],
    ['team', '🧑‍🤝‍🧑', 'Skupaj smo močnejši', 'Vsaj v troje pridite 500 m daleč.', 'team', 500],
  ]],
  ['Obramba gradu', [
    ['wave1', '🛡️', 'Prvi val', 'Ubranite 1. val.', 'wave', 1],
    ['wave4', '🧱', 'Trden zid', 'Ubranite 4 valove v eni igri.', 'wave', 4],
    ['wave8', '⚜️', 'Neosvojljiva trdnjava', 'Ubranite 8 valov v eni igri.', 'wave', 8, gun('havbica')],
    ['wave12', '🏰', 'Vitezi tanka', 'Ubranite 12 valov v eni igri.', 'wave', 12, sticker('grad')],
    ['boss5', '🥊', 'Šef proti šefu', 'Ustavi 5 šefov.', 'bosses', 5],
    ['bossall', '👑', 'Vseh sedem', 'Ustavi vseh 7 različnih šefov.', 'bosskinds', 7, sticker('krona')],
    ['wall', '✨', 'Niti praske', 'Ubranite 2. ali poznejši val, ne da bi kdo zadel obzidje.', 'wall', 1],
    ['traps', '🪤', 'Pastar', 'Nastavi 20 min in pasti okoli gradu.', 'traps', 20],
    ['towers', '🗼', 'Arhitekt obrambe', 'Postavi vseh 5 vrst stolpov.', 'towers', 5],
    ['high', '🪜', 'Z vrha obzidja', 'Z obzidja ustavi 50 pošasti.', 'high', 50],
  ]],
  ['Dirka', [
    ['finish1', '🚩', 'Do cilja', 'Pripelji dirko do konca.', 'finish', 1],
    ['finish10', '🏎️', 'Dirkač', 'Pripelji do konca 10 dirk.', 'finish', 10],
    ['win1', '🥇', 'Prvi v cilju', 'Zmagaj na dirki z nasprotniki.', 'wins', 1],
    ['win5', '🏆', 'Prvak mesta', 'Zmagaj na 5 dirkah z nasprotniki.', 'wins', 5, gun('dvosmerni')],
    ['photo', '📸', 'Za las', 'Zmagaj z manj kot sekundo prednosti.', 'photo', 1],
    ['clean', '🧼', 'Čista vožnja', 'Pridi v cilj, ne da bi izgubil tank ali zgrešil vrata.', 'clean', 1],
    ['tracks', '🏁', 'Vse proge', 'Pripelji do konca 10 različnih prog.', 'tracks', 10, sticker('zastava')],
    ['ring1', '⭕', 'Skozi ogenj', 'Skoči skozi goreč obroč.', 'rings', 1],
    ['ring10', '🤹', 'Cirkuški jezdec', 'Skoči skozi 10 gorečih obročev.', 'rings', 10, sticker('zongler')],
    ['burn', '🌶️', 'Vroče gume', 'Zagori po zgrešenem skoku.', 'burn', 1],
  ]],
  ['Po mestu', [
    ['km1', '👣', 'Prvi kilometer', 'Prevozi 1 km.', 'metres', 1000],
    ['km20', '🛣️', 'Popotnik', 'Prevozi 20 km.', 'metres', 20000],
    ['km100', '🌍', 'Okoli sveta', 'Prevozi 100 km.', 'metres', 100000, sticker('svet')],
    ['splash1', '💦', 'Čof!', 'Zapelji v vodo.', 'splash', 1],
    ['splash10', '🐟', 'Podmorničar', 'Zapelji v vodo desetkrat.', 'splash', 10, sticker('riba')],
    ['harbour', '⚓', 'Čez pristanišče', 'V Piranu preskoči vhod v pristanišče.', 'harbour', 1, sticker('sidro')],
    ['maps', '🧭', 'Svetovni popotnik', 'Igraj na vseh 4 zemljevidih.', 'maps', 4, sticker('kompas')],
    ['modes', '🃏', 'Vsega po malem', 'Igraj vse 4 načine igre.', 'modes', 4],
    ['snow', '⛄', 'Snežni plug', 'Prevozi 1 km po snegu.', 'snow', 1000, sticker('snezak')],
  ]],
  ['Glava in cekini', [
    ['right10', '💡', 'Bistra glava', 'Pravilno odgovori na 10 vprašanj.', 'right', 10],
    ['right100', '🎓', 'Zmajeva modrost', 'Pravilno odgovori na 100 vprašanj.', 'right', 100, gun('zmajev')],
    ['right15', '🦉', 'Brez napake', 'Pravilno odgovori na 15 vprašanj zapored.', 'rightrow', 15, sticker('sova')],
    ['rich', '💰', 'Varčevalec', 'Imej 60 cekinov hkrati.', 'rich', 60],
    ['buy10', '🛒', 'Stalna stranka', 'V trgovini nakupuj desetkrat.', 'bought', 10],
    ['parts3', '🔧', 'Mehanikov prijatelj', 'Pri mehaniku kupi 3 dele.', 'parts', 3],
    ['boxes25', '📦', 'Kaj je v škatli?', 'Poberi 25 škatel z vprašajem.', 'boxes', 25],
  ]],
];

export const ACHIEVEMENTS = GROUPS.flatMap(([group, rows]) => rows.map(([id, icon, name, text, stat, goal, part = null]) => ({ id, icon, name, text, stat, goal, part, group })));
const BY_STAT = new Map();
for (const a of ACHIEVEMENTS) BY_STAT.set(a.stat, [...(BY_STAT.get(a.stat) || []), a]);
// the achievement that gives a part
export const wonWith = (slot, id) => ACHIEVEMENTS.find(a => a.part?.slot === slot && a.part.id === id) || null;
// what an achievement gives, in words
export function prizeOf(a) {
  if (!a.part) return `+${COINS} 🪙`;
  const part = SLOTS.find(s => s.key === a.part.slot).parts.find(p => p.id === a.part.id);
  if (a.part.slot === 'extra') return `na kupolo: ${part.name}`;
  return a.part.slot === 'gun' ? `top: ${part.name}` : `nalepka ${part.icon}`;
}

export class Deeds {
  constructor(game) {
    this.game = game;
    this.bank = game.bank;
    this.news = [];         // won and not shown yet (trophies.js): { player, a }
    this.dirty = new Set();
    this.wait = SAVE_EVERY;
    this.now = new Map();   // person -> what counts within one game only: streaks, times, ...
    addEventListener('pagehide', () => this.save());
  }

  // whoever won an achievement before it gave a part gets that part now (not at once on loading: saving would make this browser's copy
  // look newer than the bank's file)
  settle() {
    for (const [name, o] of Object.entries(this.bank.data.people)) {
      for (const a of ACHIEVEMENTS) if (a.part && o?.won?.includes(a.id) && !this.bank.owns(name, a.part.slot, a.part.id)) this.bank.award(name, a.part.slot, a.part.id);
    }
  }

  // everything counted within one game from the start again
  begin() {
    this.now.clear();
    this.settle();
    this.wallHit = false;
    for (const p of this.game.players) {
      this.note(p, 'maps', MAP_KEY);
      this.note(p, 'modes', this.game.mode);
    }
  }

  // of this game; a fresh one for whoever is new
  run(p) {
    if (!this.now.has(p.name)) this.now.set(p.name, { streak: 0, row: 0, tankAt: -99, houses: [], multi: null, foe: null, dirty: false });
    return this.now.get(p.name);
  }

  has(name, id) { return !!this.bank.person(name).won?.includes(id); }
  // how far somebody is with an achievement
  far(name, a) { return Math.min(a.goal, this.has(name, a.id) ? a.goal : this.bank.person(name).tally?.[a.stat] || 0); }
  count(name) { return ACHIEVEMENTS.filter(a => this.has(name, a.id)).length; }

  real(p) { return !!p && !!p.name && !p.padId?.startsWith('demo'); }

  // ---- counting: n more of a thing, a record, one more of a list of different things
  add(p, stat, n = 1) { if (this.real(p)) this.set(p, stat, (this.bank.person(p.name).tally?.[stat] || 0) + n); }
  most(p, stat, v) { if (this.real(p) && v > (this.bank.person(p.name).tally?.[stat] || 0)) this.set(p, stat, v); }
  note(p, stat, key) {
    if (!this.real(p)) return;
    const o = this.bank.person(p.name), seen = o.seen?.[stat] || [];
    if (seen.includes(key)) return;
    o.seen = { ...o.seen, [stat]: [...seen, key] };
    this.set(p, stat, seen.length + 1);
  }
  // the same, only while a game is on
  did(p, stat, n) { if (this.game.running()) this.add(p, stat, n); }
  best(p, stat, v) { if (this.game.running()) this.most(p, stat, v); }
  saw(p, stat, key) { if (this.game.running()) this.note(p, stat, key); }

  set(p, stat, v) {
    const o = this.bank.person(p.name);
    (o.tally ||= {})[stat] = v;
    this.dirty.add(p.name);
    for (const a of BY_STAT.get(stat) || []) if (v >= a.goal && !this.has(p.name, a.id)) this.win(p, a);
  }

  win(p, a) {
    const o = this.bank.person(p.name);
    o.won = [...(o.won || []), a.id];
    this.news.push({ player: p, a });
    if (a.part) this.bank.award(p.name, a.part.slot, a.part.id);
    else {
      this.bank.earn(p.name, COINS);
      this.most(p, 'rich', this.bank.coins(p.name));
    }
  }

  save() {
    for (const name of this.dirty) this.bank.save(name);
    this.dirty.clear();
  }

  update(dt) {
    if ((this.wait -= dt) > 0) return;
    this.wait = SAVE_EVERY;
    this.settle();   // (the bank's file may have come in since)
    for (const p of this.game.players) this.most(p, 'rich', this.bank.coins(p.name));
    this.save();
  }

  // ---- what happens in the game

  // a tank has driven m metres (Game.update)
  drove(t, m) {
    const p = t.player, g = this.game;
    if (!this.real(p) || !g.running() || t.housed) return;
    const heap = t.z ? 0 : g.destruction.heightAt(t.x, t.y);
    this.add(p, 'metres', m);
    if (heap > ON_RUBBLE) this.add(p, 'rubble', m);
    this.most(p, 'heap', heap);
    if (!t.z && !heap && g.snow.at(t.x, t.y) > IN_SNOW) this.add(p, 'snow', m);
  }

  // tank t is destroyed; by: the tank, monster or nothing that did it; shell: what hit it
  tankLost(t, by, shell) {
    const g = this.game, mine = this.run(t.player);
    mine.streak = 0;
    mine.dirty = true;
    const p = by?.player;
    if (!p || p === t.player || g.horde || g.mode !== 'battle' || !g.running()) return;
    mine.foe = p;
    const r = this.run(p);
    this.add(p, 'tanks');
    this.most(p, 'streak', ++r.streak);
    if (g.time - r.tankAt < QUICK) this.most(p, 'quick', 2);
    r.tankAt = g.time;
    this.most(p, 'far', Math.hypot(by.x - t.x, by.y - t.y));
    if (shell?.bounced) this.add(p, 'bounced');
    if (r.foe === t.player) {
      this.add(p, 'revenge');
      r.foe = null;
    }
    if (by.alive && by.hp === 1) this.add(p, 'last');
    this.most(p, 'score', p.score);
    this.killed(p);
  }

  // a monster is dead (coop.js, traps.js)
  monster(z, by) {
    const p = by?.player;
    if (!p || !this.game.running()) return;
    this.add(p, 'monsters');
    this.add(p, z.kind);
    if (KINDS.includes(z.kind)) this.note(p, 'zoo', z.kind);
    if (z.boss) {
      this.add(p, 'bosses');
      this.note(p, 'bosskinds', z.kind);
    }
    if (by.z > 0 && !by.key) this.add(p, 'high');   // (a tower up there is a trap with a `key`)
    if (this.game.how === 'chain') this.add(p, 'chain');
    this.killed(p);
  }

  // with one of the shop's weapons: how many so, and at once
  killed(p) {
    const g = this.game;
    if (!WEAPONS.includes(g.how)) return;
    const r = this.run(p);
    this.add(p, `by_${g.how}`);
    if (r.multi?.time !== g.time) r.multi = { time: g.time, n: 0 };
    this.most(p, 'multi', ++r.multi.n);
  }

  // a shell is gone; hit: it struck a tank or a monster. (Of a fan of shells one is enough, and only the first counts)
  shell(b) {
    const p = b.owner?.player;
    if (!p || b.counted?.done || !this.game.running()) return;
    const shot = b.counted;
    shot.left--;
    if (b.struck) {
      shot.done = true;
      this.most(p, 'row', ++this.run(p).row);
    } else if (!shot.left) this.run(p).row = 0;
  }

  // a special weapon used
  used(p, key) { if (WEAPONS.includes(key)) this.saw(p, 'arms', key); }

  // building i has come down, shot by tank `by`
  house(i, by) {
    const p = by?.player, g = this.game;
    if (!p || !g.running()) return;
    const b = g.map.buildings[i], r = this.run(p);
    this.add(p, 'houses');
    if (g.mode === 'battle' && HISTORIC.has(b.id)) this.note(p, 'historic', b.id);
    if (g.destruction.giant(i)) this.add(p, 'giant');
    r.houses = [...r.houses.filter(t => g.time - t < DOMINO), g.time];
    this.most(p, 'domino', r.houses.length);
  }

  // p has come home (Game.updateRace)
  finished(p) {
    const g = this.game, r = g.race, others = g.players.length > 1;
    this.add(p, 'finish');
    this.note(p, 'tracks', r.track.name);
    if (!this.run(p).dirty) this.add(p, 'clean');
    if (others && p.race.place === 1) this.add(p, 'wins');
    const first = g.players.find(q => q.race.place === 1);
    if (p.race.place === 2 && first && p.race.finished - first.race.finished < 1) this.add(first, 'photo');
  }

  // co-op: d metres along the route
  along(d) {
    const { players } = this.game;
    for (const p of players) {
      if (p.out) continue;
      this.most(p, 'route', d);
      if (players.length >= 3) this.most(p, 'team', d);
    }
  }

  // castle defence: n waves are behind them
  wave(n) {
    for (const p of this.game.players) {
      this.most(p, 'wave', n);
      if (n >= 2 && !this.wallHit) this.add(p, 'wall');
    }
    this.wallHit = false;
  }

  laid(p, key, tower) {
    if (!this.game.running()) return;
    if (tower) this.note(p, 'towers', key);
    else this.add(p, 'traps');
  }

  answer(name, right) {
    const p = this.game.players.find(q => q.name === name);
    if (!p) return;
    const o = this.bank.person(name);
    o.rightRow = right ? (o.rightRow || 0) + 1 : 0;
    this.dirty.add(name);
    if (!right) return;
    this.add(p, 'right');
    this.most(p, 'rightrow', o.rightRow);
  }
}

// every prize exists, every id is there once: said at load, where the browser test sees it
if (ACHIEVEMENTS.length !== 100 || new Set(ACHIEVEMENTS.map(a => a.id)).size !== 100) console.error(`achievements: ${ACHIEVEMENTS.length}`);
for (const s of SLOTS) for (const p of s.parts) if (p.award && !wonWith(s.key, p.id)) console.error(`no achievement gives ${s.key}:${p.id}`);
for (const k of WEAPONS) if (!ITEMS[k]) console.error(`no such weapon: ${k}`);
