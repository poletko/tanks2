#!/usr/bin/env python3
"""Local web server for the game, with saving for the in-game editor.

Serves the project folder and adds:
    GET  /api/ping          -> {"ok": true}; the game shows the editor only when this answers
    POST /api/corrections   -> writes the JSON body to data/corrections.json (atomically)

It listens on 127.0.0.1 only, since it writes files.

    python3 tools/server.py [--port 8000] [--corrections PATH]
"""
import argparse
import functools
import http.server
import json
import os

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
MAX_BODY = 5 * 2 ** 20


class Handler(http.server.SimpleHTTPRequestHandler):
    corrections = os.path.join(ROOT, 'data', 'corrections.json')
    quiet = False

    def end_headers(self):
        self.send_header('Cache-Control', 'no-cache')   # edits to the code show up on reload
        super().end_headers()

    def log_message(self, *a):
        if not self.quiet:
            super().log_message(*a)

    def reply(self, code, obj):
        body = json.dumps(obj).encode()
        self.send_response(code)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.path == '/api/ping':
            return self.reply(200, {'ok': True})
        return super().do_GET()

    def do_POST(self):
        if self.path != '/api/corrections':
            return self.reply(404, {'error': 'not found'})
        length = int(self.headers.get('Content-Length') or 0)
        if length <= 0 or length > MAX_BODY:
            return self.reply(400, {'error': 'bad length'})
        try:
            data = json.loads(self.rfile.read(length))
            assert isinstance(data, dict) and isinstance(data.get('areas', []), list) \
                and isinstance(data.get('heights', {}), dict)
        except (ValueError, AssertionError):
            return self.reply(400, {'error': 'bad json'})
        tmp = self.corrections + '.tmp'
        with open(tmp, 'w') as f:
            json.dump(data, f, indent=1)
        os.replace(tmp, self.corrections)
        return self.reply(200, {'ok': True})


def make_server(port, corrections=None, quiet=False):
    cls = type('H', (Handler,), {'quiet': quiet, **({'corrections': corrections} if corrections else {})})
    handler = functools.partial(cls, directory=ROOT)
    return http.server.ThreadingHTTPServer(('127.0.0.1', port), handler)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--port', type=int, default=8000)
    ap.add_argument('--corrections', help='where to save editor corrections (default data/corrections.json)')
    args = ap.parse_args()
    srv = make_server(args.port, args.corrections)
    print(f'Igra: http://localhost:{args.port}  (urejevalnik: F2)')
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == '__main__':
    main()
