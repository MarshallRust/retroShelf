#!/bin/bash
# RetroShelf for Mac. Double-click to start (the first time: right-click, Open).
# The first time, it sets up RetroShelf's own copy of Python (.venv). Every
# time, it checks the computer this came from for a newer RetroShelf.
cd "$(dirname "$0")/launcher" || exit 1
echo "Starting RetroShelf. Keep this window open while you use it."
echo
stop() { echo; echo "$1"; read -r -p "Press Return to close."; exit 1; }

if [ ! -x .venv/bin/python ]; then
  PY=""
  for c in python3.14 python3.13 python3.12 python3.11 python3.10 python3; do
    if command -v "$c" >/dev/null 2>&1 && "$c" -c 'import sys; sys.exit(sys.version_info < (3, 10))' 2>/dev/null; then PY="$c"; break; fi
  done
  if [ -z "$PY" ] && command -v brew >/dev/null 2>&1; then
    echo "Installing Python with Homebrew..."
    brew install python@3.12 && PY="$(brew --prefix)/bin/python3.12"
  fi
  if [ -z "$PY" ]; then
    open "https://www.python.org/downloads/macos/"
    stop "RetroShelf needs Python 3.10 or newer. Install it from python.org (just opened), then open Start RetroShelf again."
  fi
  echo "Setting up RetroShelf's own copy of Python. This only happens once."
  "$PY" -m venv .venv || stop "Couldn't set up Python for RetroShelf."
fi

.venv/bin/python update.py
echo "Getting what RetroShelf needs. The first time takes a minute or two."
.venv/bin/python -m pip install --disable-pip-version-check -q -r requirements-core.txt \
  || stop "Something went wrong setting up RetroShelf. Check your internet connection and try again."
.venv/bin/python dev_server.py --open
echo
read -r -p "RetroShelf stopped. Press Return to close."
