#!/usr/bin/env python3
"""V4.0.4: zombies start somewhere else every game; tanks under roofs and beyond the screen are shown. Needs playwright.

    python3 tools/find_test.py [--webkit] [--shots DIR]      prints OK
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
with sync_playwright() as p:
    b = p.webkit.launch() if '--webkit' in sys.argv else p.chromium.launch(
        executable_path='/usr/bin/google-chrome', args=['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'])
    for km in (1, 3):
        page = b.new_page(viewport={'width': 1180, 'height': 740})
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.goto(f'http://127.0.0.1:{srv.server_port}/?city=zeliv&map={km}')
        page.wait_for_function('window.game && window.game.last', timeout=90000)
        page.evaluate("""() => { game.renderer.setAnimationLoop(null); window.sleep = ms => new Promise(r => setTimeout(r, ms)); game.join('kb1'); game.join('kb2');
          window.frames = async n => { for (let i = 0; i < n; i++) { game.quizClock = 0; game.frame(game.last + 16); await sleep(i % 4 ? 0 : 25); } };
          window.ready = async () => { while (game.loading) await sleep(20); }; }""")
        # ---- zombies: ten games, ten places; everybody on the screen, alive, on open ground, and still so a while later
        r = page.evaluate("""async () => { const out = []; game.setMode('coop'); await ready();
          for (let k = 0; k < 10; k++) { game.startOrAbort(); await ready(); const c = game.coop, s0 = c.state, [x, y] = c.route.pts[0];
            for (let i = 0; i < 60; i++) game.update(1 / 60);
            const [x0, y0, x1, y1] = c.bounds();
            out.push({ x, y, track: game.race.index, s: s0 + c.state, crushed: c.crushed, on: game.players.every(p => p.tank?.alive && p.tank.x > x0 && p.tank.x < x1 && p.tank.y > y0 && p.tank.y < y1 && game.map.tank.at(p.tank.x, p.tank.y) > 0.9),
              ahead: (() => { const [a, b] = c.at(0), [d, e] = c.at(12), t = game.players[0].tank; return (d - a) * Math.cos(t.angle) + (e - b) * Math.sin(t.angle) > 0; })() });
            for (const p of game.players) if (p.tank?.alive) game.killTank(p.tank); game.update(1 / 60); out[out.length - 1].s += c.state; }
          return out; }""")
        places = {(round(q['x'] / 40), round(q['y'] / 40)) for q in r}
        print(km, 'km:', len(places), 'places in 10 games, tracks', [q['track'] + 1 for q in r])
        assert len(places) >= 9 and len({q['track'] for q in r}) >= 4
        assert all(q['s'] == 'playplayover' and q['on'] and q['ahead'] and not q['crushed'] for q in r), r
        # a chosen track stays chosen, only the place on it changes
        r = page.evaluate("""async () => { const out = []; game.selectTrack(3); await ready(); for (let k = 0; k < 5; k++) { game.startOrAbort(); await ready(); out.push([game.race.index, ...game.coop.route.pts[0]]);
            game.startOrAbort(); await ready(); } return out; }""")
        assert all(q[0] == 3 for q in r) and len({(round(q[1]), round(q[2])) for q in r}) >= 4, r
        # ---- under a roof: along a passage of the first map, and not in the open street beside a wall
        page.evaluate("async () => { game.setMode('battle'); await ready(); await frames(5); }")
        r = page.evaluate("""async () => { const m = game.map, t = game.players[0].tank, o = game.players[1].tank, found = [], yards = []; let open = 0, wrong = 0; const pip = (await import('/src/map.js')).pointInPolygon;
          for (let i = 0; i < 400000 && (found.length < 30 || yards.length < 30); i++) { const x = 1000 + Math.random() * 200, y = -600 + Math.random() * 200;
            if (m.tank.at(x, y) < 1.1 || m.water.at(x, y) < 1) continue; const q = game.destruction.buildingAt(x, y, 0); if (q < 0) continue;
            const yard = m.buildings[q].i.some(r => pip(x, y, r)); if (m.tank.at(x, y) > (yard ? 4 : 1.1)) (yard ? yards : found).push([x, y]); }
          let inYard = 0; for (const [x, y] of yards) { t.x = x; t.y = y; game.cam.x = x; game.cam.y = y; game.cam.view = 120; t.roofedAt = null; if (game.roofed(t)) inYard++; }
          let hits = 0; for (const [x, y] of found) { t.x = x; t.y = y; game.cam.x = x; game.cam.y = y; game.cam.view = 120; t.roofedAt = null; if (game.roofed(t)) hits++; }
          for (let i = 0; i < 4000 && open < 300; i++) { const x = 300 + Math.random() * 400, y = 350 + Math.random() * 300; if (m.tank.at(x, y) < 1.2) continue; let d = 1;
            if (game.destruction.buildingAt(x, y, 1.5) >= 0) continue; open++; t.x = x; t.y = y; game.cam.x = x; game.cam.y = y; t.roofedAt = null; if (game.roofed(t)) wrong++; }
          const a = performance.now(); for (let i = 0; i < 300; i++) { t.x = (found[i % found.length] || yards[0])[0] + 60; t.roofedAt = null; game.roofed(t); } const ms = (performance.now() - a) / 300; if (!found.length) found.push(yards[0]);
          [t.x, t.y] = found[0]; o.x = t.x; o.y = t.y; const free = game.freeNear(t.x, t.y, [t]); [o.x, o.y] = free; t.angle = 0.6; t.turret = 1.4; game.cam.x = t.x; game.cam.y = t.y; t.invuln = o.invuln = 0;
          return { yards: yards.length, inYard, found: found.length, hits, open, wrong, ms }; }""")
        print('   roofs:', r)
        assert r['wrong'] == 0 and r['inYard'] == 0 and r['ms'] < 1
        page.evaluate('frames(40)')
        if shots:
            os.makedirs(shots, exist_ok=True)
            page.screenshot(path=f'{shots}/roof{km}.png')
        # ---- beyond the edge of the screen
        r = page.evaluate("""() => { const out = [], t = game.players[1].tank, [hw, hh] = game.halfView(game.cam.view); game.cam.x = 500; game.cam.y = 500;
          game.players[0].tank.x = 500; game.players[0].tank.y = 500;
          for (const [dx, dy] of [[0, 0], [hw + 40, 0], [-hw - 40, 0], [0, hh + 40], [0, -hh - 40], [hw + 90, hh + 60]]) { t.x = 500 + dx; t.y = 500 + dy; game.hud.drawArrows(game);
            const a = [...document.querySelectorAll('#arrows > div')].map(e => { const b = e.getBoundingClientRect(); return [b.left, b.top, e.firstChild.style.transform, e.textContent]; }); out.push(a); }
          return out; }""")
        print('   arrows:', [q[0] if q else None for q in r][1:3], '...')
        assert [len(q) for q in r] == [0, 1, 1, 1, 1, 1]
        assert r[1][0][0] > 1000 and r[2][0][0] < 260 and r[3][0][1] < 150 and r[4][0][1] > 600 and all(0 < q[0][0] < 1180 and 0 < q[0][1] < 740 for q in r[1:])
        if shots:
            page.screenshot(path=f'{shots}/arrow{km}.png')
        assert not errors, errors
        page.close()
    b.close()
print('OK')
