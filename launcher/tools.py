"""Installs the emulators a game needs, straight from each project's official
download site, into launcher/tools/. Nothing is installed system-wide, so
removing RetroShelf removes these too.

Pinned versions: every friend gets the same build, the one RetroShelf's
controller settings were checked against. To move to a newer build, change
the version numbers below and test one game per console.

BIOS files are never downloaded. Dolphin needs none, and mGBA has its own
stand-in for the Game Boy Advance BIOS.
"""
import os
import platform
import shutil
import subprocess
import tempfile
import threading
import time
import zipfile
from pathlib import Path

import logs
import store

log = logs.get("tools")

HERE = Path(__file__).parent
TOOLS_DIR = HERE / "tools"
CORES_DIR = TOOLS_DIR / "cores"
INDEX_FILE = TOOLS_DIR / "installed.json"

SYSTEM = platform.system()
MACHINE = platform.machine().lower()

DOLPHIN_VERSION = "2609b"
RETROARCH_VERSION = "1.22.2"
_DOLPHIN = f"https://dl.dolphin-emu.org/releases/{DOLPHIN_VERSION}/dolphin-{DOLPHIN_VERSION}"
_RETROARCH = f"https://buildbot.libretro.com/stable/{RETROARCH_VERSION}"
VCREDIST_URL = "https://aka.ms/vs/17/release/vc_redist.x64.exe"


def current_platform():
    """'mac', 'win-x64', 'win-arm64', or None where RetroShelf can't install emulators."""
    if SYSTEM == "Darwin":
        return "mac"
    if SYSTEM == "Windows":
        return "win-arm64" if MACHINE in ("arm64", "aarch64") else "win-x64"
    return None


def _core_folder():
    if SYSTEM == "Darwin":
        return "apple/osx/arm64" if MACHINE == "arm64" else "apple/osx/x86_64"
    return "windows/x86_64"       # RetroArch on Windows ARM is the x64 build, so its cores are too


CORE_EXT = ".dylib" if SYSTEM == "Darwin" else ".dll"

# What each item is, where it comes from, and what to keep from the download.
#   kind: dmg (Mac disk image), 7z or zip
#   find: the app or program inside the download
#   exe:  inside a Mac app, the program to run
TOOLS = {
    "dolphin": {
        "name": "Dolphin", "version": DOLPHIN_VERSION, "source": "dolphin-emu.org",
        "for": "Wii and GameCube",
        "mac": {"url": f"{_DOLPHIN}-universal.dmg", "kind": "dmg", "find": "Dolphin.app",
                "exe": "Contents/MacOS/Dolphin"},
        "win-x64": {"url": f"{_DOLPHIN}-x64.7z", "kind": "7z", "find": "Dolphin.exe"},
        "win-arm64": {"url": f"{_DOLPHIN}-arm64.7z", "kind": "7z", "find": "Dolphin.exe"},
    },
    "retroarch": {
        "name": "RetroArch", "version": RETROARCH_VERSION, "source": "libretro.com",
        "for": "NES, SNES and Game Boy",
        "mac": {"url": f"{_RETROARCH}/apple/osx/universal/RetroArch_Metal.dmg", "kind": "dmg",
                "find": "RetroArch.app", "exe": "Contents/MacOS/RetroArch"},
        "win-x64": {"url": f"{_RETROARCH}/windows/x86_64/RetroArch.7z", "kind": "7z", "find": "retroarch.exe"},
        "win-arm64": {"url": f"{_RETROARCH}/windows/x86_64/RetroArch.7z", "kind": "7z", "find": "retroarch.exe"},
    },
}
CORE_NAMES = {"mesen_libretro": "NES (Mesen core)", "snes9x_libretro": "SNES (Snes9x core)",
              "mgba_libretro": "Game Boy (mGBA core)"}
for _core, _label in CORE_NAMES.items():
    _url = f"https://buildbot.libretro.com/nightly/{_core_folder()}/latest/{_core}{CORE_EXT}.zip"
    TOOLS[_core] = {"name": _label, "version": "latest", "source": "libretro.com", "core": True,
                    "for": _label.split(" (")[0],
                    **{p: {"url": _url, "kind": "zip", "find": _core + CORE_EXT}
                       for p in ("mac", "win-x64", "win-arm64")}}

ORDER = ["dolphin", "retroarch", *CORE_NAMES]


# ------------------------------------------------------------ what's installed
def _read_index():
    index = store.load(INDEX_FILE, {})
    return index if isinstance(index, dict) else {}


def _write_index(index):
    store.save(INDEX_FILE, index)


