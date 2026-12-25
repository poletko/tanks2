#!/usr/bin/env python3
"""V4's engine sounds: loudness, peaks and pitch of each at rest and at speed, and choosing one in the settings.

    python3 tools/engine_test.py [--webkit] [--wav DIR]      prints OK
"""
import functools
import http.server
import os
import sys
import threading
import wave

import numpy as np
from playwright.sync_api import sync_playwright

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Quiet, directory=ROOT))
threading.Thread(target=srv.serve_forever, daemon=True).start()
with sync_playwright() as p:
    b = p.webkit.launch() if '--webkit' in sys.argv else p.chromium.launch(
        executable_path='/usr/bin/google-chrome', args=['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'])
    page = b.new_page(viewport={'width': 1180, 'height': 740})
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.goto(f'http://127.0.0.1:{srv.server_port}/?city=ljubljana&map=1')
    page.wait_for_function('window.game && window.game.last', timeout=90000)
    level = {}
    for kind, corner in [(k, 'none') for k in ('original', 'diesel', 'turbine', 'electric', 'none')] + [('none', c) for c in ('original', 'gravel', 'soft')]:
        for v in (0, 1) if corner == 'none' else (1,):
            x = np.array(page.evaluate("async ([k, v, c]) => { const m = await import('/src/audio.js'); return Array.from(await m.renderEngine(k, v, c)); }", [kind, v, corner]))
            f = np.fft.rfftfreq(len(x), 1 / 48000)
            s = np.abs(np.fft.rfft(x * np.hanning(len(x)))) ** 2
            f2 = f ** 2       # A-weighting: how loud it is to the ear
            a = 12194 ** 2 * f2 ** 2 / ((f2 + 20.6 ** 2) * np.sqrt((f2 + 107.7 ** 2) * (f2 + 737.9 ** 2)) * (f2 + 12194 ** 2)) * 1.2589
            ear = 10 * np.log10((s * a ** 2).sum() / len(x) ** 2 * 5.33 + 1e-12)
            mid = f[np.searchsorted(np.cumsum(s * a ** 2), (s * a ** 2).sum() / 2)] if x.any() else 0
            level[kind, v] = ear
            print(f'{kind:9} corner {corner:9} speed {v}: {ear:6.1f} dB(A), peak {np.abs(x).max():.3f}, middle {mid:5.0f} Hz')
            assert np.abs(x).max() < 0.5 and np.isfinite(x).all()
            if '--wav' in sys.argv:
                d = sys.argv[sys.argv.index('--wav') + 1]
                os.makedirs(d, exist_ok=True)
                with wave.open(f'{d}/{kind}_{corner}_{v}.wav', 'wb') as w:
                    w.setnchannels(1); w.setsampwidth(2); w.setframerate(48000); w.writeframes((x * 60000).clip(-32767, 32767).astype('<i2').tobytes())
    page.keyboard.press('Space', delay=150)
    page.wait_for_timeout(700)
    kinds = lambda: page.evaluate('game.players.map(p => p.tank.engine?.kind)')
    first = kinds()
    page.keyboard.press('KeyN')
    page.click('[data-engine=turbine]')
    page.wait_for_timeout(300)
    page.screenshot(path='/tmp/engine.png')
    page.click('[data-corner=soft]')
    page.keyboard.press('KeyN')
    page.wait_for_timeout(400)
    print('chosen:', first, '->', kinds())
    if first != [None]:      # no sound device
        assert first == ['dieselgravel'] and kinds() == ['turbinesoft']
    page.reload()
    page.wait_for_function('window.game && window.game.last', timeout=90000)
    assert page.evaluate("import('/src/audio.js').then(m => m.sound.engineKind())") == 'turbinesoft'
    assert not errors, errors
    b.close()
print('OK')
