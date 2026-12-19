"""The RetroShelf download: what another computer gets from this one's page
(/download/RetroShelf.zip), and the version check update.py uses to stay current.

The zip holds RetroShelf's program files, picked from an allowlist, so this
computer's settings, sign-ins, accounts, logs and games are never in it. It
also holds a start file for Windows or Mac (start/), and retroshelf-setup.json,
which tells the new copy where the account service is and where to check for
updates, so it connects on its own the first time it starts.

Standard library only: update.py uses this before anything else is installed.
"""
import hashlib
import io
import json
import re
import time
import zipfile
from pathlib import Path

HERE = Path(__file__).parent
START_DIR = HERE / "start"
SETUP_FILE = "retroshelf-setup.json"          # first-run settings in a downloaded copy (core.load_config, update.py)
STARTERS = {"windows": "Start RetroShelf.bat", "mac": "Start RetroShelf.command"}
_ALLOWED = re.compile(r"^(?:[A-Za-z0-9_]+\.py|ui/[A-Za-z0-9_-]+\.html|requirements[A-Za-z0-9_-]*\.txt|config\.example\.json)$")
_UNUSED = {"romm_client.py"}


def allowed_name(name: str) -> bool:
    """A program file's name inside launcher/ (never a path that leads anywhere else)."""
    return bool(_ALLOWED.match(name)) and name not in _UNUSED


def program_files(root: Path = HERE) -> list:
    """[(name inside launcher/, path)] for every file RetroShelf needs to run."""
    root = Path(root)
    found = list(root.glob("*.py")) + list((root / "ui").glob("*.html")) + list(root.glob("*.txt")) + list(root.glob("*.json"))
    files = [(p.relative_to(root).as_posix(), p) for p in found if p.is_file()]
    return sorted((n, p) for n, p in files if allowed_name(n))


def version(root: Path = HERE) -> str:
    """A fingerprint of the program files: two copies with the same one run the same code."""
    h = hashlib.sha256()
    for name, path in program_files(root):
        h.update(name.encode() + b"\0" + hashlib.sha256(path.read_bytes()).digest())
    return h.hexdigest()[:16]


def make_zip(os_name: str, setup: dict) -> bytes:
    """RetroShelf/ with a start file for os_name ("windows" or "mac"), README.txt and launcher/."""
    os_name = os_name if os_name in STARTERS else "windows"
    windows = os_name == "windows"
    stamp = time.localtime()[:6]

    def add(z, name, data: bytes, executable=False, crlf=False):
        if crlf:                                   # Windows batch files need Windows line endings
            data = data.replace(b"\r\n", b"\n").replace(b"\n", b"\r\n")
        info = zipfile.ZipInfo(f"RetroShelf/{name}", stamp)
        info.compress_type = zipfile.ZIP_DEFLATED
        info.external_attr = (0o100755 if executable else 0o100644) << 16
        z.writestr(info, data)

    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        starter = STARTERS[os_name]
        add(z, starter, (START_DIR / starter).read_bytes(), executable=True, crlf=windows)
        add(z, "README.txt", (START_DIR / "README.txt").read_bytes(), crlf=windows)
        for name, path in program_files():
            add(z, f"launcher/{name}", path.read_bytes())
        add(z, f"launcher/{SETUP_FILE}", json.dumps(setup, indent=2).encode())
    return buf.getvalue()