def managed_exe(key):
    """The program RetroShelf installed for an emulator, or None."""
    entry = _read_index().get(key)
    if not entry:
        return None
    p = TOOLS_DIR / entry["path"]
    return p if p.exists() else None


def managed_version(key):
    entry = _read_index().get(key)
    return entry and entry.get("version")


def vcredist_installed():
    """Dolphin on Windows needs Microsoft's Visual C++ runtime (x64)."""
    if SYSTEM != "Windows":
        return True
    try:
        import winreg
        for view in (winreg.KEY_WOW64_64KEY, winreg.KEY_WOW64_32KEY):
            try:
                with winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE,
                                    r"SOFTWARE\Microsoft\VisualStudio\14.0\VC\Runtimes\x64",
                                    0, winreg.KEY_READ | view) as k:
                    if winreg.QueryValueEx(k, "Installed")[0] == 1:
                        return True
            except OSError:
                continue
    except ImportError:
        pass
    return (Path(os.environ.get("SystemRoot", "C:/Windows")) / "System32" / "vcruntime140_1.dll").exists()


def tailscale_installed():
    if shutil.which("tailscale"):
        return True
    return any(Path(p).exists() for p in ("/Applications/Tailscale.app", "C:/Program Files/Tailscale/tailscale.exe"))


# ------------------------------------------------------------ downloading
def _open(url):
    """A streaming download. Uses requests when it's installed (it carries its
    own certificates, which python.org's Mac Python is missing)."""
    try:
        import requests
        r = requests.get(url, stream=True, timeout=30, headers={"User-Agent": "RetroShelf"})
        r.raise_for_status()
        return int(r.headers.get("content-length") or 0), r.iter_content(1024 * 1024)
    except ImportError:
        import urllib.request
        r = urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "RetroShelf"}), timeout=30)
        def chunks():
            while True:
                b = r.read(1024 * 1024)
                if not b:
                    return
                yield b
        return int(r.headers.get("content-length") or 0), chunks()


class InstallError(Exception):
    """A problem worth showing to the player as is."""


def _extract_7z(archive: Path, dest: Path):
    try:
        import py7zr
        with py7zr.SevenZipFile(archive) as z:
            z.extractall(dest)
        return
    except ImportError:
        pass
    except Exception as e:            # an archive py7zr can't read; try the tools below
        log.info("py7zr couldn't open %s (%s); trying tar and 7-Zip", archive.name, e)
    # Windows 10 and 11 ship tar.exe, which reads 7z; a separate 7-Zip works too.
    for cmd in (["tar", "-xf", str(archive), "-C", str(dest)],
                ["7z", "x", "-y", f"-o{dest}", str(archive)],
                [r"C:\Program Files\7-Zip\7z.exe", "x", "-y", f"-o{dest}", str(archive)]):
        try:
            if subprocess.run(cmd, capture_output=True).returncode == 0 and any(dest.iterdir()):
                return
        except OSError:
            continue
    raise InstallError(f"Couldn't unpack {archive.name}. Install 7-Zip from 7-zip.org, then try again.")


def _extract_dmg(archive: Path, dest: Path, app_name: str):
    mount = Path(tempfile.mkdtemp(prefix="retroshelf-mount-"))
    attach = subprocess.run(["hdiutil", "attach", "-nobrowse", "-readonly", "-noautoopen",
                             "-mountpoint", str(mount), str(archive)],
                            input=b"Y\n", capture_output=True)    # "Y" accepts a license prompt, if the image has one
    if attach.returncode != 0:
        raise InstallError(f"Couldn't open {archive.name}: {attach.stderr.decode(errors='ignore').strip()}")
    try:
        apps = [p for p in mount.iterdir() if p.suffix == ".app"]
        # the expected name, else any app in the image that starts the same way ("RetroArch*.app")
        app = next((a for a in apps if a.name == app_name), None) or \
            next((a for a in apps if a.name.startswith(app_name.split(".")[0])), None)
        if not app:
            raise InstallError(f"{app_name} wasn't inside {archive.name}.")
        # ditto keeps the app's signature and permissions intact
        subprocess.run(["ditto", str(app), str(dest / app_name)], check=True)
    finally:
        subprocess.run(["hdiutil", "detach", str(mount), "-quiet", "-force"], capture_output=True)
        shutil.rmtree(mount, ignore_errors=True)


def _app_program(app: Path, fallback: str) -> Path:
    """The program inside a Mac app, as its Info.plist names it."""
    import plistlib
    try:
        with open(app / "Contents" / "Info.plist", "rb") as f:
            name = plistlib.load(f).get("CFBundleExecutable")
        if name and (app / "Contents" / "MacOS" / name).exists():
            return app / "Contents" / "MacOS" / name
    except (OSError, ValueError):
        pass
    return app / fallback


