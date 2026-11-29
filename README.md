# RetroShelf

A private, Plex-style library for games I own. A home server holds the
library, and friends use the launcher to browse it, download games and
play them in the right emulator with sensible settings already in place.

## How the pieces fit

```
retroShelf/
├── launcher/          The desktop app friends install (Python + pywebview)
│   ├── app.py         Opens the window and exposes the Python API to the UI
│   ├── romm_client.py Talks to the RomM server (game list, covers, downloads)
│   ├── downloader.py  Background downloads with progress
│   ├── library.py     Tracks which games are installed on this PC
│   ├── emulators.py   Starts Dolphin, Cemu, etc. with the right settings
│   └── ui/index.html  The front end
├── server/            Runs on the dedicated laptop (Ubuntu + Docker)
│   ├── docker-compose.yml   RomM + MariaDB
│   ├── .env.example         Copy to .env and fill in
│   └── scripts/             ingest.py (compress + file new dumps), backup.sh
├── installer/         Windows installer (Inno Setup), built last
├── docs/              Plan and notes
└── library/           Local test copy of the game library (not in git)
    ├── incoming/      Drop fresh dumps here
    └── roms/<console>/
```

## Running the launcher (dev)

```
cd launcher
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
cp config.example.json config.json
python app.py
```

Until the server is up, the UI runs on its built-in sample data.
