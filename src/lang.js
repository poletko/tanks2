// What the game says to one player in their own language: their questions' card, the shop, and the notes on their chip and tank.
// Slovenian unless the player's question file says otherwise (`jezik: cs`, questions.js). What everyone shares (help, banners,
// the mechanic's menu) stays Slovenian.
import { langOf } from './questions.js';
import { btn, YES } from './keytext.js';

const TEXT = {
  sl: {
    right: ['Pravilno! Bravo!', 'Odlično!', 'Pravilno, kar tako naprej!'],
    wrong: left => `Ni pravilno. Še ${left} poskus${left === 2 ? 'a' : ''}.`,
    choiceWas: a => `Pravilno je: ${a}. Poskusi še to vprašanje.`,
    numberWas: a => `Pravilno je ${a}. Poskusi še to nalogo.`,
    bought: item => `Kupljeno: ${item}`,
    poor: 'Premalo cekinov.',
    question: 'Vprašanje', of: 'od', extra: 'Dodatno vprašanje', shop: 'Trgovina',
    unplugged: 'Kontroler ni povezan.',
    finished: 'Končano! Počakaj ostale.',
    buyOr: 'Kupi kaj ali reši še eno vprašanje za več cekinov.',
    more: 'ŠE ENO VPRAŠANJE', done: 'NAPREJ ▶', have: 'imaš',
    opensAfter: n => `Trgovina se odpre po ${n} pravilnih odgovorih.`,
    spend: 'Cekine porabiš v trgovini z orožjem, pri mehaniku ali na gradu.',
    get back() { return `${btn('b')}: nazaj v trgovino`; },
    break: 'ODMOR', breakAll: 'ODMOR ZA VPRAŠANJA',
    help: (choice, wheels) => [choice && 'Gor / dol: izberi odgovor', wheels && 'gor / dol: števka · levo / desno: mesto',
      `<b>${YES()}</b>: potrdi`, `tipkovnica: ${wheels ? 'številke, Backspace' : '1, 2, 3'} in Enter`],
  },
  cs: {
    right: ['Správně! Bravo!', 'Výborně!', 'Správně, jen tak dál!'],
    wrong: left => `To není správně. ${left === 1 ? 'Zbývá 1 pokus' : `Zbývají ${left} pokusy`}.`,
    choiceWas: a => `Správně je: ${a}. Zkus ještě tuto otázku.`,
    numberWas: a => `Správně je ${a}. Zkus ještě tuto úlohu.`,
    bought: item => `Koupeno: ${item}`,
    poor: 'Málo mincí.',
    question: 'Otázka', of: 'z', extra: 'Další otázka', shop: 'Obchod',
    unplugged: 'Ovladač není připojen.',
    finished: 'Hotovo! Počkej na ostatní.',
    buyOr: 'Něco si kup, nebo vyřeš další otázku a získej víc mincí.',
    more: 'JEŠTĚ JEDNA OTÁZKA', done: 'POKRAČOVAT ▶', have: 'máš',
    opensAfter: n => `Obchod se otevře po ${n} správných odpovědích.`,
    spend: 'Mince utratíš v obchodě se zbraněmi, u mechanika nebo na hradě.',
    get back() { return `${btn('b')}: zpět do obchodu`; },
    break: 'PŘESTÁVKA', breakAll: 'PŘESTÁVKA S OTÁZKAMI',
    help: (choice, wheels) => [choice && 'Nahoru / dolů: vyber odpověď', wheels && 'nahoru / dolů: číslice · vlevo / vpravo: místo',
      `<b>${YES()}</b>: potvrdit`, `klávesnice: ${wheels ? 'číslice, Backspace' : '1, 2, 3'} a Enter`],
  },
};

