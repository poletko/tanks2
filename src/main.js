import { itemFor, noteFor } from './lang.js';
import { Game, PLAYER_COLORS, AMMO_MAX, CATCHUP } from './game.js';
import { formatTime } from './race.js';
import { LIVES } from './townwall.js';
import { QuizView } from './quiz.js';
import { Workshop } from './workshop.js';
import { textColor } from './parts.js';
import { ITEMS } from './bank.js';
import { iconURL } from './icons.js';
import { sound } from './audio.js';
import { Help, MODE_TEXT, BOSS_TEXT } from './help.js';
import { MAP, MAPS } from './maps.js';

const $ = sel => document.querySelector(sel);
const showFps = new URLSearchParams(location.search).has('fps');

const BANNER_TIME = 2800;   // ms the new mode's name stays up
const JOIN_BIG = 'Pritisni <b>A</b> na kontrolerju, <b>preslednico</b> (WASD) ali <b>desni Ctrl</b> (puščice)';
// 1 krog, 2 kroga, 3 krogi, 5 krogov
const laps = n => `${n} ${n % 100 === 1 ? 'krog' : n % 100 === 2 ? 'kroga' : n % 100 === 3 || n % 100 === 4 ? 'krogi' : 'krogov'}`;
const JOIN_SMALL = 'Pridruži se: A na kontrolerju · preslednica · desni Ctrl';
const CHANGE = 'X, F ali /: zamenjaj igralca · B, X na tipkovnici ali Delete: izstopi';
const CHANGE_CASTLE = CHANGE.replace('X, F ali /', 'R3, C ali End');   // X lays mines there

class Hud {
  constructor() {
    this.bar = $('#players');
    this.prompt = $('#prompt');
    this.fps = $('#fps');
    this.map = $('#minimap');
    this.lastBar = '';
    this.lastPrompt = '';
    this.mapTrack = null;
    this.quiz = new QuizView($('#quiz'));
    this.soundHint = $('#soundhint');
    this.modes = $('#modes');
    this.banner = $('#modebanner');
    this.lastMode = null;
  }

  // which mode is on: the switcher at the left (under the minimap), and a banner for a moment after a switch
  showMode(game) {
    const run = game.running(), key = game.mode + run + game.snow.on;
    const top = this.map.hidden ? '' : `${this.map.offsetTop + this.map.offsetHeight + 8}px`;
    if (this.modes.style.top !== top) this.modes.style.top = top;
    if (key === this.lastKey) return;
    this.lastKey = key;
    this.modes.className = run ? 'running' : '';
    document.body.dataset.mode = game.mode;
    this.modes.innerHTML = Object.entries(MODE_TEXT).map(([m, t]) =>
      `<button data-mode="${m}" class="${m === game.mode ? 'on' : ''}" style="--m:${t.color}">${t.icon} ${t.name}</button>`).join('');
    for (const b of this.modes.children) {
      b.addEventListener('click', () => { if (!game.running() && !game.quiz) game.setMode(b.dataset.mode); });
    }
    const other = Object.values(MAPS).find(m => m !== MAP), map = document.createElement('button');
    map.className = 'map';
    map.title = 'Drug zemljevid (P ali L3)';
    map.innerHTML = `🗺️ ${MAP.icon} ${MAP.name} → ${other.icon} ${other.name}`;
    map.addEventListener('click', () => { map.blur(); game.nextMap(true); });
    this.modes.append(map);
    const snow = document.createElement('button');
    snow.className = 'map';
    snow.title = 'Sneženje (N)';
    snow.innerHTML = `❄️ SNEG: ${game.snow.on ? 'DA' : 'NE'}`;
    snow.addEventListener('click', () => { snow.blur(); game.snow.toggle(); });
    this.modes.append(snow);
    if (this.lastMode && this.lastMode !== game.mode && game.players.length) {   // with no players the prompt says it
      const t = MODE_TEXT[game.mode];
      this.banner.style.setProperty('--m', t.color);
      this.banner.innerHTML = `<b>${t.icon} ${t.name}</b>${t.goal}`;
      this.banner.className = '';
      clearTimeout(this.bannerTimer);
      this.bannerTimer = setTimeout(() => { this.banner.className = 'off'; }, BANNER_TIME);
    }
    if (run) this.banner.className = 'off';
    this.lastMode = game.mode;
  }

