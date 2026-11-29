"""Move fresh dumps from library/incoming into library/roms/<console>/.

Planned steps for each file:
  1. Work out the console (file extension, then the disc header if needed).
  2. Compress it: Wii/GameCube -> .rvz with DolphinTool, PS1/PS2 -> .chd with chdman.
  3. Move it into roms/<console>/ with a clean name.
  4. Ask RomM to rescan.

Only step 3 is written so far. Run with --dry-run first.
"""
import argparse
import shutil
from pathlib import Path

LIBRARY = Path(__file__).resolve().parents[2] / "library"

# Extension -> console folder. Disc images (.iso) are ambiguous, so they
# need a header check later; for now they're assumed to be Wii.
BY_EXTENSION = {
    ".rvz": "wii",
    ".wbfs": "wii",
    ".iso": "wii",
    ".wua": "wiiu",
    ".chd": None,  # PS1 or PS2: needs a header check
    ".cso": "psp",
}


def plan_moves(incoming: Path):
    for f in sorted(incoming.iterdir()):
        if f.is_file() and not f.name.startswith("."):
            yield f, BY_EXTENSION.get(f.suffix.lower())


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--dry-run", action="store_true", help="show what would move")
    args = parser.parse_args()

    for src, console in plan_moves(LIBRARY / "incoming"):
        if console is None:
            print(f"skip (can't tell the console yet): {src.name}")
            continue
        dest = LIBRARY / "roms" / console / src.name
        print(f"{src.name} -> roms/{console}/")
        if not args.dry_run:
            dest.parent.mkdir(parents=True, exist_ok=True)
            shutil.move(src, dest)


if __name__ == "__main__":
    main()
