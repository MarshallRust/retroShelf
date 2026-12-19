"""Who is signed in to this computer's RetroShelf page, by browser cookie.

Each sign-in gets a random session id, sent as an HttpOnly cookie and stored
here only as a hash. Sessions last SESSION_DAYS and are renewed while used.
"""
import hashlib
import secrets
import threading
import time
from pathlib import Path

import store

COOKIE = "rs_session"
SESSION_DAYS = 30


def _hash(s: str) -> str:
    return hashlib.sha256(s.encode()).hexdigest()


class Sessions:
    def __init__(self, path: Path):
        self.path = Path(path)
        self._lock = threading.Lock()
        data = store.load(self.path, {})
        self.data = data if isinstance(data, dict) else {}

    def _save(self):
        store.save(self.path, self.data)

    def create(self, info: dict) -> str:
        sid = secrets.token_urlsafe(32)
        with self._lock:
            self._expire()
            self.data[_hash(sid)] = {**info, "created": time.time(), "last_seen": time.time()}
            self._save()
        return sid

    def get(self, sid: str):
        if not sid:
            return None
        with self._lock:
            s = self.data.get(_hash(sid))
            if not s or time.time() - s["last_seen"] > SESSION_DAYS * 86400:
                return None
            if time.time() - s["last_seen"] > 600:          # renew, without writing on every request
                s["last_seen"] = time.time()
                self._save()
            return s

    def update(self, sid: str, **fields):
        with self._lock:
            s = self.data.get(_hash(sid or ""))
            if s:
                s.update(fields)
                self._save()

    def key(self, sid: str) -> str:
        return _hash(sid or "")

    def end(self, sid: str):
        with self._lock:
            if self.data.pop(_hash(sid or ""), None):
                self._save()

    def end_account(self, account_id: str, remote_only=False) -> list:
        """End an account's sessions here. Returns their keys (for the tokens kept in memory)."""
        with self._lock:
            ended = [h for h, s in self.data.items() if s["account"] == account_id and (s["remote"] or not remote_only)]
            for h in ended:
                del self.data[h]
            self._save()
        return ended

    def _expire(self):
        now = time.time()
        for h in [h for h, s in self.data.items() if now - s["last_seen"] > SESSION_DAYS * 86400]:
            del self.data[h]
