"""Game metadata from the disc itself, plus cover art from GameTDB.

Every Wii and GameCube disc starts with a header that holds a 6-character
game ID (e.g. RZDE01) and the game's title. GameTDB (gametdb.com), the same
database Dolphin uses for covers, is keyed by that ID, so the ID is all we
need to find covers, player counts and required controllers.

    python metadata.py ../library/roms/wii            # print what's on the discs
    python metadata.py ../library/roms/wii --covers   # also download covers to covers/

GameTDB is a free community project: credit it somewhere in the app.
"""
import argparse
import struct
import sys
import urllib.request
from pathlib import Path

WII_MAGIC = 0x5D1C9EA3
GC_MAGIC = 0xC2339F3D

# 4th character of the ID is the region; GameTDB art folders use these codes
REGION_ART = {"E": "US", "P": "EN", "J": "JA", "K": "KO", "D": "DE", "F": "FR", "S": "ES", "I": "IT"}

COVER_KINDS = {
    "cover": "front cover, 160x224",
    "coverM": "front cover, medium",
    "coverHQ": "front cover, high quality",
    "cover3D": "3D box render",
    "coverfull": "full wraparound case",
    "disc": "disc label",
}


def read_header(path: Path):
    """Return id, title, console, revision from a .iso / .nkit.iso / .gcm file.
    Compressed formats (.rvz, .wbfs) need DolphinTool instead: `dolphin-tool header -i game.rvz`."""
    with open(path, "rb") as f:
        h = f.read(0x204)
    if len(h) < 0x204:
        return None
    wii = struct.unpack(">I", h[0x18:0x1C])[0] == WII_MAGIC
    gc = struct.unpack(">I", h[0x1C:0x20])[0] == GC_MAGIC
    if not (wii or gc):
        return None
    game_id = h[0:6].decode("ascii", "replace")
    return {
        "id": game_id,
        "title": h[0x20:0x60].split(b"\0")[0].decode("ascii", "replace").strip(),
        "console": "wii" if wii else "gc",
        "region": REGION_ART.get(game_id[3], "US"),
        "revision": h[7],
        "disc": h[6] + 1,
        "nkit": h[0x200:0x204] == b"NKIT",  # NKit images are tagged in the header
    }


def cover_url(meta, kind="cover"):
    # GameTDB serves GameCube art from the same "wii" path
    return f"https://art.gametdb.com/wii/{kind}/{meta['region']}/{meta['id']}.png"


def download_cover(meta, dest_dir: Path, kind="cover"):
    dest_dir.mkdir(parents=True, exist_ok=True)
    dest = dest_dir / f"{meta['id']}_{kind}.png"
    if dest.exists():
        return dest
    req = urllib.request.Request(cover_url(meta, kind), headers={"User-Agent": "RetroShelf/0.1"})
    with urllib.request.urlopen(req, timeout=15) as r:
        dest.write_bytes(r.read())
    return dest


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("folder", type=Path)
    ap.add_argument("--covers", action="store_true", help="download covers into ./covers")
    args = ap.parse_args()

    for f in sorted(args.folder.iterdir()):
        if not f.is_file() or f.name.startswith("."):
            continue
        meta = read_header(f)
        if not meta:
            print(f"{f.name}: no Wii/GameCube header (compressed or not a disc image)\n")
            continue
        print(f"{f.name}")
        for k, v in meta.items():
            print(f"  {k:9} {v}")
        print(f"  cover     {cover_url(meta)}")
        print(f"  details   https://www.gametdb.com/Wii/{meta['id']}")
        if args.covers:
            for kind in ("cover", "cover3D", "disc"):
                try:
                    print(f"  saved     {download_cover(meta, Path('covers'), kind)}")
                except Exception as e:
                    print(f"  {kind}: failed ({e})", file=sys.stderr)
        print()


if __name__ == "__main__":
    main()
