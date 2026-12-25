// Each player's questions for the break (quiz.js), from a plain text file of their own: vprasanja/<name>.txt
// (klara.txt, ziga.txt...: the name in lower case without accents), meant to be edited by hand. A file:
//
//   # a comment
//   naslov: Angleščina                     the subject's name on the player's card
//   vključi: sklopi/anglescina-5.txt       all the questions of another file (a path from vprasanja/)
//   jezik: cs                              what the game tells this player is in Czech (lang.js); without it Slovenian
//   računi do 30                           2nd grade sums made up by the game, within 30 (20-99)
//
//   Kaj pomeni »Thank you«?                a question: its text (over several lines if need be),
//   + Hvala                                the right answer after +,
//   - Prosim                               1-3 wrong ones after -; shown in a random order
//   - Oprosti
//
//   Koliko je 7 + 5?                       or a number to dial in on the wheels (0-99), a unit after it
//   = 12
//
// Questions are separated by an empty line. One that doesn't follow the rules is left out, with a warning in the
// browser's console naming its file and line. A player without a file of their own (or an empty one) gets sums.
// Each player's questions go round in a shuffled deck of their own, so none comes again before all have been asked.
import { fetchRetry } from './load.js';

export const DIR = 'vprasanja/';
const MATH_WEIGHT = 20;   // the sums count as this many cards in a deck mixing them with questions
const MAX_FILES = 20;     // files one player's questions may come from (a guard against include loops)

const sets = new Map();   // player name -> { title, cards, math, errors }
const decks = new Map();  // player name -> the cards still to come

const shuffle = a => {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};

// a player's file: Žiga -> ziga.txt
export const fileOf = name => name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase() + '.txt';

// one file's text -> { title, cards, includes, math, errors }; a card is { text, right, wrong } or { text, answer, unit }
export function parse(text, file = '') {
  const out = { title: '', lang: '', cards: [], includes: [], math: 0, errors: [] };
  let q = null;
  const close = () => {
    if (!q) return;
    const ok = !q.bad && (q.answer != null ? !q.right.length && !q.wrong.length
      : q.right.length === 1 && q.wrong.length >= 1 && q.wrong.length <= 3);
    if (ok) out.cards.push(q.answer != null ? { text: q.text, answer: q.answer, unit: q.unit } : { text: q.text, right: q.right[0], wrong: q.wrong });
    else out.errors.push(`${file}, vrstica ${q.line}: ${q.text}`);
    q = null;
  };
  text.split(/\r?\n/).forEach((raw, i) => {
    const line = raw.trim();
    let m;
    if (!line) return close();
    if (line.startsWith('#')) return;
    if (!q && (m = /^naslov\s*:\s*(.*)$/i.exec(line))) return void (out.title = m[1]);
    if (!q && (m = /^jezik\s*:\s*(\w+)$/i.exec(line))) return void (out.lang = m[1].toLowerCase());
    if (!q && (m = /^vklju[cč]i\s*:\s*(.+)$/i.exec(line))) return void out.includes.push(m[1].trim());
    if (!q && (m = /^ra[cč]uni\s+do\s+(\d+)$/i.exec(line))) return void (out.math = Math.max(20, Math.min(99, +m[1])));
    if (q && (m = /^([+\-=])\s*(.*)$/.exec(line))) {
      if (m[1] === '+') q.right.push(m[2]);
      else if (m[1] === '-') q.wrong.push(m[2]);
      else {
        const n = /^(\d+)\s*(.*)$/.exec(m[2]);
        if (n && +n[1] <= 99 && q.answer == null) [q.answer, q.unit] = [+n[1], n[2]];
        else q.bad = true;
      }
      return;
    }
    if (q && (q.right.length || q.wrong.length || q.answer != null)) close();   // no empty line before the next one
    if (q) q.text += ' ' + line;
    else q = { text: line, right: [], wrong: [], answer: null, unit: '', line: i + 1 };
  });
  close();
  return out;
}

async function read(path) {
  const res = await fetchRetry(DIR + path, { cache: 'no-cache' });   // edits show at the next reload
  if (!res.ok) throw new Error(`${DIR}${path}: ${res.status}`);
  return res.text();
}

// a file with everything it includes
async function loadSet(path, seen) {
  seen.add(path);
  const set = parse(await read(path), path);
  for (const inc of set.includes) {
    if (seen.has(inc) || seen.size >= MAX_FILES) continue;
    try {
      const s = await loadSet(inc, seen);
      set.title = set.title || s.title;
      set.lang = set.lang || s.lang;
      set.math = set.math || s.math;
      set.cards.push(...s.cards);
      set.errors.push(...s.errors);
    } catch (e) {
      set.errors.push(`${path}: ${e.message}`);
    }
  }
  return set;
}

// load every player's file (Game.start); a missing one leaves that player with sums
export async function loadQuestions(names) {
  await Promise.all(names.map(async name => {
    try {
      setQuestions(name, await loadSet(fileOf(name), new Set()));
    } catch (e) {
      console.warn(`Vprašanja za ${name}: ${e.message}; dobi račune.`);
    }
  }));
}

export function setQuestions(name, set) {
  sets.set(name, set);
  decks.delete(name);
  for (const e of set.errors) console.warn(`Vprašanje izpuščeno (${name}): ${e}`);
}

export const questionsOf = name => sets.get(name);
export const langOf = name => sets.get(name)?.lang || 'sl';

// the subject's name for a player's card
export function titleOf(name) {
  const set = sets.get(name);
  return set?.title || (!set?.cards.length ? 'Matematika' : '');
}

// the next question for a player: { text, options (null: a number on the wheels), answer, unit }
// makeMath(max): a made-up sum within max
export function nextQuestion(name, makeMath) {
  const set = sets.get(name);
  if (!set || (!set.cards.length && !set.math)) return { ...makeMath(30), options: null };
  let deck = decks.get(name);
  if (!deck || !deck.length) {
    deck = shuffle([...set.cards, ...Array(set.math ? MATH_WEIGHT : 0).fill(null)]);
    decks.set(name, deck);
  }
  const c = deck.pop();
  if (!c) return { ...makeMath(set.math), options: null };
  if (c.answer != null) return { text: c.text, answer: c.answer, unit: c.unit, options: null };
  const options = shuffle([c.right, ...c.wrong]);
  return { text: c.text, options, answer: options.indexOf(c.right), unit: '' };
}
