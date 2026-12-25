#!/usr/bin/env python3
"""V4.1's controller buttons: PlayStation names, choosing and removing them, everything else dead; route keys. Needs playwright.

    python3 tools/pads_test.py [--webkit] [--shots DIR]      prints OK
"""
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
shots = sys.argv[sys.argv.index('--shots') + 1] if '--shots' in sys.argv else None
FAKE = """window.P = { id: 'DUALSHOCK 4 Wireless Controller Extended Gamepad', down: new Set(), axes: [0, 0, 0, 0] };
  navigator.getGamepads = () => [{ id: P.id, index: 0, connected: true, mapping: 'standard', axes: P.axes,
    buttons: Array.from({ length: 18 }, (_, i) => ({ pressed: P.down.has(i), value: P.down.has(i) ? 1 : 0 })) }];"""
with sync_playwright() as p:
    b = p.webkit.launch() if '--webkit' in sys.argv else p.chromium.launch(
        executable_path='/usr/bin/google-chrome', args=['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'])
    page = b.new_context(viewport={'width': 1300, 'height': 860}).new_page()
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.add_init_script(FAKE)

    def start():
        page.goto(f'http://127.0.0.1:{srv.server_port}/?city={sys.argv[1] if len(sys.argv) > 1 and sys.argv[1] in ("ljubljana", "zeliv") else "ljubljana"}&map=1')
        page.wait_for_function('window.game && window.game.last', timeout=90000)
        page.evaluate("""() => { game.renderer.setAnimationLoop(null); window.steps = n => { for (let i = 0; i < n; i++) { game.quizClock = 0; game.update(1 / 60); } game.hud.update(game); };
          window.press = i => { P.down = new Set([i].flat()); steps(3); P.down = new Set(); steps(3); }; steps(2); }""")
    text = lambda: page.evaluate("document.querySelector('#prompt').innerText")
    press = lambda i: page.evaluate('i => press(i)', i)

    def choose(action, button):
        page.click(f'[data-pad={action}]')
        page.wait_for_timeout(120)
        page.evaluate('i => { P.down = new Set([i]); }', button)
        page.wait_for_timeout(200)
        page.evaluate('() => { steps(3); }')      # still held: must do nothing in the game
        assert page.is_visible('#settings'), 'the panel closed itself'
        page.evaluate('() => { P.down = new Set(); steps(3); }')

    start()
    t = text()
    print(t.replace('\n', ' | '))
    assert '✕ na kontrolerju' in t and '△' in t and 'LB' not in t and ' A ' not in t and '{' not in t
    # ---- as delivered
    press(0)
    assert page.evaluate('game.players.length') == 1
    press(3)
    page.wait_for_function('!game.loading')
    page.evaluate('steps(5)')
    assert page.evaluate('game.mode') == 'race'
    t = text()
    print(t.replace('\n', ' | '))
    assert 'L1/R1' in t and 'O/P' in t and 'Options' in t and 'Share' in t and '{' not in t
    at = 'game.race.index'
    press(5); one = page.evaluate(at); press(4); assert (one, page.evaluate(at)) == (1, 0)
    for key, want in (('KeyP', 1), ('KeyP', 2), ('KeyO', 1), ('Digit7', 6)):
        page.keyboard.press(key); page.wait_for_timeout(60); page.wait_for_function('!game.loading'); assert page.evaluate(at) == want, key
    page.evaluate("P.id = 'DualSense Wireless Controller'"); page.wait_for_timeout(1100); page.evaluate('steps(1)')
    assert 'Create' in text() and 'Share' not in text()
    page.evaluate("P.id = 'Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e)'"); page.wait_for_timeout(1100); page.evaluate('steps(1)')
    assert 'LB/RB' in text()
    page.evaluate("P.id = 'DUALSHOCK 4 Wireless Controller'"); page.wait_for_timeout(1100)
    # ---- one's own: only fire on L2, join on □, the rest without a button
    page.keyboard.press('KeyN')
    if shots:
        os.makedirs(shots, exist_ok=True)
        page.screenshot(path=f'{shots}/pads1.png')
    page.click('[data-padclear]')
    choose('fire', 6)
    choose('a', 2)
    choose('rb', 11)
    page.click('[data-paddpad]')
    page.click('[data-pad=y]'); page.wait_for_timeout(100)
    page.evaluate('() => { P.down = new Set([16]); }'); page.wait_for_timeout(150); page.evaluate('() => { P.down = new Set(); }')
    assert 'PS' in page.inner_text('.padnote') and page.evaluate("padKeys.waiting") == 'y'
    if shots:
        page.locator('.padnote').scroll_into_view_if_needed(); page.screenshot(path=f'{shots}/pads2.png')
    page.keyboard.press('Escape')
    assert page.is_visible('#settings') and page.evaluate('padKeys.buttons.y.length') == 0
    # a route key of one's own
    page.click('[data-key="all.next"]'); page.keyboard.press('KeyJ')
    page.keyboard.press('KeyN')
    assert not page.is_visible('#settings')
    page.reload(); start()             # remembered
    t = text()
    print(t.replace('\n', ' | '))
    assert '□ na kontrolerju' in t and '△' not in t and '{' not in t
    for i in (0, 1, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 17):
        press(i)
    assert page.evaluate("[game.players.length, game.mode, !!game.paused, !!game.quiz]") == [0, 'battle', False, False]
    press(2)
    assert page.evaluate('game.players.length') == 1
    s = page.evaluate("""() => { const t = game.players[0].tank, a0 = t.ammo; t.x = 512; t.y = 512; const q = game.freeNear(512, 512); [t.x, t.y] = q; const at = [t.x, t.y];
      for (const i of [0, 1, 2, 3, 4, 5, 7, 8, 9, 10, 11, 12, 13, 14, 15, 17]) press(i); const idle = [t.ammo - a0, Math.hypot(t.x - at[0], t.y - at[1]), game.players.length, game.mode];
      P.down = new Set([6]); steps(4); P.down = new Set(); steps(1); const shot = t.ammo - a0; P.axes = [1, 0, 0, 0]; steps(30); P.axes = [0, 0, 0, 0]; return { idle, shot, moved: Math.hypot(t.x - at[0], t.y - at[1]) }; }""")
    print(s)
    assert s['idle'][0] == 0 and s['idle'][1] < 0.01 and s['idle'][2:] == [1, 'battle'] and s['shot'] == -1 and s['moved'] > 1
    page.keyboard.press('Tab'); page.wait_for_timeout(80); page.wait_for_function('!game.loading'); page.evaluate('steps(2)')
    i0 = page.evaluate(at); press(11); page.wait_for_timeout(80); page.wait_for_function('!game.loading'); page.keyboard.press('KeyJ'); page.wait_for_timeout(80); page.wait_for_function('!game.loading'); page.keyboard.press('KeyP'); page.wait_for_timeout(80); page.wait_for_function('!game.loading')
    assert page.evaluate(at) == i0 + 2 and 'J' in text()
    # no button at all to join: fire does it; and back to the defaults
    page.keyboard.press('KeyN'); page.click('[data-padoff=a]'); page.keyboard.press('KeyN')
    page.evaluate('() => { game.leave(game.players[0]); steps(2); }'); press(6)
    assert page.evaluate('game.players.length') == 1
    page.keyboard.press('KeyN'); page.click('[data-padreset]'); page.keyboard.press('KeyH'); page.keyboard.press('KeyN'); page.keyboard.press('KeyH')
    h = page.inner_text('#help')
    assert 'R2, R1 ali ✕' in h and '{' not in h and 'LB' not in h
    press(1)
    assert not page.is_visible('#help')
    # the break's questions: stick, D-pad and ✕ work them
    page.evaluate("() => { game.setMode('battle'); steps(3); game.openShop(); steps(3); }")
    assert page.evaluate('!!game.quiz') and '{' not in page.inner_text('#quiz') and '✕' in page.inner_text('.qhelp')
    assert not errors, errors
    b.close()
print('OK')
