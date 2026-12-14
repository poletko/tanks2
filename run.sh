#!/bin/sh
# Serve the game at http://localhost:8000, with saving for the in-game editor (F2).
# Controllers need https or localhost, so for an iPad host it on https (e.g. GitHub Pages).
cd "$(dirname "$0")"
exec python3 tools/server.py "$@"
