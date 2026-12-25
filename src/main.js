import { Game, PLAYER_COLORS, AMMO_MAX } from './game.js';
import { formatTime } from './race.js';
import { QuizView } from './quiz.js';
import { ITEMS } from './bank.js';
import { iconURL } from './icons.js';
import { sound } from './audio.js';
import { Help, MODE_TEXT, BOSS_TEXT } from './help.js';
import { KB_MAPS, keyName } from './input.js';
import { REGION, REGIONS, WORDS, otherRegion, regionButtons } from './region.js';
import { SettingsPanel, applySound, mapButtons, chooseMap, MAPS } from './settings.js';
import { Overview } from './overview.js';
import { touch } from './touch.js';
import { fill } from './keytext.js';
import './music.js';

const OTHER = `{map}: ${REGIONS[otherRegion()].name}`;   // the button and key that switch the place
document.title = `Tromostovje V3 - ${REGION.name}`;
const BUILD = 'v3.2.0';   // shown by ?info=1

const $ = sel => document.querySelector(sel);
$('#loading').textContent = `Nalagam ${REGION.name === 'Ljubljana' ? 'Ljubljano' : REGION.name} …`;
const query = new URLSearchParams(location.search), showFps = query.has('fps') || query.has('info');
const keyOf = (half, action) => keyName(KB_MAPS[half][action]);   // the player may have changed them