  // castle defence: a banner when a wave's boss arrives
  showBoss(game) {
    const news = game.mode === 'castle' && game.castle.bossNews;
    if (!news || news === this.lastBoss) return;
    this.lastBoss = news;
    if (game.time - news.time > 1) return;
    const t = BOSS_TEXT[news.kind];
    this.banner.style.setProperty('--m', '#ffc23a');
    this.banner.innerHTML = `<b>👑 ${t.icon} ${t.name}</b>${t.tip}`;
    this.banner.className = '';
    clearTimeout(this.bannerTimer);
    this.bannerTimer = setTimeout(() => { this.banner.className = 'off'; }, BANNER_TIME);
  }

  update(game) {
    this.showBoss(game);
    const race = game.mode === 'race' ? game.race : null;
    const players = race ? [...game.players].sort((a, b) => a.race.position - b.race.position) : game.players;
    const bar = players.map(p => {
      const t = p.tank, alive = t && t.alive;
      const hp = alive ? '●'.repeat(t.hp) + '○'.repeat(Math.max(0, t.maxHp - t.hp))
        : p.out ? 'izpadel' : `${Math.ceil(Math.max(0, p.respawn))} s`;
      const [r, g, b] = textColor(p.color);
      // shells left, and the one coming back filling up
      const ammo = alive ? `<span class="ammo">${'▮'.repeat(t.ammo)}${'▯'.repeat(AMMO_MAX - t.ammo)}</span>` : '';
      // coins, and the selected special item with how many are left
      const key = game.weapons.selected(p), n = key ? game.weapons.count(p, key) : 0;
      const extra = `<span class="coins">🪙${game.bank.coins(p.name)}</span>` +
                    (key ? `<span class="item"><img src="${iconURL(key)}" alt="">${itemFor(p.name, key, ITEMS[key]).label}${n > 1 ? ' ×' + n : ''}</span>` : '');
      let info = `<span class="score">${p.score}</span><span class="hp">${hp}</span>${ammo}${extra}`;
      if (game.horde && p.label && game.time - p.label.time < 2.5) info += `<span class="pickup">${noteFor(p.name, p.label.text)}</span>`;
      if (race) {
        const pr = p.race, lap = Math.min(race.laps, Math.max(1, pr.lap + 1));
        const where = pr.finished != null ? `cilj ${formatTime(pr.finished)}` : `krog ${lap}/${race.laps}`;
        info = `<span class="score">${pr.position}.</span><span class="lap">${where}</span>${ammo}` +
               (pr.best != null ? `<span class="hp">${formatTime(pr.best)}</span>` : '') +
               (alive && t.hp < t.maxHp ? `<span class="hp">${hp}</span>` : '') +   // burnt or shot
               (p.boost > 0.05 ? `<span class="boost">+${Math.round((CATCHUP - 1) * p.boost * 20) * 5} %</span>` : '') + extra;
        if (p.label && game.time - p.label.time < 2.5) info += `<span class="pickup">${noteFor(p.name, p.label.text)}</span>`;
      }
      return `<div class="chip" style="--c:rgb(${r},${g},${b})"><span class="dot"></span><b>${p.name}</b>${info}</div>`;
    }).join('');
    if (bar !== this.lastBar) {
      this.bar.innerHTML = bar;
      this.lastBar = bar;
    }
    let prompt = '', big = !game.players.length;
    const free = game.players.length < PLAYER_COLORS.length;
    if (game.mode === 'coop') {
      ({ prompt, big } = this.coopPrompt(game, free));
    } else if (game.mode === 'castle') {
      ({ prompt, big } = this.castlePrompt(game, free));
    } else if (!race) {
      if (!game.players.length) prompt = `<div class="title">${MAP.title}</div>${JOIN_BIG}<div class="hint">Y ali Tab: dirka po mestu, nato zombiji · P ali L3: drug zemljevid · H ali ?: navodila</div>`;
      else if (game.running()) {
        prompt = 'X, F ali /: kupljeno orožje · LB, R ali desni Shift: naslednje · Back, M ali L: tvoja trgovina' +
                 '<br>' + (game.garage.ok ? '🔧 Mehanik: v cerkvi na Prešernovem trgu (ključ na tleh pred vrati) · ' : '') +
                 '<b>Start</b> ali <b>Enter</b>: ustavi (nato lahko igralci vstopijo ali se zamenjajo)';
      } else if (game.time - (game.tooSoon ?? -9) < 2.5) {   // someone tried to fire
        big = true;
        prompt = '<div class="title">Bitka se še ni začela</div><div class="hint">Pritisni <b>Start</b> ali <b>Enter</b>, potem lahko streljaš.</div>';
      } else {
        prompt = '<b>BITKA</b> · <b>Start</b> ali <b>Enter</b>: začni · Y ali Tab: dirka' +
                 `<br>${CHANGE}` + (free ? ` · ${JOIN_SMALL}` : '');
      }
    } else {
      const tr = race.track, head = `Proga ${tr.number}/${race.tracks.length}: <b>${tr.name}</b>`;
      if (race.state === 'lobby') {
        const km = (tr.length / 1000).toFixed(2).replace('.', ',') + ' km · ' + laps(race.laps);
        prompt = game.players.length
          ? `${head} · ${km}<br>LB/RB ali 1–0: proga · <b>Start</b> ali <b>Enter</b>: začni · Y ali Tab: zombiji` +
            `<br>${CHANGE}` +
            (free ? ` · ${JOIN_SMALL}` : '')
          : `<div class="title">DIRKA</div>${head}<br>${km}<div class="hint">LB/RB ali 1–0: proga · Y ali Tab: zombiji</div>` +
            `<div class="hint">${JOIN_BIG}</div>`;
      } else if (race.state === 'countdown') {
        big = true;
        prompt = `<div class="count">${Math.ceil(race.timer)}</div>`;
      } else if (race.state === 'racing') {
        prompt = race.clock < 1 ? '<div class="count">START!</div>' : `${head} · ${formatTime(race.clock)}` +
                 (race.finishTimer != null ? ` · do konca ${Math.ceil(Math.max(0, race.finishTimer))} s` : '') +
                 ' · <b>Start</b> ali <b>Enter</b>: prekini';
        big = race.clock < 1;
      } else {
        big = true;
        const rows = [...game.players].filter(p => p.race.finished != null)
          .sort((a, b) => a.race.finished - b.race.finished)
          .map((p, k) => `<div class="row">${k + 1}. ${p.name} · ${formatTime(p.race.finished)}` +
                         ` · najboljši krog ${formatTime(p.race.best)}</div>`).join('');
        prompt = `<div class="title">CILJ</div>${rows || 'Nihče ni prišel do cilja.'}` +
                 '<div class="hint"><b>Start</b> ali <b>Enter</b>: nova dirka · LB/RB: druga proga · Y ali Tab: zombiji</div>';
      }
    }
    if (!game.input.gamepadsAvailable && big) prompt += '<div class="warn">Kontrolerji delujejo le prek https ali localhost.</div>';
    if (prompt !== this.lastPrompt) {
      this.prompt.innerHTML = prompt;
      this.prompt.className = big ? 'big' : 'small';
      this.lastPrompt = prompt;
    }
    this.drawMinimap(game, race);
    this.showMode(game);
    this.soundHint.hidden = sound.ready() || !game.players.length;
    this.drawDesks(game);
    this.quiz.update(game.quiz, game.bank, p => game.livePad(p), game.time);
    if (showFps && game.profile) {
      const pr = game.profile;
      this.fps.textContent = `${game.fps.toFixed(0)} FPS · najdaljša sličica ${pr.gap.toFixed(0)} ms · ` +
                             `posodobitev ${pr.upd.toFixed(1)} ms · izris ${pr.ren.toFixed(1)} ms`;
    }
  }

