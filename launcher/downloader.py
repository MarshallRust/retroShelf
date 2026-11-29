"""Background downloads with progress, one thread per game."""
import threading
import time
from pathlib import Path


class Downloader:
    def __init__(self):
        self.active = {}          # game_id -> {"progress": 0..1, "speedMBs": float}
        self._cancel = set()
        self._lock = threading.Lock()

    def start(self, game_id, response, dest: Path, total_bytes: int, on_done):
        with self._lock:
            self.active[game_id] = {"progress": 0.0, "speedMBs": 0.0}
        threading.Thread(target=self._run, args=(game_id, response, dest, total_bytes, on_done), daemon=True).start()

    def cancel(self, game_id):
        self._cancel.add(game_id)

    def snapshot(self):
        with self._lock:
            return {k: dict(v) for k, v in self.active.items()}

    def _run(self, game_id, response, dest, total, on_done):
        dest.parent.mkdir(parents=True, exist_ok=True)
        part = dest.with_suffix(dest.suffix + ".part")
        done, t0 = 0, time.time()
        with open(part, "wb") as f:
            for chunk in response.iter_content(chunk_size=1024 * 1024):
                if game_id in self._cancel:
                    break
                f.write(chunk)
                done += len(chunk)
                elapsed = max(time.time() - t0, 0.001)
                with self._lock:
                    self.active[game_id] = {"progress": done / total if total else 0, "speedMBs": done / 1e6 / elapsed}
        with self._lock:
            self.active.pop(game_id, None)
        if game_id in self._cancel:
            self._cancel.discard(game_id)
            part.unlink(missing_ok=True)
            return
        part.rename(dest)
        on_done(game_id, dest)
