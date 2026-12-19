"""Keeps track of which games are installed on this computer.

installed.json (in the install folder) remembers each game's file and how its
library described it, so installed games still show up and play when the
computer that shares them is off.
"""
import threading
from pathlib import Path

import store


class LocalLibrary:
    def __init__(self, install_folder: Path):
        self.root = Path(install_folder).expanduser()
        self.root.mkdir(parents=True, exist_ok=True)
        self.index_file = self.root / "installed.json"
        self._lock = threading.Lock()
        index = store.load(self.index_file, {})
        self.index = index if isinstance(index, dict) else {}

    def inside(self, path) -> bool:
        """Games are only ever written to, or deleted from, the install folder."""
        try:
            Path(path).resolve().relative_to(self.root.resolve())
            return True
        except ValueError:
            return False

    def path_for(self, game_id):
        entry = self.index.get(str(game_id))
        return Path(entry["path"]) if entry else None

    def is_installed(self, game_id) -> bool:
        p = self.path_for(game_id)
        return bool(p and p.exists())

    def add(self, game_id, console: str, path: Path, server_id: str = None, game: dict = None):
        with self._lock:
            self.index[str(game_id)] = {"console": console, "path": str(path), "server": server_id, "game": game}
            self._save()

    def remember(self, server_id: str, games: list):
        """Note how a library describes games that were installed before this was kept."""
        with self._lock:
            changed = False
            for g in games:
                entry = self.index.get(str(g["id"]))
                if entry and not entry.get("game"):
                    entry["server"], entry["game"] = server_id, g
                    changed = True
            if changed:
                self._save()

    def games_for(self, server_id: str) -> list:
        """Installed games from one library, as it last described them."""
        with self._lock:
            entries = list(self.index.values())
        return [dict(e["game"]) for e in entries
                if e.get("server") == server_id and e.get("game") and Path(e["path"]).exists()]

    def remove(self, game_id):
        with self._lock:
            p = self.path_for(game_id)
            if p and p.exists() and self.inside(p):
                p.unlink()
            self.index.pop(str(game_id), None)
            self._save()

    def _save(self):
        store.save(self.index_file, self.index)