def _find(root: Path, name: str):
    hits = [p for p in root.rglob("*") if p.name.lower() == name.lower()]
    return min(hits, key=lambda p: len(p.parts)) if hits else None


# ------------------------------------------------------------ installing
class Installer:
    """Installs items one at a time on a background thread, so two 200 MB
    downloads never fight over a friend's connection."""

    def __init__(self):
        self.jobs = {}          # key -> {state, progress, doneMB, totalMB, error, name}
        self._queue = []
        self._lock = threading.Lock()
        self._worker = None

    def snapshot(self):
        with self._lock:
            return {k: dict(v) for k, v in self.jobs.items()}

    def busy(self):
        with self._lock:
            return any(j["state"] in ("queued", "downloading", "installing") for j in self.jobs.values())

    def install(self, keys):
        plat = current_platform()
        if not plat:
            raise InstallError("RetroShelf can only install emulators on Mac and Windows.")
        with self._lock:
            for key in keys:
                if key not in TOOLS or key in self._queue:
                    continue
                job = self.jobs.get(key)
                if job and job["state"] in ("downloading", "installing"):
                    continue
                self.jobs[key] = {"state": "queued", "progress": 0.0, "doneMB": 0, "totalMB": 0,
                                  "error": None, "name": TOOLS[key]["name"]}
                self._queue.append(key)
            if self._queue and not (self._worker and self._worker.is_alive()):
                self._worker = threading.Thread(target=self._run, daemon=True)
                self._worker.start()

    def dismiss(self, key):
        """Forget a finished or failed job (clears it from the Downloads list)."""
        with self._lock:
            if key in self.jobs and self.jobs[key]["state"] in ("done", "failed"):
                del self.jobs[key]

    def _set(self, key, **kw):
        with self._lock:
            self.jobs[key].update(kw)

    def _run(self):
        while True:
            with self._lock:
                if not self._queue:
                    return
                key = self._queue.pop(0)
            try:
                if key == "dolphin" and not vcredist_installed():
                    self._install_vcredist(key)
                log.info("Installing %s %s", TOOLS[key]["name"], TOOLS[key]["version"])
                self._install(key)
                self._set(key, state="done", progress=1.0)
                log.info("Installed %s", TOOLS[key]["name"])
            except InstallError as e:
                log.warning("Install of %s failed: %s", key, e)
                self._set(key, state="failed", error=str(e))
            except Exception as e:        # anything unexpected: keep the detail for troubleshooting
                log.exception("Install of %s failed", key)
                self._set(key, state="failed", error=f"Something went wrong installing it ({type(e).__name__}: {e}).")

    def _download(self, key, url, dest: Path):
        site = url.split("/")[2]
        try:
            total, chunks = _open(url)
        except Exception as e:
            status = getattr(getattr(e, "response", None), "status_code", None) or getattr(e, "code", None)
            if status == 404:
                raise InstallError(f"{site} no longer has this file. RetroShelf needs an update to a newer version.")
            raise InstallError(f"Couldn't reach {site}. Check your internet connection, then try again.")
        free = shutil.disk_usage(dest.parent).free
        if total and free < total * 3:        # room for the download plus what's unpacked from it
            raise InstallError(f"Not enough free space: needs about {total * 3 // 1_000_000} MB.")
        part = dest.with_name(dest.name + ".part")
        done, t0 = 0, time.time()
        self._set(key, state="downloading", totalMB=round(total / 1e6, 1))
        try:
            with open(part, "wb") as f:
                for chunk in chunks:
                    f.write(chunk)
                    done += len(chunk)
                    self._set(key, doneMB=round(done / 1e6, 1), progress=done / total if total else 0,
                              speedMBs=round(done / 1e6 / max(time.time() - t0, 0.001), 1))
        except OSError as e:
            part.unlink(missing_ok=True)
            if getattr(e, "errno", None) == 28:     # disk full
                raise InstallError("This computer ran out of disk space during the download.")
            raise InstallError("The download stopped partway. Check your connection and try again.")
        except Exception:
            part.unlink(missing_ok=True)
            raise InstallError("The download stopped partway. Check your connection and try again.")
        if total and done != total:
            part.unlink(missing_ok=True)
            raise InstallError("The download was cut off. Check your connection and try again.")
        part.replace(dest)

    def _install(self, key):
        spec = TOOLS[key][current_platform()]
        downloads = TOOLS_DIR / "_downloads"
        downloads.mkdir(parents=True, exist_ok=True)
        archive = downloads / spec["url"].rsplit("/", 1)[-1]
        self._download(key, spec["url"], archive)
        self._set(key, state="installing")

        staging = Path(tempfile.mkdtemp(prefix=f"{key}-", dir=TOOLS_DIR))
        try:
            if spec["kind"] == "dmg":
                _extract_dmg(archive, staging, spec["find"])
            elif spec["kind"] == "7z":
                _extract_7z(archive, staging)
            else:
                with zipfile.ZipFile(archive) as z:
                    z.extractall(staging)
            found = _find(staging, spec["find"])
            if not found:
                raise InstallError(f"{spec['find']} wasn't in the download.")

            if TOOLS[key].get("core"):
                CORES_DIR.mkdir(parents=True, exist_ok=True)
                target = CORES_DIR / found.name
                if target.exists():
                    target.unlink()
                shutil.move(str(found), target)
                rel = target.relative_to(TOOLS_DIR)
            else:
                # Keep the folder the program sits in (Windows builds need the files around them).
                top = found if spec["kind"] == "dmg" else found.parent
                target = TOOLS_DIR / (top.name if spec["kind"] == "dmg" else TOOLS[key]["name"])
                if target.exists():
                    shutil.rmtree(target)
                shutil.move(str(top), target)
                exe = _app_program(target, spec["exe"]) if spec["kind"] == "dmg" else target / found.name
                if SYSTEM == "Darwin":
                    subprocess.run(["xattr", "-dr", "com.apple.quarantine", str(target)], capture_output=True)
                rel = exe.relative_to(TOOLS_DIR)
        finally:
            shutil.rmtree(staging, ignore_errors=True)
            archive.unlink(missing_ok=True)

        index = _read_index()
        index[key] = {"version": TOOLS[key]["version"], "path": rel.as_posix(),
                      "installed": time.strftime("%Y-%m-%d")}
        _write_index(index)

    def _install_vcredist(self, key):
        self._set(key, state="downloading", note="Microsoft Visual C++ runtime")
        exe = Path(tempfile.gettempdir()) / "vc_redist.x64.exe"
        self._download(key, VCREDIST_URL, exe)
        self._set(key, state="installing", note="Microsoft Visual C++ runtime (Windows will ask to allow it)")
        # /passive shows a progress bar only; Windows asks for permission once.
        code = subprocess.run([str(exe), "/install", "/passive", "/norestart"]).returncode
        exe.unlink(missing_ok=True)
        if code not in (0, 1638, 3010):    # 1638: a newer one is already there; 3010: restart later
            raise InstallError("The Microsoft Visual C++ runtime didn't install. Dolphin needs it on Windows.")
        self._set(key, note=None, progress=0.0)


