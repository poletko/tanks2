#!/usr/bin/env python3
"""V2's and V3's own parts in a browser: auto-aim, touch, the settings with other keys, music, tapping answers. Needs playwright.

    python3 tools/v2_test.py [--webkit] [--shots DIR]      prints OK
"""
import argparse
import functools
import http.server
import os
import threading

from playwright.sync_api import sync_playwright

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
ap = argparse.ArgumentParser()
ap.add_argument('--webkit', action='store_true')
ap.add_argument('--shots')
args = ap.parse_args()


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Quiet, directory=ROOT))
threading.Thread(target=srv.serve_forever, daemon=True).start()
URL = f'http://127.0.0.1:{srv.server_port}/'
# the game is stepped by hand, as the software renderer is slow
STEP = """(n, each) => { const g = window.game; for (let i = 0; i < n; i++) { g.update(1 / 60); } g.hud.update(g); }"""


def finger(page, kind, sel, id=5, dx=0, dy=0):
    page.evaluate("""([kind, sel, id, dx, dy]) => { const el = document.querySelector(sel), b = el.getBoundingClientRect();
      const o = { pointerId: id, pointerType: 'touch', bubbles: true, cancelable: true, clientX: b.left + b.width / 2 + dx, clientY: b.top + b.height / 2 + dy };
      el.dispatchEvent(new PointerEvent(kind, o)); if (kind === 'pointerup') el.dispatchEvent(new MouseEvent('click', o)); }""", [kind, sel, id, dx, dy])


def tap(page, sel):
    finger(page, 'pointerdown', sel, 9)
    finger(page, 'pointerup', sel, 9)


