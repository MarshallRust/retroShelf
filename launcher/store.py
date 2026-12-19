"""Reading and writing RetroShelf's JSON files without losing them.

save() writes a temporary file and swaps it in, so a crash or a full disk
never leaves half a file behind.

load() never throws a file away. One that exists but can't be read is either
moved aside as <name>.broken-<date> (settings, sign-ins, controls: RetroShelf
starts fresh and the old file is there to repair), or, with broken="raise",
left where it is and reported (accounts: starting fresh would wipe them).
"""
import json
import os
import time
from pathlib import Path

import logs

log = logs.get("store")


class Unreadable(Exception):
    """A file that must not be replaced can't be read."""


def save(path, data):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(data, f, indent=2)
        f.flush()
        os.fsync(f.fileno())
    tmp.replace(path)


def load(path, default=None, broken="aside"):
    """The file's contents, or default when there's no file."""
    path = Path(path)
    try:
        text = path.read_text(encoding="utf-8")
    except FileNotFoundError:
        return default
    try:
        return json.loads(text)
    except ValueError as e:
        if broken == "raise":
            raise Unreadable(f"{path} can't be read ({e}). RetroShelf won't start over on top of it. "
                             f"Fix the file or put a backup in its place, then start RetroShelf again.") from e
        aside = path.with_name(f"{path.name}.broken-{time.strftime('%Y%m%d-%H%M%S')}")
        path.replace(aside)
        log.warning("%s couldn't be read (%s). Kept it as %s and started fresh.", path.name, e, aside.name)
        return default