  // battle and castle defence: each player's questions and shop in their own corner, out of the others' way; closed, a small tab
  // there says how to open it. Nobody stops while it is open (Game.toggleDesk)
  drawDesks(game) {
    const blink = Math.floor(game.time * 3) % 2 === 0;
    const html = game.players.map((p, k) => {
      const pad = game.livePad(p);
      if (!pad || p.padId.startsWith('demo') || !(game.shopOpen() || p.desk instanceof Workshop)) return '';
      const kb = pad.kind !== 'pad', key = pad.kind === 'kb1' ? 'M' : pad.kind === 'kb2' ? 'L' : 'Back';
      if (!p.desk) return `<div class="desk tab d${k}">🛒 ${p.name} · 🪙 ${game.bank.coins(p.name)} · <b>${key}</b>: trgovina</div>`;
      if (p.desk instanceof Workshop) {
        const card = s => this.quiz.card(s, true, game.bank, q => game.livePad(q), blink);
        const how = p.desk.mixing ? (kb ? '<b>1–6</b>: manj ali več barve (drži) · <b>Enter</b>: prebarvaj · Esc: nazaj' : '<b>D-križ</b>: gor / dol barva, levo / desno manj ali več (drži) · <b>A</b>: prebarvaj · <b>B</b>: nazaj')
          : p.desk.quiz ? (kb ? 'številke in Enter: odgovor · Esc: nazaj' : '<b>D-križ</b>, <b>A</b>: odgovor · <b>B</b>: nazaj')
          : kb ? '<b>1–9</b>: del, še enkrat: naslednji · <b>Enter</b>: kupi ali namesti · <b>0</b>, Enter: vprašanje · Esc: zapri'
            : '<b>D-križ</b>: gor / dol del, levo / desno izbira · <b>A</b>: kupi ali namesti · <b>B</b>: zapri';
        return `<div class="desk d${k}">${p.desk.html(card, k, kb)}<div class="deskhint">${how}</div></div>`;
      }
      const hint = kb ? `številke: odgovor ali nakup · Enter: potrdi ali še eno vprašanje · <b>${key}</b> ali Esc: zapri`
        : '<b>D-križ</b>: izbira · <b>A</b>: potrdi · <b>B</b> ali <b>Back</b>: zapri · tank vozi in strelja (RT) naprej';
      return `<div class="desk d${k}">${this.quiz.card(p.desk.slots[0], true, game.bank, q => game.livePad(q), blink)}<div class="deskhint">${hint}</div></div>`;
    }).join('');
    if (html === this.lastDesks) return;
    this.lastDesks = html;
    $('#desks').innerHTML = html;
  }

