#!/usr/bin/env python3
"""V4.2: choosing where a battle starts. Needs playwright.    python3 tools/start_test.py [--webkit] [--shots DIR]      prints OK"""
import functools
import http.server
import os
import sys
import threading

from playwright.sync_api import sync_playwright

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Quiet, directory=ROOT))
threading.Thread(target=srv.serve_forever, daemon=True).start()
LJ = '--ljubljana' in sys.argv
CITY = 'ljubljana' if LJ else 'zeliv'
shots = sys.argv[sys.argv.index('--shots') + 1] if '--shots' in sys.argv else None
with sync_playwright() as p:
    b = p.webkit.launch() if '--webkit' in sys.argv else p.chromium.launch(
        executable_path='/usr/bin/google-chrome', args=['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'])
    page = b.new_context(viewport={'width': 1194, 'height': 790}, has_touch=True).new_page()
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))

    def go(km):
        page.goto(f'http://127.0.0.1:{srv.server_port}/?city={CITY}&map={km}')
        page.wait_for_function('window.game && window.game.last', timeout=90000)
        page.evaluate("""() => { game.renderer.setAnimationLoop(null); window.sleep = ms => new Promise(r => setTimeout(r, ms));
          window.settle = async (n = 20) => { for (let i = 0; i < n || game.loading; i++) { game.quizClock = 0; game.frame(game.last + 16); await sleep(12); } }; }""")
        page.evaluate('settle()')

    near = "([Math.hypot(game.cam.x - game.starts.at[0], game.cam.y - game.starts.at[1]), game.starts.index])"
    names = lambda: page.evaluate('game.starts.places.map(p => p[0])')
    for km in (3, 8, 1) if LJ else (3, 8, 1, 20):
        page.evaluate("() => { try { localStorage.removeItem('tromostovje.v4.start'); localStorage.removeItem('tromostovje.zeliv.start'); } catch (e) {} }") if km != 3 else None
        go(km)
        n = names()
        print(km, 'km:', n)
        if LJ: assert n[0] == 'Tromostovje' and len(n) == (4 if km == 1 else 5) and len(set(n)) == len(n) and (km == 1 or n[1] == 'Jamova cesta')
        else: assert n[0] == "Klášter Želiv" and len(n) == (7 if km == 20 else 4) and len(set(n)) == len(n)
        assert page.is_visible('#starts') and page.evaluate(near)[1] == 0
        for i in range(len(n)):
            page.click(f'[data-start="{i}"]')
            page.evaluate('settle(12)')
            d, k = page.evaluate(near)
            assert k == i and d < 90, (i, d, k)
            if shots and i in (1, 3):
                os.makedirs(shots, exist_ok=True)
                page.evaluate('settle(60)'); page.screenshot(path=f'{shots}/start{km}_{i}.png')
            page.keyboard.press('Space', delay=60) if False else page.evaluate("game.join('kb1')")
            page.evaluate("game.join('kb2')")
            page.evaluate('settle(8)')
            t = page.evaluate("game.players.map(q => [Math.hypot(q.tank.x - game.starts.at[0], q.tank.y - game.starts.at[1]), game.map.tank.at(q.tank.x, q.tank.y), game.map.water.at(q.tank.x, q.tank.y), game.reachable(q.tank.x, q.tank.y)])")
            assert len(t) == 2 and t[0][0] < 15 and all(q[0] < 260 and q[1] > 1.2 and q[2] > 1 and q[3] for q in t), (i, t)
            assert not page.is_visible('#starts')
            page.keyboard.press('Digit1')       # no jumping while somebody plays
            assert page.evaluate(near)[1] == i
            page.evaluate("() => { [...game.players].forEach(q => game.leave(q)); }")
            page.evaluate('settle(3)')
        # keys, dice, the last choice kept
        page.keyboard.press('Digit1'); page.evaluate('settle(3)'); assert page.evaluate(near)[1] == 0
        page.keyboard.press('KeyP'); page.evaluate('settle(3)'); assert page.evaluate(near)[1] == 1
        page.keyboard.press('KeyO'); page.evaluate('settle(3)'); page.keyboard.press('KeyO'); page.evaluate('settle(3)')
        assert page.evaluate(near)[1] == len(n) - 1
        page.click('[data-roll]'); page.evaluate('settle(3)')
        fixed = len(n) - 3
        assert names()[:fixed] == n[:fixed] and not set(names()[fixed:]) & set(n[fixed:]) and page.evaluate(near)[1] >= fixed
        # to the race and back with nobody in
        page.evaluate("async () => { game.setMode('race'); await settle(5); game.setMode('battle'); await settle(110); }")
        assert page.evaluate(near)[0] < 90
        if km != 1 and fixed > 1:
            page.keyboard.press('Digit2'); page.evaluate('settle(3)'); go(km)
            assert page.evaluate(near)[1] == 1 and page.evaluate(near)[0] < 90
    assert not errors, errors
    b.close()
print('OK')