// the shop's items (bank.js): key -> [label, desc]
const ITEMS_CS = {
  raketa: ['RAKETA', 'rychlá, vybuchne'], mina: ['MINA', 'za tebou, vybuchne za 10 s'], minomet: ['MINOMET', 'drž pro dálku, přes domy'],
  tesla: ['TESLA', 'blesk skáče dál'], laser: ['LASER', 'paprsek skrz všechno'], plamen: ['PLAMENOMET', 'oheň 2,5 s, otáčej hlavní'],
  turbo: ['TURBO', 'rychlost na 3 s'], shield: ['ŠTÍT', '5 s bez poškození'], triple: ['TROJITÁ STŘELA', '3 výstřely po 3'],
  repair: ['OPRAVA', 'plné zdraví'], top: ['AUTOMATICKÉ DĚLO', 'samo střílí na příšery'], strelovod: ['TESLOVA VĚŽ', 'blesk skáče po příšerách'],
  ogenj: ['OHNIVÁ VĚŽ', 'pálí všechny příšery kolem'], mozar: ['MINOMETNÁ VĚŽ', 'granáty na skupiny příšer'],
  led: ['LEDOVÁ VĚŽ', 'zpomaluje a mrazí příšery'], ledmina: ['LEDOVÁ MINA', 'zmrazí příšery kolem'], past: ['PAST NA MEDVĚDY', 'chytí a drží příšeru'],
  letalo: ['LETADLO', '15 s letu, 3 bomby a kulomety'], teleport: ['TELEPORT', 'drž pro dálku, pusť pro skok'],
  jama: ['JÁMA', 'zombie do ní padají'], zica: ['OSTNATÝ DRÁT', 'zpomalí a zraní'],
};

// notes to a player (`p.label`), written in Slovenian all over the game: longer ones first, as some hold others
const NOTES_CS = [
  ['LETALO', 'LETADLO'], ['KOMAR!', 'KOMÁR!'], ['KAČA!', 'HAD!'], ['UMAZAN!', 'ŠPINAVÝ!'],
  ['MINOMETNI STOLP', 'MINOMETNÁ VĚŽ'], ['AVTOMATSKI TOP', 'AUTOMATICKÉ DĚLO'], ['NAJBLIŽJE SREDINI!', 'NEJBLÍŽ STŘEDU!'], ['ZGREŠENA VRATA!', 'MINUTÁ BRÁNA!'],
  ['NAZAJ NA VRATA!', 'ZPĚT K BRÁNĚ!'], ['OGNJENI STOLP', 'OHNIVÁ VĚŽ'], ['MEDVEDJA PAST', 'PAST NA MEDVĚDY'], ['LEDENI STOLP', 'LEDOVÁ VĚŽ'],
  ['TESLA STOLP', 'TESLOVA VĚŽ'], ['LEDENA MINA', 'LEDOVÁ MINA'], ['BODEČA ŽICA', 'OSTNATÝ DRÁT'], ['TROJNI STREL', 'TROJITÁ STŘELA'], ['MIMO OBROČA!', 'MIMO KRUH!'],
  ['OD SREDINE', 'OD STŘEDU'], ['V SREDINO!', 'DO STŘEDU!'], ['PLAMENOMET', 'PLAMENOMET'], ['POPRAVILO', 'OPRAVA'], ['NABOJI', 'NÁBOJE'],
  ['OBROČ', 'KRUH'], ['GORIŠ!', 'HOŘÍŠ!'], ['UJET!', 'CHYCEN!'], ['ŠČIT', 'ŠTÍT'], ['JAMA', 'JÁMA'],
];

export const textFor = name => TEXT[langOf(name)] || TEXT.sl;
// everyone's: their language when they all share one
export const textForAll = names => {
  const langs = new Set(names.map(langOf));
  return TEXT[langs.size === 1 ? [...langs][0] : 'sl'] || TEXT.sl;
};
export const itemFor = (name, key, item) => {
  const cs = langOf(name) === 'cs' && ITEMS_CS[key];
  return cs ? { ...item, label: cs[0], desc: cs[1] } : item;
};
export function noteFor(name, text) {
  if (langOf(name) !== 'cs') return text;
  const rx = new RegExp(NOTES_CS.map(([a]) => a).join('|'), 'g'), to = new Map(NOTES_CS);
  return String(text).replace(rx, a => to.get(a));
}