  castlePrompt(game, free) {
    const c = game.castle, pct = Math.ceil(c.strength * 100);
    const bar = `<div class="walls">Obzidje ${c.walls.map(h => `<i style="--k:${Math.round(h / 25 * 100)}%"></i>`).join('')} ${pct} %</div>`;
    const shop = 'Back, M ali L: vprašanja in trgovina';
    const town = MAP.defence === 'wall', name = town ? 'OBRAMBA OBZIDJA' : 'OBRAMBA GRADU';
    const lives = town ? ` · Mesto ${'❤️'.repeat(c.lives)}${'🖤'.repeat(LIVES - c.lives)}` : '';
    if (c.state === 'lobby') {
      return { big: !game.players.length, prompt: game.players.length
        ? `<b>${name}</b> · <b>Start</b> ali <b>Enter</b>: začni · Y ali Tab: bitka<br>${CHANGE_CASTLE}` + (free ? ` · ${JOIN_SMALL}` : '') +
          '<br>Z dvigalom (rumena ploščad) se pelješ na obzidje in nazaj.'
        : `<div class="title">${name}</div>${town ? 'Branite piransko obzidje. Če pade, pošasti stečejo na Tartinijev trg!' : 'Branite Ljubljanski grad pred valovi pošasti.'}<div class="hint">${JOIN_BIG}</div>` +
          '<div class="hint">Y ali Tab: bitka</div>' };
    }
    if (c.state === 'prepare') {
      const next = BOSS_TEXT[c.bossOf(c.wave)];
      return { big: false, prompt: `<b>PRIPRAVA na ${c.wave}. val: ${Math.ceil(Math.max(0, c.timer))} s</b> · šef: ${next.icon} ${next.name} · nastavi mine in pasti (X, F ali /; naslednja: LB, R ali desni Shift) ${town ? 'pred obzidjem' : 'okoli gradu'}, nato z dvigalom na obzidje${lives}` +
        `<br>${shop} · <b>Start</b> ali <b>Enter</b>: val takoj${bar}` };
    }
    if (c.state === 'wave') {
      const b = c.boss, bt = b && BOSS_TEXT[b.kind];
      const boss = b ? ` · 👑 ${bt.icon} ${bt.name} <span class="bosshp">${'█'.repeat(Math.ceil(Math.max(0, b.hp) / b.maxHp * 10))}${'░'.repeat(10 - Math.ceil(Math.max(0, b.hp) / b.maxHp * 10))}</span>` : '';
      return { big: false, prompt: `<b>${c.wave}. VAL</b>${boss} · še ${c.zombies.length + c.queue.length} pošasti${lives} · ${shop} · <b>Start</b> ali <b>Enter</b>: prekini${bar}` };
    }
    const rows = [...game.players].sort((a, b) => b.score - a.score).map(p => `<div class="row">${p.name} · ${p.score}</div>`).join('');
    return { big: true, prompt: `<div class="title">${town ? (c.lives > 0 ? 'KONEC' : 'MESTO JE PADLO') : c.strength > 0 ? 'KONEC' : 'GRAD JE PADEL'}</div>` +
      `${town ? (c.lives > 0 ? 'Vsi tanki so uničeni.' : 'Pošasti so zavzele Tartinijev trg.') : c.strength > 0 ? 'Vsi tanki so uničeni.' : 'Obzidje je v ruševinah.'} Prišli ste do ${c.wave}. vala in ustavili pošasti: ${c.kills}.${rows}` +
      '<div class="hint"><b>Start</b> ali <b>Enter</b>: znova · Y ali Tab: bitka</div>' };
  }

