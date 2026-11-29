"""Keeps track of which games are installed on this PC."""
import json
from pathlib import Path


class LocalLibrary:
    def __init__(self, install_folder: Path):
        self.root = install_folder.expanduser()
        self.root.mkdir(parents=True, exist_ok=True)
        self.index_file = self.root / "installed.json"
        self.index = json.loads(self.index_file.read_text()) if self.index_file.exists() else {}

    def path_for(self, game_id: int):
        entry = self.index.get(str(game_id))
        return Path(entry["path"]) if entry else None

    def is_installed(self, game_id: int) -> bool:
        p = self.path_for(game_id)
        return bool(p and p.exists())

    def add(self, game_id: int, console: str, path: Path):
        self.index[str(game_id)] = {"console": console, "path": str(path)}
        self._save()

    def remove(self, game_id: int):
        p = self.path_for(game_id)
        if p and p.exists():
            p.unlink()
        self.index.pop(str(game_id), None)
        self._save()

    def _save(self):
        self.index_file.write_text(json.dumps(self.index, indent=2))
