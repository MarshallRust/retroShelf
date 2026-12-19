"""Reads a folder of games laid out as <folder>/<console>/<game file>.

Console folder names: wii, ngc (GameCube), nes, snes, gb, gbc, gba, and the
others listed in FOLDER_TO_UI. Wii and GameCube discs are identified from
their header, which gives the cover art.
"""
import re
import zlib
from pathlib import Path

import controls
from metadata import cover_url, read_header

FOLDER_TO_UI = {
    "wii": "wii", "ngc": "gc", "wiiu": "wiiu", "ps2": "ps2", "psx": "ps1", "psp": "psp",
    "nes": "nes", "snes": "snes", "gb": "gb", "gbc": "gbc", "gba": "gba",
    "pce": "pce", "sms": "sms", "gg": "gg", "ws": "ws",
}
UI_TO_FOLDER = {v: k for k, v in FOLDER_TO_UI.items()}
GAME_EXTS = {
    ".iso", ".rvz", ".wbfs", ".gcm", ".wua", ".chd", ".cso",
    ".nes", ".fds", ".sfc", ".smc", ".gb", ".gbc", ".gba",
    ".pce", ".sgx", ".sms", ".gg", ".ws", ".wsc", ".zip",
}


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


def game_id(server_id: str, folder: str, filename: str) -> int:
    """A stable number per game, different on every server, so two libraries never mix up."""
    return zlib.crc32(f"{server_id}/{folder}/{filename}".encode()) & 0x7FFFFFFF


def scan(root: Path, server_id: str) -> list:
    """Every game in the folder: [{id, title, console, folder, file, path, size, meta}]."""
    games = []
    root = Path(root).expanduser()
    if not root.is_dir():
        return games
    for folder in sorted(p for p in root.iterdir() if p.is_dir()):
        console = FOLDER_TO_UI.get(folder.name)
        if not console:
            continue
        for f in sorted(folder.iterdir()):
            if not f.is_file() or f.suffix.lower() not in GAME_EXTS or f.name.startswith("."):
                continue
            try:
                meta = read_header(f) if console in ("wii", "gc") else None
            except OSError:
                meta = None
            games.append({
                "id": game_id(server_id, folder.name, f.name),
                "title": pretty_title(f.name),
                "console": console,
                "folder": folder.name,
                "file": f.name,
                "path": f,
                "size": f.stat().st_size,
                "meta": meta,
            })
    return games


def public(g: dict) -> dict:
    """What a game looks like to the page and to other devices (no paths on this computer)."""
    meta = g.get("meta")
    return {
        "id": g["id"],
        "title": g["title"],
        "console": g["console"],
        "folder": g["folder"],
        "file": g["file"],
        "sizeGB": g["size"] / 1e9,
        "players": None,
        "controller": f"Game ID {meta['id']}" if meta else "Gamepad or keyboard",
        "coverUrl": cover_url(meta) if meta else None,
        "gamepadNote": controls.gamepad_note(meta["id"]) if meta else None,
    }