with sync_playwright() as p:
    if args.webkit:
        b = p.webkit.launch()
    else:
        b = p.chromium.launch(executable_path='/usr/bin/google-chrome',
                              args=['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'])

    def open_page(query='', w=1180, h=740):     # an iPad Pro 11 on its side is 1194 x 834, less Safari's bars
        page = b.new_page(viewport={'width': w, 'height': h})
        page.errors = []
        page.on('pageerror', lambda e: page.errors.append(str(e)))
        page.goto(URL + (query + '&' if query else '?') + 'city=ljubljana&map=1')
        page.wait_for_function('window.game && window.game.last', timeout=90000)
        page.evaluate('window.game.renderer.setAnimationLoop(null)')
        return page

    def shot(page, name):
        if args.shots:
            os.makedirs(args.shots, exist_ok=True)
            page.evaluate('window.game.players.forEach(p => p.tank?.alive && p.tank.sync()); window.game.renderer.render(window.game.scene, window.game.camera)')
            page.screenshot(path=f'{args.shots}/{name}.png', timeout=120000)

    page = open_page('?info=1')
    step = lambda n=1: page.evaluate(STEP, n)
    # ---- keyboard, own keys
    page.keyboard.down('Space'); step(2); page.keyboard.up('Space'); step(2)
    assert page.evaluate('game.players.map(p => p.padId).join()') == 'kb1'
    page.keyboard.press('KeyN')
    assert page.is_visible('#settings .panel') and page.evaluate('!!game.paused')
    shot(page, 'settings')
    page.click('[data-key="kb1.fire"]'); page.keyboard.press('KeyM')
    assert 'že v rabi' in page.inner_text('#settings .note')
    page.click('[data-key="kb1.fire"]'); page.keyboard.press('KeyG')
    page.click('[data-key="kb1.up"]'); page.keyboard.press('KeyS')      # swaps with "back"
    assert page.inner_text('[data-key="kb1.fire"]') == 'G' and page.inner_text('[data-key="kb1.down"]') == 'W'
    page.click('[data-subject="math"]'); page.click('[data-flip="musicOn"]')
    page.evaluate("""() => { const e = document.querySelector('[data-slide=breakMinutes]'); e.value = 3; e.dispatchEvent(new Event('input', { bubbles: true })); }""")
    page.evaluate("game.bank.earn('Klara', 7)")     # another name, typed; the coins stay
    page.fill('[data-name="0"]', ''); page.click('[data-name="0"]'); page.keyboard.type('Nina M')
    assert page.evaluate('[game.players[0].name, game.bank.coins("Nina M")].join()') == 'Nina M,7' and page.evaluate('!!game.paused')
    page.fill('[data-name="1"]', 'nina m'); assert page.evaluate("document.querySelector('[data-name=\"1\"]').classList.contains('bad')")   # taken
    page.keyboard.press('Enter')
    page.keyboard.press('Escape')
    assert not page.is_visible('#settings .panel') and not page.evaluate('!!game.paused')
    step(40); n = page.evaluate('game.shots')
    page.keyboard.down('KeyG'); step(3); page.keyboard.up('KeyG'); step()
    assert page.evaluate('game.shots') == n + 1, (n, page.evaluate('[game.shots, game.players.length, !!game.paused, [...game.input.pads.get("kb1").held].join(), game.players[0]?.tank?.alive, game.players[0]?.tank?.cooldown]'))
    saved = page.evaluate("JSON.parse(localStorage.getItem('tromostovje.v2.settings'))")
    assert saved['breakMinutes'] == 3 and saved['subject'] == 'math' and not saved['musicOn'] and saved['keys']['kb1']['fire'] == 'KeyG', saved
    page.reload(); page.wait_for_function('window.game && window.game.last', timeout=90000)
    page.evaluate('window.game.renderer.setAnimationLoop(null)')
    step(); assert 'G' in page.inner_text('#prompt')
    assert page.evaluate("JSON.parse(localStorage.getItem('tromostovje.v2.settings')).names[0]") == 'Nina M'
    page.keyboard.down('KeyG'); step(2); page.keyboard.up('KeyG'); step()
    page.evaluate('game.quizClock = 181'); step(2)      # the break after 3 minutes, now with sums
    assert page.evaluate('!!game.quiz && !game.quiz.slots[0].options')
    page.evaluate('game.quiz = null'); page.keyboard.press('KeyN'); assert page.evaluate('game.players[0].name') == 'Nina M'; page.click('[data-names]'); assert page.evaluate('game.players[0].name') == 'Klara'; page.click('[data-reset]'); page.click('[data-flip="musicOn"]'); page.click('[data-subject="druzba"]'); page.keyboard.press('KeyN')
    assert page.evaluate("JSON.parse(localStorage.getItem('tromostovje.v2.settings')).keys.kb1.fire") == 'Space'
    print('settings and keys ok')

    # ---- auto-aim: at the nearest tank in sight, not at one behind a house; the player's own turning keeps it off for a moment
    r = page.evaluate("""() => { const g = game; g.leave(g.players[0]); g.join('kb1'); g.join('kb2'); g.join('demo9'); const [a, b, c] = g.players;
      const S = g.map.shot, W = g.map.water; let spot = null, wall = null;
      for (let i = 0; i < 60000 && !(spot && wall); i++) { const x = 440 + Math.random() * 120, y = 500 + Math.random() * 110, t = Math.random() * 6.28;
        if (g.map.tank.at(x, y) < 3 || W.at(x, y) < 3) continue;
        const e = d => [x + Math.cos(t) * d, y + Math.sin(t) * d], ok = q => g.map.tank.at(...q) > 3 && W.at(...q) > 3;
        if (ok(e(18)) && ok(e(-30)) && g.clearShot(x, y, ...e(18), 0, 1) && g.clearShot(x, y, ...e(-30), 0, 1)) spot = spot || [x, y, e(18), e(-30), t];
        if (ok(e(22)) && !g.clearShot(x, y, ...e(22), 0, 1)) wall = wall || [x, y, e(22)]; }
      const put = (t, q) => { t.x = q[0]; t.y = q[1]; t.invuln = 99; };
      const run = n => { for (let i = 0; i < n; i++) { g.cam.x = a.tank.x; g.cam.y = a.tank.y; g.input.poll(); g.turnTurret(a.tank, g.pad(a), 1 / 60, true); } };
      const d = (p, q) => Math.abs(Math.atan2(Math.sin(p - q), Math.cos(p - q)));
      put(a.tank, spot); put(b.tank, spot[2]); put(c.tank, spot[3]); a.tank.turret = spot[4] + 2; run(60);
      const near = d(a.tank.turret, spot[4]);
      put(b.tank, [spot[3][0] - Math.cos(spot[4]) * 6, spot[3][1] - Math.sin(spot[4]) * 6]); run(60);
      const other = d(a.tank.turret, spot[4] + Math.PI);
      g.pad(a).turretRot = 0; a.tank.manual = 1.2; a.tank.turret = 1; run(30); const kept = a.tank.turret === 1;
      put(a.tank, wall); put(b.tank, wall[2]); put(c.tank, [5, 5]); a.tank.manual = 0; a.tank.target = null; a.tank.turret = 1; a.tank.look = 0; run(30);
      const behind = a.tank.target === null;
      g.leave(c); g.leave(b); return { near, other, kept, behind }; }""")
    assert r['near'] < .03 and r['other'] < .03 and r['kept'] and r['behind'], r
    # monsters: the nearest zombie in the co-op game, and from the castle walls
    r = page.evaluate("""async () => { const g = game; const out = [], ready = async () => { do await new Promise(r => setTimeout(r, 30)); while (g.loading); };
      for (const mode of ['coop', 'castle']) { g.setMode(mode); await ready(); g.startOrAbort(); await ready(); if (mode === 'castle') g.castle.startWave();
        let hit = 0, seen = 0; for (let i = 0; i < 60 * 25; i++) { g.update(1 / 60); const t = g.players[0].tank; if (!t || !t.alive) break; t.hp = 5; t.invuln = 9; if (mode === 'coop' && i % 20 === 0) [t.x, t.y] = g.coop.spawnSpot(0); if (t.target) { seen++;
          const [x, y] = g.weapons.spot(t), [ox, oy] = g.weapons.spot(t.target), a = Math.atan2(oy - y, ox - x); if (Math.abs(Math.atan2(Math.sin(a - t.turret), Math.cos(a - t.turret))) < .3) hit++; } }
        out.push([mode, seen, hit]); g.startOrAbort(); if (g.running()) g.castle.enter(); }
      g.setMode('battle'); await ready(); return out; }""")
    print('auto-aim ok; frames with a monster in sight, and aimed at it:', r)
    assert all(seen > 50 and hit > seen * .8 for _, seen, hit in r), r
    assert not page.errors, page.errors
    page.close()

    # ---- touch
    page = open_page('?info=1')
    step = lambda n=1: page.evaluate(STEP, n)
    finger(page, 'pointerdown', '#view'); finger(page, 'pointerup', '#view'); step()
    assert page.is_visible('#touch .ring.fire')
    shot(page, 'touch0')
    tap(page, '#touch .ring.fire'); step(2)
    assert page.evaluate('game.players.map(p => p.padId).join()') == 'touch', page.evaluate('[game.players.map(p => p.padId).join(), game.shots]')
    step(30)
    pos = 'JSON.stringify([game.players[0].tank.x, game.players[0].tank.y])'
    p0 = page.evaluate(pos)
    page.evaluate("game.map.water.at = () => 9")
    finger(page, 'pointerdown', '#touch [data-r=drive]', 6, 60, 0); step(40); finger(page, 'pointerup', '#touch [data-r=drive]', 6)
    a = page.evaluate('[game.players[0].tank.angle, game.players[0].tank.turret]')
    assert page.evaluate(pos) != p0 and abs(a[0]) < .05, a
    finger(page, 'pointerdown', '#touch [data-r=fire]', 7); step(3)
    page.evaluate("""() => { const b = document.querySelector('[data-r=fire]').getBoundingClientRect(); window.dispatchEvent(new PointerEvent('pointermove', { pointerId: 7, pointerType: 'touch', clientX: b.left + b.width / 2, clientY: b.top + b.height / 2 - 70 })); }""")
    step(40)
    assert abs(page.evaluate('game.players[0].tank.turret') - 1.571) < .05 and page.evaluate('game.shots') >= 2
    finger(page, 'pointerup', '#touch [data-r=fire]', 7); step(3)
    s = page.evaluate('game.shots'); step(40); assert page.evaluate('game.shots') == s      # let go: no more shots
    # special weapon and the next one
    page.evaluate("() => { const n = game.players[0].name; for (const k of ['raketa', 'mina']) game.bank.person(n).items[k] = 2; }"); step(2)
    first = page.evaluate('game.weapons.selected(game.players[0])')
    shot(page, 'touch1')
    tap(page, '#touch [data-b=cycle]'); step(2)
    assert page.evaluate('game.weapons.selected(game.players[0])') != first
    tap(page, '#touch [data-b=special]'); step(2)
    assert page.evaluate("['raketa', 'mina'].reduce((n, k) => n + game.bank.count(game.players[0].name, k), 0)") == 3
    # questions and shop with a finger, both subjects
    for subject in ('druzba', 'math'):
        page.evaluate("s => import('./src/settings.js').then(m => { m.settings.subject = s; })", subject)
        tap(page, '#shopbtn'); step(2)
        assert page.is_visible('#quiz .qcard') and not page.is_visible('#touch')
        for k in range(3):
            ans = page.evaluate('game.quiz.slots[0].answer')
            if subject == 'math':
                if k == 0: shot(page, 'math')
                for d in f'{ans:02d}': tap(page, f'[data-pad="{d}"]'); step()
                tap(page, '[data-pad="OK"]')
            else: tap(page, f'[data-opt="{ans}"]')
            step(90)
        assert page.evaluate('game.quiz.slots[0].mode') == 'shop'
        tap(page, '[data-tile="0"]'); step(2)
        shot(page, 'shop-' + subject)
        tap(page, '.tile.go'); step(3)
        assert not page.evaluate('!!game.quiz')
    # a race: chosen, started and stopped with the bar; stopping asks once more
    tap(page, '#modes [data-mode=race]'); page.wait_for_timeout(80); page.wait_for_function('!game.loading'); step(3)
    i = page.evaluate('game.race.index'); tap(page, '#touch [data-b=rb]'); page.wait_for_timeout(80); page.wait_for_function('!game.loading'); step(3); assert page.evaluate('game.race.index') == i + 1
    shot(page, 'race-lobby')
    tap(page, '#touch [data-b=start]'); step(200)
    assert page.evaluate('game.race.state') == 'racing'
    shot(page, 'race')
    tap(page, '#touch [data-b=stop]'); step(3); assert page.evaluate('game.race.state') == 'racing'
    tap(page, '#touch [data-b=stop]'); step(3); assert page.evaluate('game.race.state') == 'lobby'
    # castle: start, own shop panel
    tap(page, '#modes [data-mode=castle]'); step(3); tap(page, '#touch [data-b=start]'); step(30)
    assert page.evaluate('game.castle.state') == 'prepare'
    tap(page, '.desk.tab'); step(3); assert page.evaluate('!!game.players[0].desk')
    shot(page, 'castle')
    q = page.evaluate('game.players[0].desk.slots[0].answer')
    tap(page, '.desk [data-pad="%d"]' % (q // 10)); step(); tap(page, '.desk [data-pad="%d"]' % (q % 10)); step(); tap(page, '.desk [data-pad="OK"]'); step(3)
    assert page.evaluate('game.players[0].desk.slots[0].done') == 1
    tap(page, '.shut'); step(3); assert not page.evaluate('!!game.players[0].desk')
    tap(page, '#touch [data-b=start]'); step(10); assert page.evaluate('game.castle.state') == 'wave'
    assert not page.errors, page.errors
    print('touch ok')
    print('info:', page.evaluate('window.tankMusicInfo && window.tankMusicInfo()'))
    page.close()

    # ---- a phone on its side
    page = open_page('', 740, 340)
    finger(page, 'pointerdown', '#view'); page.evaluate(STEP, 1); tap(page, '#touch .ring.fire'); page.evaluate(STEP, 30); shot(page, 'phone')
    assert not page.errors, page.errors
    b.close()
srv.shutdown()
print('OK')
