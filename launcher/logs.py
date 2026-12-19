"""Logging for RetroShelf.

Everything goes to launcher/logs/retroshelf.log (rotated at 2 MB, five old
files kept) and to the terminal. Each emulator's own output goes to
launcher/logs/emulators/<emulator>.log, overwritten on every launch, so the
last crash is always there to look at.

Secrets never reach the log: device keys, invite codes and passwords are
masked by redact() and by the request logger in web.py.
"""
import logging
import logging.handlers
import re
from collections import deque
from pathlib import Path

import os

HERE = Path(__file__).parent
DATA = Path(os.environ.get("RETROSHELF_DATA") or HERE).expanduser()   # where RetroShelf keeps its files
LOG_DIR = DATA / "logs"
EMULATOR_LOG_DIR = LOG_DIR / "emulators"
LOG_FILE = LOG_DIR / "retroshelf.log"

_FORMAT = "%(asctime)s %(levelname)-7s %(name)-9s %(message)s"
_recent = deque(maxlen=400)       # the newest lines, for "Copy recent log" in Settings


class _RecentHandler(logging.Handler):
    def emit(self, record):
        try:
            _recent.append(self.format(record))
        except Exception:
            pass


_SECRET_PATTERNS = [
    (re.compile(r"(Bearer\s+)[\w\-.~+/=]+", re.I), r"\1***"),
    (re.compile(r"(\"?(?:token|password|code)\"?\s*[:=]\s*\"?)[^\"&,\s}]+", re.I), r"\1***"),
    (re.compile(r"\b[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}\b"), "****-****"),   # invite codes
]


def redact(text) -> str:
    text = str(text)
    for pattern, repl in _SECRET_PATTERNS:
        text = pattern.sub(repl, text)
    return text


class _RedactFilter(logging.Filter):
    def filter(self, record):
        record.msg = redact(record.getMessage())
        record.args = ()
        return True


_configured = False


def setup(debug: bool = False):
    """Call once when the app starts. debug=True also logs every polling request."""
    global _configured
    if _configured:
        return
    _configured = True
    LOG_DIR.mkdir(parents=True, exist_ok=True)
    EMULATOR_LOG_DIR.mkdir(parents=True, exist_ok=True)
    root = logging.getLogger("rs")
    root.setLevel(logging.DEBUG if debug else logging.INFO)
    fmt = logging.Formatter(_FORMAT, "%Y-%m-%d %H:%M:%S")
    handlers = [
        logging.handlers.RotatingFileHandler(LOG_FILE, maxBytes=2_000_000, backupCount=5, encoding="utf-8"),
        logging.StreamHandler(),
        _RecentHandler(),
    ]
    for h in handlers:
        h.setFormatter(fmt)
        h.addFilter(_RedactFilter())
        root.addHandler(h)
    root.propagate = False


def get(name: str) -> logging.Logger:
    """A named logger: logs.get("web"), logs.get("server"), ..."""
    return logging.getLogger(f"rs.{name}")


def recent(lines: int = 200) -> str:
    return "\n".join(list(_recent)[-lines:])


def emulator_log(name: str) -> Path:
    EMULATOR_LOG_DIR.mkdir(parents=True, exist_ok=True)
    return EMULATOR_LOG_DIR / f"{name.lower()}.log"
