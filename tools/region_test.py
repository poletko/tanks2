#!/usr/bin/env python3
"""V3.2: switching between Ljubljana and Želiv: buttons, K, L3, settings; size and start kept for each; not during a game.
With --old LJUBLJANA_V3_FOLDER ZELIV_FOLDER also: every map is what it was in the versions this was joined from.
    python3 tools/region_test.py [--webkit] [--shots DIR] [--old V3 V4]      prints OK"""
import functools, http.server, json, os, sys, threading
from playwright.sync_api import sync_playwright
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
def serve(root):
    s = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Quiet, directory=root)); threading.Thread(target=s.serve_forever, daemon=True).start()
    return f'http://127.0.0.1:{s.server_port}/'
arg = lambda n, k=1: sys.argv[sys.argv.index(n) + k] if n in sys.argv else None
READY = 'window.game && window.game.last && !window.game.loading'
FAKE = """window.fake = { id: 'Wireless Controller (Vendor: 054c)', index: 0, connected: true, mapping: 'standard', axes: [0,0,0,0], buttons: Array.from({length: 18}, () => ({pressed: false, value: 0})) };
navigator.getGamepads = () => [window.fake];"""
with sync_playwright() as p:
    b = p.webkit.launch() if '--webkit' in sys.argv else p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'])
    errors = []
    if '--old' in sys.argv:
        READ = """() => { const g = game, m = g.map, h = o => { let a = 7; for (const c of JSON.stringify(o)) a = (a * 31 + c.charCodeAt(0)) >>> 0; return a; };
          const lo = m.lox ?? m.lo, loy = m.loy ?? m.lo, hi = m.hix ?? m.hi, hiy = m.hiy ?? m.hi, spots = [];
          const [cx, cy] = g.starts.fixed[0].slice(1, 3); for (let i = 0; i < 900; i++) { const x = cx - 230 + 7.3 * i % 460, y = cy - 230 + 11.9 * i % 460; spots.push(['tank','shot','water'].map(f => +m[f].at(x, y).toFixed(2)).concat(g.reachable(x, y) ? 1 : 0)); }
          return { km: m.km, box: [lo, loy, hi, hiy], cam: [Math.round(g.cam.x / 3), Math.round(g.cam.y / 3)], houses: m.buildings.length, spots: h(spots), tracks: g.race.tracks.map(t => [t.name, t.length, h(t.pts)]), foot: [g.castle.foot.length, h(g.castle.foot.map(q => [q.x, q.y, q.segment].join()).sort())], ring: h(g.castle.centre()),
            print: g.castle.areas.length, starts: g.starts.fixed.map(q => q.slice(0, 3)), all: [g.starts.all.length, h(g.starts.all)], credit: m.attribution,
            pads: Object.keys(padKeys.buttons).filter(q => q !== 'map'), modes: [...document.querySelectorAll('[data-mode]')].map(q => q.dataset.mode), sound: document.querySelectorAll('#settings button').length }; }"""
        new = serve(ROOT)
        for city, old, sizes in (('ljubljana', serve(arg('--old')), (1, 3, 8)), ('zeliv', serve(arg('--old', 2)), (1, 3, 8, 20))):
            for km in sizes:
                r = []
                for url in (old + f'?map={km}', new + f'?city={city}&map={km}'):
                    pg = b.new_page(viewport={'width': 1000, 'height': 700}); pg.goto(url); pg.wait_for_function(READY, timeout=120000)
                    pg.evaluate('game.renderer.setAnimationLoop(null)'); pg.wait_for_timeout(300); r.append(pg.evaluate(READ)); pg.close()
                diff = [k for k in r[0] if r[0][k] != r[1][k]]
                print(city, km, 'km: tracks', len(r[1]['tracks']), 'walls', r[1]['foot'][0], 'places', r[1]['all'][0], 'different:', diff or 'nothing', flush=True)
                for k in diff: print('   ', k, str(r[0][k])[:200], '|', str(r[1][k])[:200])
                assert set(diff) <= {'houses'} , diff      # how many houses are loaded depends on the moment
    U = serve(ROOT)
    page = b.new_context(viewport={'width': 1194, 'height': 790}).new_page(); page.on('pageerror', lambda e: errors.append(str(e)))
    page.add_init_script(FAKE)
    name = lambda: page.evaluate('document.title.split("- ")[1]')
    def settled(want):
        page.wait_for_function(f'document.title.endsWith("{want}") && {READY}', timeout=120000); page.wait_for_timeout(500)
    def shot(n):
        if arg('--shots'): os.makedirs(arg('--shots'), exist_ok=True); page.wait_for_timeout(2500); page.screenshot(path=f"{arg('--shots')}/{n}.png", timeout=120000)
    def pad(i):
        page.evaluate(f'fake.buttons[{i}] = {{pressed: true, value: 1}}'); page.wait_for_timeout(900)
        try: page.evaluate(f'fake.buttons[{i}] = {{pressed: false, value: 0}}')
        except Exception: pass
    page.goto(U); settled('Ljubljana'); assert page.evaluate('game.map.km') == 3; shot('start_ljubljana')
    assert page.evaluate('[...document.querySelectorAll("#maps [data-map]")].map(q => q.dataset.map).join()') == '1,3,8'
    page.click('#maps [data-map="1"]'); page.wait_for_function('window.game && game.last && game.map.km === 1', timeout=120000)
    page.click('#regions [data-region="zeliv"]'); settled('Želiv'); assert page.evaluate('game.map.km') == 3
    assert page.evaluate('[...document.querySelectorAll("#maps [data-map]")].map(q => q.dataset.map).join()') == '1,3,8,20'
    page.click('#maps [data-map="20"]'); page.wait_for_function('window.game && game.last && game.map.km === 20', timeout=120000); page.wait_for_timeout(500); shot('start_zeliv')
    page.keyboard.press('Digit3'); page.wait_for_timeout(500)
    page.keyboard.press('KeyK'); settled('Ljubljana'); assert page.evaluate('game.map.km') == 1      # its own size
    pad(10); settled('Želiv'); assert page.evaluate('[game.map.km, game.starts.index]') == [20, 2]      # and start
    # not while somebody plays Bitka; in another mode's lobby yes, and the mode stays
    page.evaluate("game.join('kb1')"); page.keyboard.press('KeyK'); pad(10); assert name() == 'Želiv' and page.evaluate('game.players.length') >= 1
    page.evaluate('[...game.players].forEach(q => game.leave(q))')
    for mode in ('race', 'coop', 'castle'):
        page.wait_for_function(READY, timeout=60000); page.evaluate(f"game.setMode('{mode}')"); page.wait_for_function(f"game.mode === '{mode}' && !game.loading", timeout=60000)
        was = name(); page.keyboard.press('KeyK'); settled('Ljubljana' if was == 'Želiv' else 'Želiv')
        page.wait_for_function(f"game.mode === '{mode}' && !game.loading", timeout=60000); shot(f'{mode}_{name()}')
        page.evaluate("game.join('kb1')"); page.evaluate('game.startOrAbort()'); page.wait_for_timeout(200); here = name(); page.keyboard.press('KeyK'); page.wait_for_timeout(700); assert name() == here
        page.evaluate("mode => { game.mode === 'castle' ? game.castle.enter() : game.abortRace(); [...game.players].forEach(q => game.leave(q)); }", mode)
    # settings: always possible; the key and button can be changed
    page.evaluate("game.setMode('battle')"); page.wait_for_timeout(500); page.keyboard.press('KeyN'); shot('settings')
    assert page.is_visible('[data-key="all.map"]') and page.is_visible('[data-pad="map"]')
    was = name(); page.click(f"#settings [data-region]:not(.on)"); settled('Ljubljana' if was == 'Želiv' else 'Želiv')
    # an L3 that already does something else keeps it
    page.evaluate("localStorage.setItem('tromostovje.v4.pad', JSON.stringify({ map: { fire: [7], cycle: [4], y: [10] }, dpad: true }))"); page.reload(); page.wait_for_function(READY, timeout=120000)
    assert page.evaluate('[padKeys.buttons.map.length, padKeys.buttons.y[0]]') == [0, 10]
    assert not errors, errors
    b.close()
print('OK')
