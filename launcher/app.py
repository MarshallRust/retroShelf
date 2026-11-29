"""RetroShelf launcher: opens ui/index.html and gives it a Python API.

Every public method on Api is callable from the page as
window.pywebview.api.<name>(...). The method names match the mock API at
the top of ui/index.html, so the page works the same either way.
"""
import json
from pathlib import Path

import webview

from downloader import Downloader
from emulators import LAUNCHERS
from library import LocalLibrary
from romm_client import RommClient

HERE = Path(__file__).parent
CONFIG_FILE = HERE / "config.json"

# RomM platform slugs -> the console keys the UI uses
ROMM_TO_UI = {"wii": "wii", "ngc": "gc", "wiiu": "wiiu", "ps2": "ps2", "psx": "ps1", "psp": "psp"}
UI_TO_ROMM = {v: k for k, v in ROMM_TO_UI.items()}


def load_config():
    if not CONFIG_FILE.exists():
        CONFIG_FILE.write_text((HERE / "config.example.json").read_text())
    return json.loads(CONFIG_FILE.read_text())


class Api:
    def __init__(self):
        self.cfg = load_config()
        self.romm = RommClient(self.cfg["server_url"], self.cfg["romm_user"], self.cfg["romm_password"])
        self.local = LocalLibrary(Path(self.cfg["install_folder"]))
        self.downloads = Downloader()
        self.games = {}            # id -> RomM record, filled by get_library
        self.server_online = False

    # ---- library ----
    def get_library(self):
        try:
            roms = self.romm.roms()
            self.server_online = True
        except Exception as e:
            print("Can't reach RomM:", e)
            self.server_online = False
            return []
        out = []
        for r in roms:
            console = ROMM_TO_UI.get(r.get("platform_slug"))
            if not console:
                continue
            self.games[r["id"]] = r
            out.append({
                "id": r["id"],
                "title": r.get("name") or r.get("fs_name_no_ext") or r.get("fs_name"),
                "console": console,
                "sizeGB": (r.get("fs_size_bytes") or 0) / 1e9,
                "players": "1",                      # TODO: from metadata if RomM has it
                "controller": "Gamepad",
                "installed": self.local.is_installed(r["id"]),
                "coverUrl": self._cover(r),
            })
        return out

    def _cover(self, r):
        path = r.get("url_cover") or r.get("path_cover_large")
        if not path:
            return None
        return path if path.startswith("http") else self.cfg["server_url"].rstrip("/") + "/" + path.lstrip("/")

    # ---- downloads ----
    def start_download(self, game_id):
        r = self.games[game_id]
        response = self.romm.download_stream(game_id, r["fs_name"])
        console = ROMM_TO_UI[r["platform_slug"]]
        dest = self.local.root / console / r["fs_name"]
        total = int(response.headers.get("content-length", 0)) or r.get("fs_size_bytes", 0)
        self.downloads.start(game_id, response, dest, total,
                             on_done=lambda gid, path: self.local.add(gid, console, path))
        return True

    def cancel_download(self, game_id):
        self.downloads.cancel(game_id)
        return True

    def get_downloads(self):
        return self.downloads.snapshot()

    def remove_game(self, game_id):
        self.local.remove(game_id)
        return True

    # ---- playing ----
    def launch_game(self, game_id, opts):
        path = self.local.path_for(game_id)
        console = self.local.index[str(game_id)]["console"]
        launcher = LAUNCHERS.get(UI_TO_ROMM.get(console, console))
        if not launcher:
            return False
        exe = Path(self.cfg["emulators"]["dolphin"])
        user_dir = HERE / "emulator-data" / "dolphin"
        launcher(exe, user_dir, path, opts)
        return True

    # ---- settings ----
    def get_settings(self):
        return {
            "server": self.cfg["server_url"].split("//")[-1],
            "serverOnline": self.server_online,
            "hardwareTier": self.cfg["hardware_tier"],
            "installFolder": self.cfg["install_folder"],
            "sensorBar": self.cfg["sensor_bar"],
            "controllers": {"dolphinbar": 0, "bluetoothWiimotes": 0, "gamepads": 0, "dolphinbarWrongMode": False},  # TODO: hidapi detection
            "perGame": self.cfg.get("per_game", {}),
        }

    def save_settings(self, changes):
        keys = {"hardwareTier": "hardware_tier", "installFolder": "install_folder", "sensorBar": "sensor_bar", "perGame": "per_game"}
        for k, v in changes.items():
            if k in keys:
                self.cfg[keys[k]] = v
        CONFIG_FILE.write_text(json.dumps(self.cfg, indent=2))
        return True


if __name__ == "__main__":
    import sys
    # --demo: run the UI on its built-in sample games, no server needed
    demo = "--demo" in sys.argv
    webview.create_window("RetroShelf", str(HERE / "ui" / "index.html"),
                          js_api=None if demo else Api(),
                          width=1280, height=820, min_size=(800, 560))
    webview.start()