INSTALLER = Installer()


# ------------------------------------------------------------ shared API
class ToolsApi:
    """Mixed into the app's API and the preview server's, so both offer the same calls.
    Needs: self._emulator_paths(), self._console_of(game_id) and self._auto_tools()."""

    def get_tools(self):
        import emulators
        paths = self._emulator_paths()
        items = []
        for key in ORDER:
            t = TOOLS[key]
            mine = managed_exe(key)
            if t.get("core"):
                other = None if mine else emulators.find_core_file(key, paths)
            else:
                other = None if mine else emulators.find_exe(key, paths.get(key), managed=False)
            items.append({"key": key, "name": t["name"], "for": t["for"], "source": t["source"],
                          "status": "managed" if mine else "system" if other else "missing",
                          "version": managed_version(key) if mine else None,
                          "job": INSTALLER.jobs.get(key)})
        return {"supported": current_platform() is not None, "items": items,
                "auto": self._auto_tools(), "busy": INSTALLER.busy(),
                "tailscale": tailscale_installed(),
                "vcredist": None if SYSTEM != "Windows" else vcredist_installed()}

    def get_tool_jobs(self):
        return INSTALLER.snapshot()

    def install_tools(self, keys=None):
        """Install the listed items, or everything that's missing."""
        if keys is None:
            keys = [i["key"] for i in self.get_tools()["items"] if i["status"] == "missing"]
        try:
            INSTALLER.install(keys)
        except InstallError as e:
            return {"ok": False, "error": str(e)}
        return {"ok": True, "jobs": INSTALLER.snapshot()}

    def dismiss_tool(self, key):
        INSTALLER.dismiss(key)
        return True

    def tools_needed(self, game_id):
        import emulators
        console = self._console_of(game_id)
        return emulators.missing_for(console, self._emulator_paths()) if console else []

    def _queue_tools_for(self, game_id):
        """When a game is downloaded, fetch its emulator too (if the player allows it)."""
        if self._auto_tools() and current_platform():
            need = self.tools_needed(game_id)
            if need:
                INSTALLER.install(need)
            return need
        return []
