"""Local preview: the launcher UI backed by the games in ../library/roms.

    python3 dev_server.py          then open http://localhost:4000

No RomM, no Tailscale, no extra packages. It reads each disc's header for
its game ID, points covers at GameTDB, and treats every game as already on
this computer, so Play starts Dolphin if it's installed.
Stop it with Ctrl+C.
"""
import json
import platform
import re
import shutil
import subprocess
import zlib
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from metadata import cover_url, read_header

HERE = Path(__file__).parent
LIBRARY = HERE.parent / "library" / "roms"
PORT = 4000

# RomM folder names -> console keys the UI uses
FOLDER_TO_UI = {"wii": "wii", "ngc": "gc", "wiiu": "wiiu", "ps2": "ps2", "psx": "ps1", "psp": "psp"}
GAME_EXTS = {".iso", ".rvz", ".wbfs", ".gcm", ".wua", ".chd", ".cso"}


def pretty_title(filename: str) -> str:
    """'Legend of Zelda, The - Twilight Princess (USA) (Rev 2).nkit 2.iso'
       -> 'The Legend of Zelda: Twilight Princess'"""
    name = re.sub(r"\.nkit.*$|\.[a-z0-9]+$", "", filename, flags=re.I)
    name = re.sub(r"\s*\([^)]*\)", "", name).strip()
    main, _, sub = name.partition(" - ")
    m = re.match(r"^(.*), (The|A|An)$", main)
    if m:
        main = f"{m.group(2)} {m.group(1)}"
    return f"{main}: {sub}" if sub else main


def find_dolphin():
    candidates = {
        "Darwin": ["/Applications/Dolphin.app/Contents/MacOS/Dolphin"],
        "Windows": [r"C:\Program Files\Dolphin\Dolphin.exe"],
    }.get(platform.system(), [])
    found = [c for c in candidates if Path(c).exists()]
    return found[0] if found else shutil.which("dolphin-emu")


class LocalApi:
    def __init__(self):
        self.settings = {
            "server": "this computer (local preview)",
            "serverOnline": True,
            "hardwareTier": "Balanced",
            "installFolder": str(LIBRARY),
            "sensorBar": "Above TV",
            "controllers": {"dolphinbar": 0, "bluetoothWiimotes": 0, "gamepads": 0, "dolphinbarWrongMode": False},
            "perGame": {},
        }
        self.paths = {}

    def get_library(self):
        games = []
        for folder in sorted(p for p in LIBRARY.iterdir() if p.is_dir()):
            console = FOLDER_TO_UI.get(folder.name)
            if not console:
                continue
            for f in sorted(folder.iterdir()):
                if f.suffix.lower() not in GAME_EXTS or f.name.startswith("."):
                    continue
                game_id = zlib.crc32(f.name.encode()) % 1_000_000   # stable number per file
                self.paths[game_id] = f
                meta = read_header(f) if console in ("wii", "gc") else None
                games.append({
                    "id": game_id,
                    "title": pretty_title(f.name),
                    "console": console,
                    "sizeGB": f.stat().st_size / 1e9,
                    "players": None,
                    "controller": (f"Game ID {meta['id']}" if meta else "Gamepad"),
                    "installed": True,
                    "coverUrl": cover_url(meta) if meta else None,
                })
        return games

    def get_settings(self):
        return self.settings

    def save_settings(self, changes):
        self.settings.update(changes)
        return True

    def get_downloads(self):
        return {}

    def start_download(self, game_id):
        return False

    def cancel_download(self, game_id):
        return True

    def remove_game(self, game_id):
        return False   # the preview never deletes your files

    def launch_game(self, game_id, opts):
        dolphin = find_dolphin()
        path = self.paths.get(int(game_id))
        if not dolphin or not path:
            return False
        subprocess.Popen([dolphin, "-b", "-e", str(path)])
        return True


API = LocalApi()


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *a, **kw):
        super().__init__(*a, directory=str(HERE / "ui"), **kw)

    def do_GET(self):
        if self.path == "/api/ping":
            return self._json({"ok": True})
        return super().do_GET()

    def do_POST(self):
        name = self.path.removeprefix("/api/")
        method = getattr(API, name, None)
        if not self.path.startswith("/api/") or name.startswith("_") or not callable(method):
            return self._json({"error": "unknown method"}, 404)
        length = int(self.headers.get("content-length", 0))
        args = json.loads(self.rfile.read(length) or b"{}").get("args", [])
        try:
            self._json(method(*args))
        except Exception as e:
            self._json({"error": str(e)}, 500)

    def _json(self, data, status=200):
        body = json.dumps(data).encode()
        self.send_response(status)
        self.send_header("content-type", "application/json")
        self.send_header("content-length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, fmt, *args):
        if "/api/get_downloads" not in (args[0] if args else ""):
            super().log_message(fmt, *args)


if __name__ == "__main__":
    print(f"RetroShelf preview: http://localhost:{PORT}   (library: {LIBRARY})")
    ThreadingHTTPServer(("127.0.0.1", PORT), Handler).serve_forever()