  coopPrompt(game, free) {
    const c = game.coop, tr = game.race.track, route = `Pot ${tr.number}/${game.race.tracks.length}: <b>${tr.name}</b>`;
    const metres = `${Math.round(c.d)} m · ${c.kills} ${c.kills === 1 ? 'zombi' : c.kills === 2 ? 'zombija' : c.kills === 3 || c.kills === 4 ? 'zombiji' : 'zombijev'}`;
    if (c.state === 'lobby') {
      return { big: !game.players.length, prompt: game.players.length
        ? `<b>ZOMBIJI</b> · ${route}<br><b>Start</b> ali <b>Enter</b>: začni · LB/RB ali 1–0: pot · Y ali Tab: obramba gradu<br>${CHANGE}` +
          (free ? ` · ${JOIN_SMALL}` : '')
        : `<div class="title">ZOMBIJI</div>Skupaj proti zombijem. Kamera vas vodi po mestu: ne zaostanite!` +
          `<div class="hint">${route} · LB/RB ali 1–0: pot · Y ali Tab: obramba gradu</div><div class="hint">${JOIN_BIG}</div>` };
    }
    if (c.state === 'play') return { big: false, prompt: `${route} · ${metres}` + ' · <b>Start</b> ali <b>Enter</b>: prekini' };
    const rows = [...game.players].sort((a, b) => b.score - a.score)
      .map(p => `<div class="row">${p.name} · ${p.score}</div>`).join('');
    const k = c.kills % 100, stopped = `${c.kills} ${k === 1 || k === 2 ? 'zombija' : k === 3 || k === 4 ? 'zombije' : 'zombijev'}`;
    return { big: true, prompt: `<div class="title">KONEC</div>Prišli ste ${Math.round(c.d)} m daleč in ` +
      `ustavili ${stopped}.${rows}` +
      '<div class="hint"><b>Start</b> ali <b>Enter</b>: znova · LB/RB: druga pot · Y ali Tab: obramba gradu</div>' };
  }

