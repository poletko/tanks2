#!/usr/bin/env python3
"""V4's bigger maps in a browser: loading, every mode, falling houses, long drives, the overview. Needs playwright.

    python3 tools/v4_test.py [--webkit] [--km 1|3|8|20] [--shots DIR]      prints OK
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
ap.add_argument('--km', type=int, default=3)
ap.add_argument('--shots')
ap.add_argument('--city', default='zeliv', choices=('ljubljana', 'zeliv'))
ap.add_argument('--races', type=int, default=10)
args = ap.parse_args()


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Quiet, directory=ROOT))
threading.Thread(target=srv.serve_forever, daemon=True).start()
URL = f'http://127.0.0.1:{srv.server_port}/'
HELP = """() => {
  window.sleep = ms => new Promise(r => setTimeout(r, ms));
  // n steps of the game with the city loading as it does in frame(), but nothing drawn
  window.run = async (n, each) => { const g = game; for (let i = 0; i < n; i++) {
    if (each && each(i) === false) return i;
    g.quizClock = 0; g.quiz = null; g.update(1 / 60); g.map.city?.update(g.cam.x, g.cam.y, ...g.halfView(g.cam.view), 1 / 60);
    if (i % 5 === 0) await sleep(4); } g.hud.update(g); return n; };
  window.until = async f => { for (let i = 0; i < 600; i++) { if (f()) return true; await run(1); await sleep(15); } throw new Error('timeout: ' + f); };
  window.mode = async m => { game.setMode(m); await until(() => game.mode === m && !game.loading); };
}"""

with sync_playwright() as p:
    b = p.webkit.launch() if args.webkit else p.chromium.launch(
        executable_path='/usr/bin/google-chrome', args=['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'])
    page = b.new_page(viewport={'width': 1180, 'height': 740})
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.goto(URL + f'?city={args.city}&map=' + ('3' if args.km == 1 else '1'))
    page.wait_for_function('window.game && window.game.last', timeout=90000)
    # the map is chosen by the button, and remembered
    page.click(f'#maps [data-map="{args.km}"]')
    page.wait_for_function(f'window.game && window.game.last && window.game.map.km === {args.km}', timeout=90000)
    page.evaluate('game.renderer.setAnimationLoop(null)')
    page.evaluate(HELP)

    def shot(name):
        if args.shots:
            os.makedirs(args.shots, exist_ok=True)
            page.evaluate('async () => { for (let i = 0; i < 40; i++) { game.frame(game.last + 1); await sleep(30); } }')
            page.screenshot(path=f'{args.shots}/{name}.png', timeout=120000)

    # ---- a drive: to the edge of the map in a straight line of jumps, never without ground under it
    page.keyboard.down('Space'); page.evaluate('run(3)'); page.keyboard.up('Space'); page.evaluate('run(3)')
    drive = page.evaluate("""async () => {
      const t = () => game.players[0].tank, m = game.map; let holes = 0, far = 0;
      const pad = [...game.input.pads.values()].find(p => p.id === game.players[0].padId);
      game.players[0].tank.x = 512; game.players[0].tank.y = 512;
      for (let k = 0; k < Math.min(m.hix - 512, 6000) / 1.4; k++) {   // 1.4 m a step is a tank with turbo and catch-up
        const x = Math.min(m.hix - 20, 512 + k * 1.4), y = 512 + Math.sin(k / 200) * 200;
        game.cam.x = x; game.cam.y = y; game.cam.view = 220;
        m.city.update(x, y, ...game.halfView(220), 1 / 60);
        await sleep(k % 2 ? 0 : 16);
        const q = m.city.around(x, y, x, y)[0]; if (q && !q.ready) holes++;
        far = Math.max(far, x);
      }
      return { holes, far, ready: m.city.grid.filter(t => t && t.ready).length, drawn: m.city.grid.filter(t => t && t.mesh).length, houses: m.buildings.length };
    }""")
    print('drive', drive)
    assert drive['holes'] == 0

    # ---- everyone to another place, by a click on the overview
    page.evaluate('until(() => !game.loading)')
    page.click('#minimap')
    assert page.is_visible('#overview canvas') and page.evaluate('!!game.paused')
    shot('overview')
    box = page.locator('#overview canvas').bounding_box()
    page.mouse.click(box['x'] + box['width'] * 0.3, box['y'] + box['height'] * 0.35)
    page.evaluate('until(() => !game.loading)')
    at = page.evaluate('run(5).then(() => [game.players[0].tank.x, game.players[0].tank.y, game.map.lox + game.map.size * 0.3, game.map.hiy - (game.map.hiy - game.map.loy) * 0.35, game.map.tank.at(game.players[0].tank.x, game.players[0].tank.y)])')
    print('travelled to', [round(v) for v in at])
    assert abs(at[0] - at[2]) < 250 and abs(at[1] - at[3]) < 250 and at[4] > 1

    # ---- destroyed in Bitka: back where it was destroyed, beside whoever stands there, wherever the camera has gone
    r = page.evaluate("""async () => { const g = game; g.join('kb2'); const [a, b] = g.players, out = [], y0 = a.tank.y; await run(2);
      for (const go of [0, 60, 400]) {
        const spot = g.freeNear(a.tank.x + 30, y0, [a.tank]); b.tank.x = spot[0]; b.tank.y = spot[1]; b.tank.invuln = 0;
        g.killTank(b.tank, a.tank); await run(20);
        const q = go ? g.freeNear(spot[0] - go, spot[1]) : spot; a.tank.x = q[0]; a.tank.y = q[1];
        await run(200); if (!b.tank || !b.tank.alive) throw new Error('not back');
        out.push([go, Math.hypot(b.tank.x - spot[0], b.tank.y - spot[1]), Math.hypot(b.tank.x - a.tank.x, b.tank.y - a.tank.y), g.map.tank.at(b.tank.x, b.tank.y)]);
        await run(150); }
      g.leave(b); return out; }""")
    print('back where destroyed: [others gone m, from the spot, from the other tank, room]', [[round(v, 1) for v in q] for q in r])
    assert r[0][1] < 12 and r[0][2] > 5 and r[1][1] < 1 and r[2][2] < 400 and all(q[3] > 1 for q in r)

    # ---- a house on the far side falls, opens the way, survives being out of sight, and rises again
    fell = page.evaluate("""async () => {
      const g = game, m = g.map, d = g.destruction; let [cx, cy] = [g.cam.x, g.cam.y];
      let i = -1, best = 1e9;
      m.buildings.forEach((b, k) => { const [x0, y0, x1, y1] = d.bounds[k], x = (x0 + x1) / 2, y = (y0 + y1) / 2, r = Math.hypot(x - cx, y - cy);
        if (r < best && r > 15 && b.o.length === 1 && !b.i.length && m.tank.at(x, y) < -2 && d.buildingAt(x, y, 0) === k) { best = r; i = k; } });
      const [x0, y0, x1, y1] = d.bounds[i], x = (x0 + x1) / 2, y = (y0 + y1) / 2, before = m.tank.at(x, y);
      for (let k = 0; k < 40 && d.state[i].phase === 'standing'; k++) d.hit(x, y);
      [cx, cy] = [x + 20, y]; for (let k = 0; k < 300 && !m.city.drawn(i); k++) { m.city.update(cx, cy, 200, 110, 0.02); await sleep(5); }   // houses are far apart here
      const tallest = () => { const [q, n] = m.city.drawn(i), r = q.ranges[n]; return q.walls.geometry.attributes.position.getZ(r.wallStart + 2); };
      for (const p of g.players) if (p.tank) { p.tank.x = cx + 10; p.tank.y = cy; } g.cam.x = cx; g.cam.y = cy;
      await run(100);
      const open = m.tank.at(x, y), low = tallest();
      g.cam.x = cx + (cx > 512 ? -1100 : 1100);
      for (let k = 0; k < 130; k++) { m.city.update(g.cam.x, g.cam.y, 200, 110, 0.02); await sleep(2); }
      const gone = m.city.drawn(i) === null;
      for (let k = 0; k < 200 && !m.city.drawn(i); k++) { m.city.update(cx, cy, 200, 110, 0.02); await sleep(5); }
      const back = tallest();
      d.restoreAll();
      return { best, before, open, low, gone, back, again: m.tank.at(x, y), up: tallest() };
    }""")
    print('house', {k: round(v, 1) if not isinstance(v, bool) else v for k, v in fell.items()})
    assert fell['before'] < -1 and fell['open'] > 0 and fell['low'] < 0.1 and fell['gone'] and fell['back'] < 0.1 and fell['up'] > 2
    assert abs(fell['again'] - fell['before']) < 0.3

    # ---- races: a bot round each of the map's tracks, once; nobody may get stuck, drown or lack ground
    page.evaluate("mode('race')")
    assert page.evaluate('game.race.tracks.length') == (20 if args.city == 'ljubljana' else 10)
    laps = []
    for k in range(args.races):
        page.evaluate(f'(async () => {{ game.selectTrack({k}); await until(() => !game.loading && game.race.index === {k}); }})()')
        r = page.evaluate("""async () => {
          const g = game, r = g.race; r.laps = 1; g.startRace(); const tr = r.track, p = g.players[0], s0 = g.splashes || 0;
          const pad = g.pad(p), look = 4; let unready = 0;
          const real = g.pad.bind(g);
          g.pad = q => { const o = real(q); if (q !== p) return o; const t = p.tank; if (!t) return o;
            const i = r.nearest(t.x, t.y, Math.max(0, bot.at - 3), Math.min(tr.n, bot.at + 14)); bot.at = i;
            const q2 = tr.pts[(i + look) % tr.n], a = Math.atan2(q2[1] - t.y, q2[0] - t.x);
            return { ...o, move: [Math.cos(a), -Math.sin(a)], held: new Set(), pressed: new Set(), rumble() {}, aim: null, turretRot: 0 }; };
          const bot = { at: 0 };
          let old = -1;
          const n = await run(60 * 200, () => { if (p.race.lap >= 0 && old < 0) { bot.at = 0; old = 0; } if (p.race.lap < 0) bot.at = 0;
            if (p.race.lap >= 0 && bot.at > tr.n - 6) bot.at = tr.n - 6;
            return r.state !== 'done' && p.race.finished == null; });
          delete g.pad; const out = { name: tr.name, time: p.race.finished, splash: (g.splashes || 0) - s0, at: bot.at, n: tr.n }; g.abortRace(); return out; }""")
        laps.append(r)
        if k == 0:
            shot('race')
    for r in laps:
        print('race', r['name'], round(r['time'] or 0, 1), 's', r['splash'], 'splashes', r['at'], '/', r['n'])
    assert all(r['time'] for r in laps)

    # ---- zombies on a far route, then the castle, back where it always was
    page.evaluate("mode('coop')")
    page.evaluate('(async () => { game.selectTrack(4); await until(() => !game.loading && game.race.index === 4); game.startCoop(); })()')
    z = page.evaluate("""async () => { const g = game; await run(60 * 40, () => { const [x, y] = g.coop.centre(); for (const p of g.players) if (p.tank) { p.tank.hp = 5; if (!p.tank.carried) [p.tank.x, p.tank.y] = [x, y]; } return g.coop.state === 'play'; });
      return { d: g.coop.d, spawned: g.coop.spawned, alive: g.coop.zombies.length, state: g.coop.state, holes: g.coop.zombies.filter(q => !g.map.city.around(q.x, q.y, q.x, q.y)[0]?.ready).length }; }""")
    print('zombies', z)
    assert z['spawned'] > 5 and z['holes'] == 0
    shot('zombies')
    page.evaluate('game.abortRace()')
    page.evaluate("mode('castle')")
    c = page.evaluate("""async () => { const g = game; g.startOrAbort(); await run(30); const before = g.castle.state; g.startOrAbort(); await run(60 * 12);
      const i = g.castle.main, d = g.map.city.drawn(i), [q, n] = d; return { before, state: g.castle.state, monsters: g.castle.zombies.length,
      low: q.walls.geometry.attributes.position.getZ(q.ranges[n].wallStart + 2), x: g.cam.x, y: g.cam.y }; }""")
    print('castle', c)
    assert c['before'] == 'prepare' and c['state'] == 'wave' and c['monsters'] > 0 and c['low'] < 9 and abs(c['x'] - (671 if args.city == 'ljubljana' else 597)) < 120
    shot('castle')
    page.evaluate('game.startOrAbort()')
    page.evaluate("mode('battle')")
    page.evaluate('run(30)')
    assert page.evaluate('game.players[0].tank.alive')
    assert not errors, errors
    b.close()
print('OK')
