"""Background downloads with progress, one thread per game."""
import threading
import time
from pathlib import Path

import logs

log = logs.get("download")


class Downloader:
    def __init__(self):
        self.active = {}          # game_id -> {"progress": 0..1, "speedMBs": float}
        self._cancel = set()
        self._lock = threading.Lock()

    def running(self, game_id) -> bool:
        with self._lock:
            job = self.active.get(game_id)
            return bool(job and not job.get("error"))

    def start(self, game_id, response, dest: Path, total_bytes: int, on_done):
        with self._lock:
            self._cancel.discard(game_id)
            self.active[game_id] = {"progress": 0.0, "speedMBs": 0.0, "error": None}
        threading.Thread(target=self._run, args=(game_id, response, dest, total_bytes, on_done), daemon=True).start()

    def cancel(self, game_id):
        with self._lock:
            job = self.active.get(game_id)
            if not job:                      # nothing to cancel (pressed twice, or it already finished)
                return
            if job.get("error"):             # nothing running: just clear the failed entry
                self.active.pop(game_id, None)
                return
            self._cancel.add(game_id)

    def fail(self, game_id, message):
        """Show a download as failed (for problems before it starts, like the server being down)."""
        with self._lock:
            self.active[game_id] = {"progress": 0.0, "speedMBs": 0.0, "error": message}

    def snapshot(self):
        with self._lock:
            return {k: dict(v) for k, v in self.active.items()}

    def _run(self, game_id, response, dest, total, on_done):
        part = dest.with_suffix(dest.suffix + ".part")
        done, t0 = 0, time.time()
        try:
            dest.parent.mkdir(parents=True, exist_ok=True)
            with open(part, "wb") as f:
                for chunk in response.iter_content(chunk_size=1024 * 1024):
                    if game_id in self._cancel:
                        break
                    f.write(chunk)
                    done += len(chunk)
                    elapsed = max(time.time() - t0, 0.001)
                    with self._lock:
                        self.active[game_id] = {"progress": done / total if total else 0,
                                                "speedMBs": done / 1e6 / elapsed, "error": None}
            if game_id not in self._cancel and total and done != total:
                raise IOError("the connection dropped partway through")
        except Exception as e:
            log.warning("Download %s stopped after %.1f MB: %s", game_id, done / 1e6, e)
            part.unlink(missing_ok=True)
            self._cancel.discard(game_id)
            self.fail(game_id, f"Download stopped: {e}. Select Try again.")
            return
        with self._lock:
            self.active.pop(game_id, None)
        if game_id in self._cancel:
            self._cancel.discard(game_id)
            part.unlink(missing_ok=True)
            log.info("Download %s canceled", game_id)
            return
        part.replace(dest)
        on_done(game_id, dest)