const BANNER_TIME = 2800;   // ms the new mode's name stays up
const JOIN_BIG = () => '{joinbig}';
// 1 krog, 2 kroga, 3 krogi, 5 krogov
const laps = n => `${n} ${n % 100 === 1 ? 'krog' : n % 100 === 2 ? 'kroga' : n % 100 === 3 || n % 100 === 4 ? 'krogi' : 'krogov'}`;
const JOIN_SMALL = () => '{join}', SPECIAL = () => '{special}', CYCLE = () => '{cycle}';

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
    this.maps = $('#maps');
    this.maps.innerHTML = mapButtons();
    this.maps.addEventListener('click', e => { const b = e.target.closest('[data-map]'); if (b) chooseMap(+b.dataset.map); });
    this.starts = $('#starts');
    this.regions = $('#regions');   // V3.2: Ljubljana or Želiv
    this.regions.innerHTML = regionButtons();
    this.regions.addEventListener('click', e => { const b = e.target.closest('[data-region]'); if (b) { b.blur(); game.changeRegion(b.dataset.region); } });
    this.travel = $('#travel');
    this.arrows = $('#arrows');
    this.arrowOf = new Map();
  }

  // which mode is on: the switcher at the left (under the minimap), and a banner for a moment after a switch
  showMode(game) {
    const run = game.running(), key = game.mode + run;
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

  // the tune for what is going on, quieter while the game holds still
  playMusic(game) {
    const name = !game.players.length || (game.mode !== 'battle' && !game.running()) ? 'lobby' : game.mode === 'race' ? 'race' : 'battle';
    const level = game.paused || game.quiz ? 0.45 : 1;
    if (this.tune === name + level) return;
    this.tune = name + level;
    window.tankMusic?.(name, level);
  }

  update(game) {
    this.showBoss(game);
    const race = game.mode === 'race' ? game.race : null;
    const players = race ? [...game.players].sort((a, b) => a.race.position - b.race.position) : game.players;
    const bar = players.map(p => {
      const t = p.tank, alive = t && t.alive;
      const hp = alive ? '●'.repeat(t.hp) + '○'.repeat(Math.max(0, t.maxHp - t.hp))
        : p.out ? 'izpadel' : `${Math.ceil(Math.max(0, p.respawn))} s`;
      const [r, g, b] = p.color;
      // shells left, and the one coming back filling up
      const ammo = alive ? `<span class="ammo">${'▮'.repeat(t.ammo)}${'▯'.repeat(Math.max(0, AMMO_MAX - t.ammo))}</span>` : '';
      // coins, and the selected special item with how many are left
      const key = game.weapons.selected(p), n = key ? game.weapons.count(p, key) : 0;
      const extra = `<span class="coins">🪙${game.bank.coins(p.name)}</span>` +
                    (key ? `<span class="item"><img src="${iconURL(key)}" alt="">${ITEMS[key].label}${n > 1 ? ' ×' + n : ''}</span>` : '');
      let info = `<span class="score">${p.score}</span><span class="hp">${hp}</span>${ammo}${extra}`;
      if (game.horde && p.label && game.time - p.label.time < 2.5) info += `<span class="pickup">${p.label.text}</span>`;
      if (race) {
        const pr = p.race, lap = Math.min(race.laps, Math.max(1, pr.lap + 1));
        const where = pr.finished != null ? `cilj ${formatTime(pr.finished)}` : `krog ${lap}/${race.laps}`;
        info = `<span class="score">${pr.position}.</span><span class="lap">${where}</span>${ammo}` +
               (pr.best != null ? `<span class="hp">${formatTime(pr.best)}</span>` : '') +
               (p.boost > 0.05 ? `<span class="boost">+${Math.round(p.boost * 20) * 5} %</span>` : '') + extra;
        if (p.label && game.time - p.label.time < 2.5) info += `<span class="pickup">${p.label.text}</span>`;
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
      if (!game.players.length) prompt = `<div class="title">${REGION.title}</div>${JOIN_BIG()}<div class="hint">{mode}: dirka ${WORDS.round}, nato zombiji · ${OTHER} · H ali ?: navodila</div>`;
      else prompt = (free ? JOIN_SMALL() + ' · ' : '') + '{mode}: dirka' +
                    `<br>${SPECIAL()}: kupljeno orožje · ${CYCLE()}: naslednje · M: trgovina · N: nastavitve`;
    } else {
      const tr = race.track, head = `Proga ${tr.number}/${race.tracks.length}: <b>${tr.name}</b>`;
      if (race.state === 'lobby') {
        const km = (tr.length / 1000).toFixed(2).replace('.', ',') + ' km · ' + laps(race.laps);
        prompt = game.players.length
          ? `${head} · ${km}<br>{routes}: proga · {start}: začni · {mode}: zombiji · ${OTHER}` +
            `<br>${SPECIAL()}: zamenjaj ime · {shop}: trgovina · N: nastavitve` +
            (free ? ` · ${JOIN_SMALL()}` : '')
          : `<div class="title">DIRKA</div>${head}<br>${km}<div class="hint">{routes}: proga · {mode}: zombiji · ${OTHER}</div>` +
            `<div class="hint">${JOIN_BIG()}</div>`;
      } else if (race.state === 'countdown') {
        big = true;
        prompt = `<div class="count">${Math.ceil(race.timer)}</div>`;
      } else if (race.state === 'racing') {
        prompt = race.clock < 1 ? '<div class="count">START!</div>' : `${head} · ${formatTime(race.clock)}` +
                 (race.finishTimer != null ? ` · do konca ${Math.ceil(Math.max(0, race.finishTimer))} s` : '') +
                 ' · {start}: prekini';
        big = race.clock < 1;
      } else {
        big = true;
        const rows = [...game.players].filter(p => p.race.finished != null)
          .sort((a, b) => a.race.finished - b.race.finished)
          .map((p, k) => `<div class="row">${k + 1}. ${p.name} · ${formatTime(p.race.finished)}` +
                         ` · najboljši krog ${formatTime(p.race.best)}</div>`).join('');
        prompt = `<div class="title">CILJ</div>${rows || 'Nihče ni prišel do cilja.'}` +
                 '<div class="hint">{start}: nova dirka · {routes}: druga proga · {mode}: zombiji</div>';
      }
    }
    if (touch.used) ({ prompt, big } = this.touchPrompt(game, race, prompt, big));
    if (!game.input.gamepadsAvailable && big) prompt += '<div class="warn">Kontrolerji delujejo le prek https ali localhost.</div>';
    prompt = fill(prompt);
    if (prompt !== this.lastPrompt) {
      this.prompt.innerHTML = prompt;
      this.prompt.className = big ? 'big' : 'small';
      this.lastPrompt = prompt;
    }
    this.drawMinimap(game, race);
    this.drawArrows(game);
    const pick = !game.players.length && game.mode === 'battle' && !game.paused;   // V4: choosing the map
    if (this.maps.hidden === pick) this.maps.hidden = this.starts.hidden = this.regions.hidden = !pick;
    if (this.travel.hidden === !!game.loading) this.travel.hidden = !game.loading;
    this.overview?.update(game);
    this.showMode(game);
    this.soundHint.hidden = (sound.ready() && !window.tankMusicWaiting?.()) || !game.players.length;
    this.drawDesks(game);
    const me = game.players.find(p => p.padId === 'touch'), key = me && game.weapons.selected(me);
    touch.update(game, key ? { label: ITEMS[key].label, n: game.weapons.count(me, key), icon: iconURL(key) } : null);
    this.playMusic(game);
    this.quiz.update(game.quiz, game.bank, p => game.livePad(p), game.time);
    if (showFps && game.profile) {
      const pr = game.profile;
      this.fps.textContent = `${BUILD} · ${innerWidth} x ${innerHeight} · ${game.fps.toFixed(0)} FPS · najdaljša sličica ${pr.gap.toFixed(0)} ms · ` +
                             `posodobitev ${pr.upd.toFixed(1)} ms · izris ${pr.ren.toFixed(1)} ms · zvok ${sound.ready() ? 'da' : 'ne'} · glasba ${window.tankMusicInfo?.() ?? 'izklopljena'}`;
    }
  }

  // on a touch screen: the same news without the buttons and keys (touch.js has a bar with those)
  touchPrompt(game, race, prompt, big) {
    const join = 'Dotakni se rdečega gumba, da se pridružiš.', none = !game.players.length, tr = game.race.track;
    const title = (name, text) => ({ big: true, prompt: `<div class="title">${name}</div>${text}<div class="hint">${join}</div>` });
    if (race) {
      const head = `Proga ${tr.number}/${race.tracks.length}: <b>${tr.name}</b> · ${(tr.length / 1000).toFixed(2).replace('.', ',')} km`;
      if (race.state === 'lobby') return none ? title('DIRKA', head) : { big: false, prompt: `${head} · ${laps(race.laps)}` };
      if (race.state === 'racing' && race.clock >= 1) return { big: false, prompt: `${tr.name} · ${formatTime(race.clock)}` +
        (race.finishTimer != null ? ` · do konca ${Math.ceil(Math.max(0, race.finishTimer))} s` : '') };
    } else if (game.mode === 'battle') {
      return none ? title(REGION.title, 'Način igre izberi levo zgoraj.') : { big: false, prompt: '' };
    } else if (game.mode === 'coop') {
      const c = game.coop, route = `Pot ${tr.number}/${game.race.tracks.length}: <b>${tr.name}</b>`;
      if (c.state === 'lobby') return none ? title('ZOMBIJI', `Skupaj proti zombijem. Ne zaostanite za kamero!<br>${route}`) : { big: false, prompt: route };
      if (c.state === 'play') return { big: false, prompt: `${Math.round(c.d)} m · ustavljeni: ${c.kills}` };
    } else {
      const c = game.castle, pct = Math.ceil(c.strength * 100), next = BOSS_TEXT[c.bossOf(Math.max(1, c.wave || 1))];
      if (c.state === 'lobby') return none ? title(WORDS.defence.toUpperCase(), `Branite ${WORDS.full} pred valovi pošasti.`)
        : { big: false, prompt: `Skupaj branite ${WORDS.it} pred zombiji in pošastmi. Z dvigalom (rumena ploščad) se pelješ na obzidje in nazaj.` };
      if (c.state === 'prepare') return { big: false, prompt: `<b>${c.wave}. val čez ${Math.ceil(Math.max(0, c.timer))} s</b> · šef: ${next.icon} ${next.name} · nastavi mine in pasti · obzidje ${pct} %` };
      if (c.state === 'wave') return { big: false, prompt: `<b>${c.wave}. VAL</b>${c.boss ? ` · 👑 ${BOSS_TEXT[c.boss.kind].name}` : ''} · še ${c.zombies.length + c.queue.length} pošasti · obzidje ${pct} %` };
    }
    return { big, prompt: prompt.replace(/<div class="hint">\{start.*?<\/div>/, '') };   // countdown and results
  }

  // castle defence: each player's questions and shop in their own corner, out of the others' way; closed, a small tab
  // there says how to open it. Nobody stops while it is open (Castle.toggleDesk)
  drawDesks(game) {
    const blink = Math.floor(game.time * 3) % 2 === 0, c = game.castle;
    const html = game.players.map((p, k) => {
      const pad = game.livePad(p);
      if (!pad || p.padId.startsWith('demo') || game.mode !== 'castle' || !c.playing) return '';
      const kb = pad.kind !== 'pad', finger = pad.kind === 'touch', key = finger ? 'dotik' : pad.kind === 'kb1' ? 'M' : pad.kind === 'kb2' ? 'L' : padKeys.first('back') || '🛒';
      if (!p.desk) return `<div class="desk tab d${k}" data-desk="${p.padId}">🛒 ${p.name} · 🪙 ${game.bank.coins(p.name)} · <b>${key}</b>: trgovina</div>`;
      const hint = finger ? '<span class="shut" data-desk="touch">✕ Zapri</span>' : kb ? `številke: odgovor ali nakup · Enter: potrdi ali še eno vprašanje · <b>${key}</b> ali Esc: zapri`
        : '<b>D-križ</b>: izbira · <b>{yes}</b>: potrdi · {shut}: zapri · tank vozi in strelja naprej';
      return `<div class="desk d${k}">${this.quiz.card(p.desk.slots[0], true, game.bank, q => game.livePad(q), blink)}<div class="deskhint">${hint}</div></div>`;
    }).join('');
    const full = fill(html);
    if (full === this.lastDesks) return;
    this.lastDesks = full;
    $('#desks').innerHTML = full;
  }

  castlePrompt(game, free) {
    const c = game.castle, pct = Math.ceil(c.strength * 100);
    const bar = `<div class="walls">Obzidje ${c.walls.map(h => `<i style="--k:${Math.round(h / 25 * 100)}%"></i>`).join('')} ${pct} %</div>`;
    const shop = '{shops}: vprašanja in trgovina';
    if (c.state === 'lobby') {
      return { big: !game.players.length, prompt: game.players.length
        ? `<b>${WORDS.defence.toUpperCase()}</b> · {start}: začni · {mode}: bitka · ${OTHER}` + (free ? ` · ${JOIN_SMALL()}` : '') +
          `<br>Vsi igralci skupaj branite ${WORDS.it} pred zombiji in pošastmi, ki pridejo v valovih. Z dvigalom (rumena ploščad) se pelješ na obzidje in nazaj.`
        : `<div class="title">${WORDS.defence.toUpperCase()}</div>Branite ${WORDS.full} pred valovi pošasti.<div class="hint">${JOIN_BIG()}</div>` +
          `<div class="hint">{mode}: bitka · ${OTHER}</div>` };
    }
    if (c.state === 'prepare') {
      const next = BOSS_TEXT[c.bossOf(c.wave)];
      return { big: false, prompt: `<b>PRIPRAVA na ${c.wave}. val: ${Math.ceil(Math.max(0, c.timer))} s</b> · šef: ${next.icon} ${next.name} · nastavi mine in pasti (${SPECIAL()}; naslednja: ${CYCLE()}) okoli ${WORDS.at}, nato z dvigalom na obzidje` +
        `<br>${shop} · {start}: val takoj${bar}` };
    }
    if (c.state === 'wave') {
      const b = c.boss, bt = b && BOSS_TEXT[b.kind];
      const boss = b ? ` · 👑 ${bt.icon} ${bt.name} <span class="bosshp">${'█'.repeat(Math.ceil(Math.max(0, b.hp) / b.maxHp * 10))}${'░'.repeat(10 - Math.ceil(Math.max(0, b.hp) / b.maxHp * 10))}</span>` : '';
      return { big: false, prompt: `<b>${c.wave}. VAL</b>${boss} · še ${c.zombies.length + c.queue.length} pošasti · ${shop} · {start}: prekini${bar}` };
    }
    const rows = [...game.players].sort((a, b) => b.score - a.score).map(p => `<div class="row">${p.name} · ${p.score}</div>`).join('');
    return { big: true, prompt: `<div class="title">${c.strength > 0 ? 'KONEC' : 'GRAD JE PADEL'}</div>` +
      `${c.strength > 0 ? 'Vsi tanki so uničeni.' : 'Obzidje je v ruševinah.'} Prišli ste do ${c.wave}. vala in ustavili pošasti: ${c.kills}.${rows}` +
      '<div class="hint">{start}: znova · {mode}: bitka</div>' };
  }

  coopPrompt(game, free) {
    const c = game.coop, tr = game.race.track, route = `Pot ${tr.number}/${game.race.tracks.length}: <b>${tr.name}</b>`;
    const metres = `${Math.round(c.d)} m · ${c.kills} ${c.kills === 1 ? 'zombi' : c.kills === 2 ? 'zombija' : c.kills === 3 || c.kills === 4 ? 'zombiji' : 'zombijev'}`;
    if (c.state === 'lobby') {
      return { big: !game.players.length, prompt: game.players.length
        ? `<b>ZOMBIJI</b> · ${route}<br>{start}: začni · {routes}: pot · {mode}: ${WORDS.defence} · ${OTHER} · {shop}: trgovina` +
          (free ? ` · ${JOIN_SMALL()}` : '')
        : `<div class="title">ZOMBIJI</div>Skupaj proti zombijem. Kamera vas vodi ${WORDS.round}: ne zaostanite!` +
          `<div class="hint">${route} · {routes}: pot · {mode}: ${WORDS.defence} · ${OTHER}</div><div class="hint">${JOIN_BIG()}</div>` };
    }
    if (c.state === 'play') return { big: false, prompt: `${route} · ${metres}` + (free ? ` · ${JOIN_SMALL()}` : '') + ' · {start}: prekini' };
    const rows = [...game.players].sort((a, b) => b.score - a.score)
      .map(p => `<div class="row">${p.name} · ${p.score}</div>`).join('');
    const k = c.kills % 100, stopped = `${c.kills} ${k === 1 || k === 2 ? 'zombija' : k === 3 || k === 4 ? 'zombije' : 'zombijev'}`;
    return { big: true, prompt: `<div class="title">KONEC</div>Prišli ste ${Math.round(c.d)} m daleč in ` +
      `ustavili ${stopped}.${rows}` +
      `<div class="hint">{start}: znova · {routes}: druga pot · {mode}: ${WORDS.defence}</div>` };
  }

  // V4: an arrow at the edge of the screen for every tank beyond it: which way, whose and how far
  drawArrows(game) {
    const W = innerWidth, H = innerHeight, [hw, hh] = game.halfView(game.cam.view), seen = new Set();
    for (const p of game.players) {
      const t = p.tank;
      if (!t || !t.alive || t.sinking) continue;
      const u = (t.x - game.cam.x) / hw, v = (game.cam.y - t.y) / hh;   // -1..1 on the screen
      if (Math.abs(u) < 1 && Math.abs(v) < 1) continue;
      let el = this.arrowOf.get(p);
      if (!el) {
        el = document.createElement('div');
        el.innerHTML = '<svg viewBox="-30 -30 60 60"><path d="M26 0L-10 -21L-3 0L-10 21Z"/></svg><b></b>';
        this.arrows.append(el);
        this.arrowOf.set(p, el);
      }
      seen.add(p);
      const x = u * W / 2, y = v * H / 2, k = Math.min((W / 2 - 58) / Math.abs(x || 1), (H / 2 - 64) / Math.abs(y || 1));   // where the line to it leaves the screen
      let sx = W / 2 + x * k;
      const sy = Math.max(78, H / 2 + y * k);
      if (sy < 200) sx = Math.min(sx, W - 190);   // clear of the buttons
      if (sy < 340) sx = Math.max(sx, 250);       // and of the small map
      el.style.setProperty('--c', `rgb(${p.color.join(',')})`);
      el.style.transform = `translate(${sx}px, ${sy}px)`;
      el.firstChild.style.transform = `rotate(${Math.atan2(y, x)}rad)`;
      const text = `${p.name} · ${Math.round(Math.hypot(t.x - game.cam.x, t.y - game.cam.y))} m`;
      if (el.lastChild.textContent !== text) el.lastChild.textContent = text;
    }
    for (const [p, el] of this.arrowOf) if (!seen.has(p)) { el.remove(); this.arrowOf.delete(p); }
  }

  // the track (or co-op route) and every tank on it, top left; zombies too
  drawMinimap(game, race) {
    const c = this.map;
    const coop = game.mode === 'coop';
    if (!race && !coop && game.map.city && game.mode === 'battle') {   // V4: where in the city
      c.hidden = false;
      this.mapTrack = null;
      this.overview?.small(c, game);
      return;
    }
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
    const [sx, sy] = P(...(coop ? game.coop.route : tr).pts[0]);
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
      let [x, y] = P(p.tank.x, p.tank.y);
      g.beginPath();
      const m = 9 * dpr, cx = c.width / 2, dx = x - cx, dy = y - cx;
      if (x < 0 || y < 0 || x > c.width || y > c.width) {   // V4: off this map: an arrow at its edge
        const k = (cx - m) / Math.max(Math.abs(dx), Math.abs(dy)), a = Math.atan2(dy, dx), at = (b, r) => [x + Math.cos(a + b) * r * dpr, y + Math.sin(a + b) * r * dpr];
        x = cx + dx * k;
        y = cx + dy * k;
        g.moveTo(...at(0, 9)); g.lineTo(...at(2.5, 9)); g.lineTo(...at(-2.5, 9)); g.closePath();
      } else g.arc(x, y, 5 * dpr, 0, Math.PI * 2);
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
    if (!e.target.closest?.('#help, #settings, #quiz') || ev !== 'touchmove') e.preventDefault();   // these scroll
  }, { passive: false });
}

setupFullscreen();
const game = new Game($('#view'), new Hud());
new Help($('#help'), $('#helpbtn'), game);
new SettingsPanel($('#settings'), $('#setbtn'), game);
applySound();
touch.start(game);
// questions and shops by finger or mouse: the number keys act at once, since the card is redrawn as its cursor blinks
for (const [ev, only] of [['pointerdown', '[data-pad]'], ['click', '[data-opt], [data-tile], [data-desk]']]) {
  document.addEventListener(ev, e => {
    const el = e.target.closest?.(only);
    if (!el) return;
    const padOf = p => game.livePad(p), desk = el.closest('.desk');
    if (el.dataset.desk) { const p = game.players.find(p => p.padId === el.dataset.desk); if (p) game.castle.toggleDesk(p); }
    else if (desk) game.players.find(p => p.padId === el.closest('.qcard').dataset.who)?.desk?.tap(el, padOf);
    else game.quiz?.tap(el, padOf);
  });
}
// a controller alone doesn't keep an iPad's screen on
let lock = null;
setInterval(() => {
  if (!lock && !document.hidden && game.players.length) navigator.wakeLock?.request('screen').then(l => { lock = l; l.onrelease = () => { lock = null; }; }, () => {});
}, 5000);
game.start().then(() => {
  $('#loading').remove();
  if (game.map.city) game.hud.overview = new Overview($('#overview'), $('#minimap'), game);
  $('#credit').textContent = game.map.attribution;
  $('#version').textContent = `V3 ${REGION.name} · ${BUILD} · ${MAPS.find(q => q[0] === game.map.km)[1]}`;
}).catch(err => {
  $('#loading').textContent = 'Napaka pri nalaganju: ' + err.message;
  console.error('start failed', err?.stack || err?.type || err, err?.target?.src);
});