  // the track (or co-op route) and every tank on it, top left; zombies too
  drawMinimap(game, race) {
    const c = this.map;
    const coop = game.mode === 'coop';
    c.hidden = !race && !coop;
    if (!race && !coop) return;
    race = race || game.race;
    const tr = race.track, size = 170, dpr = Math.min(2, devicePixelRatio || 1);
    if (this.mapTrack !== tr) {
      this.mapTrack = tr;
      c.width = c.height = size * dpr;
      c.style.width = c.style.height = size + 'px';
      const xs = tr.pts.map(p => p[0]), ys = tr.pts.map(p => p[1]);
      const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
      const k = (size - 24) / Math.max(x1 - x0, y1 - y0);
      const ox = (size - (x1 - x0) * k) / 2, oy = (size - (y1 - y0) * k) / 2;
      this.mapXY = (x, y) => [(ox + (x - x0) * k) * dpr, (size - oy - (y - y0) * k) * dpr];
    }
    const g = c.getContext('2d'), P = this.mapXY;
    g.clearRect(0, 0, c.width, c.height);
    g.lineJoin = 'round';
    g.beginPath();
    tr.pts.forEach(([x, y], i) => (i ? g.lineTo(...P(x, y)) : g.moveTo(...P(x, y))));
    g.closePath();
    g.strokeStyle = 'rgba(244, 241, 232, 0.85)';
    g.lineWidth = 3 * dpr;
    g.stroke();
    const [sx, sy] = P(...tr.pts[0]);
    g.fillStyle = '#fff';
    g.fillRect(sx - 4 * dpr, sy - 4 * dpr, 8 * dpr, 8 * dpr);
    if (coop) {
      const dot = { zombie: ['#9fd07a', 3], bunny: ['#ffffff', 3], sheep: ['#ffd9e0', 6], dino: ['#6fdc3c', 8], worm: ['#c89a6a', 5], spider: ['#ff8a2a', 6], alien: ['#c86bff', 7],
                    hermit: ['#f4f0e0', 5], santa: ['#ff2a2a', 7] };
      for (const z of game.coop.zombies) {
        if (z.under) continue;   // a worm under the ground doesn't show
        const [x, y] = P(z.x, z.y), [color, size] = dot[z.kind];
        g.fillStyle = color;
        g.fillRect(x - size / 2 * dpr, y - size / 2 * dpr, size * dpr, size * dpr);
      }
      const [x0, y0, x1, y1] = game.coop.bounds(), [ax, ay] = P(x0, y1), [bx, by] = P(x1, y0);
      g.strokeStyle = 'rgba(255, 230, 120, 0.9)';
      g.lineWidth = 1.5 * dpr;
      g.strokeRect(ax, ay, bx - ax, by - ay);
    }
    for (const p of game.players) {
      if (!p.tank || !p.tank.alive) continue;
      const [x, y] = P(p.tank.x, p.tank.y);
      g.beginPath();
      g.arc(x, y, 5 * dpr, 0, Math.PI * 2);
      g.fillStyle = `rgb(${p.color.join(',')})`;
      g.fill();
      g.lineWidth = 1.5 * dpr;
      g.strokeStyle = '#000';
      g.stroke();
    }
  }
}

function setupFullscreen() {
  const btn = $('#fullscreen');
  const el = document.documentElement;
  const request = el.requestFullscreen || el.webkitRequestFullscreen;
  if (!request) {   // iPhone Safari: use "Add to Home Screen" instead
    btn.remove();
    return;
  }
  btn.addEventListener('click', () => {
    if (document.fullscreenElement || document.webkitFullscreenElement) {
      (document.exitFullscreen || document.webkitExitFullscreen).call(document);
    } else {
      request.call(el);
    }
  });
}

// no pinch-zoom, double-tap zoom or page scrolling on touch screens
for (const ev of ['gesturestart', 'touchmove', 'dblclick']) {
  document.addEventListener(ev, e => {
    if (!e.target.closest?.('#help') || ev !== 'touchmove') e.preventDefault();   // the help scrolls
  }, { passive: false });
}

setupFullscreen();
$('#loading').textContent = MAP.loading;
document.title = MAP.title[0] + MAP.title.slice(1).toLowerCase();
const game = new Game($('#view'), new Hud());
new Help($('#help'), $('#helpbtn'), game);
game.start().then(() => {
  $('#loading').remove();
  $('#credit').textContent = game.map.attribution;
}).catch(err => {
  $('#loading').textContent = 'Napaka pri nalaganju: ' + err.message;
  console.error('start failed', err?.stack || err?.type || err, err?.target?.src);
});
