"""Starts the right emulator for each console with the player's settings.

Disc consoles use standalone emulators (Dolphin). Cartridge consoles use
RetroArch with a "core" per console, and fall back to Mesen if RetroArch or
the core isn't installed yet.

To find a Dolphin setting's exact name, change it in Dolphin's own UI and
see which line changes in its .ini file. RetroArch works the same way with
retroarch.cfg.
"""
import platform
import subprocess
import time
from pathlib import Path

import controls
import logs
import tools

log = logs.get("emulator")

SYSTEM = platform.system()          # "Darwin" (macOS), "Windows", "Linux"
CORE_EXT = {"Darwin": ".dylib", "Windows": ".dll"}.get(SYSTEM, ".so")


# ---------------------------------------------------------------- Dolphin
GRAPHICS_PRESETS = {
    # Internal resolution: 1 = native, 2 = 2x, 3 = 3x
    "Performance": {"InternalResolution": 1},
    "Balanced":    {"InternalResolution": 2},
    "Quality":     {"InternalResolution": 3},
}


def launch_dolphin(exe: Path, data_dir: Path, game: Path, opts: dict, controls_data: dict = None,
                   players: list = None, **_):
    if controls_data is not None:
        controls.write_dolphin(controls_data, data_dir, players, opts.get("controller", "Auto"))
    preset = GRAPHICS_PRESETS.get(opts.get("graphics", "Balanced"), GRAPHICS_PRESETS["Balanced"])
    args = [str(exe), "-u", str(data_dir), "-b", "-e", str(game)]
    for key, value in preset.items():
        args += ["-C", f"GFX.Settings.{key}={value}"]
    if opts.get("reduceStutter", True):
        args += ["-C", "GFX.Settings.ShaderCompilationMode=2"]  # hybrid ubershaders; verify the value
    args += ["-C", "Dolphin.Interface.ConfirmStop=False"]       # Close game shouldn't wait on a "Stop?" box
    return _spawn(args, "dolphin")


# -------------------------------------------------------------- RetroArch
# Which core runs each console. Cores are downloaded inside RetroArch:
# Main Menu > Online Updater > Core Downloader.
RETROARCH_CORES = {
    "nes": "mesen_libretro",     # "Nintendo - NES / Famicom (Mesen)"
    "snes": "snes9x_libretro",   # "Nintendo - SNES / SFC (Snes9x - Current)"
    "gb": "mgba_libretro",       # "Nintendo - Game Boy Advance (mGBA)" also runs GB/GBC
    "gbc": "mgba_libretro",
    "gba": "mgba_libretro",
}

CORE_DIRS = [
    Path("~/Library/Application Support/RetroArch/cores"),   # macOS
    Path("~/.config/retroarch/cores"),                        # Linux
    Path("C:/RetroArch-Win64/cores"),                         # Windows default install
    Path("~/RetroShelf/Emulators/RetroArch/cores"),           # bundled by our installer later
]


def find_core(console: str, extra_dirs=()):
    name = RETROARCH_CORES.get(console)
    if not name:
        return None
    for d in list(extra_dirs) + [tools.CORES_DIR] + CORE_DIRS:
        p = Path(d).expanduser() / f"{name}{CORE_EXT}"
        if p.exists():
            return p
    return None


def find_core_file(core_name: str, configured_paths: dict = None):
    """A core installed outside RetroShelf (RetroArch's own Core Downloader)."""
    extra = [(configured_paths or {}).get("retroarch_cores")]
    for d in [x for x in extra if x] + CORE_DIRS:
        p = Path(d).expanduser() / f"{core_name}{CORE_EXT}"
        if p.exists():
            return p
    return None


def retroarch_overrides(opts: dict, extra: dict = None) -> str:
    """The launcher's simple choices, written as RetroArch settings.
    These are layered on top of the player's own RetroArch settings for this
    launch only, and never saved back."""
    sharp = opts.get("picture", "Sharp") == "Sharp"
    lines = {
        "video_fullscreen": opts.get("fullscreen", False),
        "video_scale_integer": sharp,        # whole-number scaling keeps pixels even
        "video_smooth": not sharp,           # bilinear filtering for a softer look
        "input_exit_emulator": "escape",     # Esc quits back to RetroShelf
        "quit_press_twice": False,
        "config_save_on_exit": False,        # don't write these overrides into retroarch.cfg
        "input_quit_gamepad_combo": 3,       # L + R + Start + Select on any controller closes the game
    }
    lines.update(extra or {})                # controls: keyboard keys, hotkeys, remap folder
    def fmt(v):
        return "true" if v is True else "false" if v is False else str(v)
    return "".join(f'{k} = "{fmt(v)}"\n' for k, v in lines.items())


def launch_retroarch(exe: Path, data_dir: Path, game: Path, opts: dict, console: str = "", core: Path = None,
                     controls_data: dict = None, players: list = None, **_):
    data_dir.mkdir(parents=True, exist_ok=True)
    extra = {}
    if controls_data is not None:
        extra = controls.retroarch_settings(controls_data, console, core.stem, game.stem, data_dir / "remaps", players)
    override = data_dir / "retroshelf-override.cfg"
    override.write_text(retroarch_overrides(opts, extra))
    args = [str(exe), "-L", str(core), "--appendconfig", str(override), str(game)]
    return _spawn(args, "retroarch")


# ------------------------------------------------------------------ Mesen
def launch_mesen(exe: Path, data_dir: Path, game: Path, opts: dict, **_):
    """Fallback for cartridge consoles. The ROM path goes first, options after.
    Mesen lists its options under Help > Command-line Options."""
    args = [str(exe), str(game)]
    if opts.get("fullscreen"):
        args.append("--fullscreen")
    return _spawn(args, "mesen")


# ------------------------------------------------------------- choosing
EMULATORS = {
    "dolphin":   {"name": "Dolphin",   "launch": launch_dolphin,
                  "paths": ["/Applications/Dolphin.app/Contents/MacOS/Dolphin", "C:/Program Files/Dolphin/Dolphin.exe"]},
    "retroarch": {"name": "RetroArch", "launch": launch_retroarch,
                  "paths": ["/Applications/RetroArch.app/Contents/MacOS/RetroArch", "C:/RetroArch-Win64/retroarch.exe",
                            "~/RetroShelf/Emulators/RetroArch/retroarch.exe"]},
    "mesen":     {"name": "Mesen",     "launch": launch_mesen,
                  "paths": ["/Applications/Mesen.app/Contents/MacOS/Mesen", "~/RetroShelf/Emulators/Mesen/Mesen.exe"]},
}

# RomM folder name -> emulators to try, best first
PREFERENCE = {
    "wii": ["dolphin"], "ngc": ["dolphin"],
    "nes": ["retroarch", "mesen"], "snes": ["retroarch", "mesen"],
    "gb": ["retroarch", "mesen"], "gbc": ["retroarch", "mesen"], "gba": ["retroarch", "mesen"],
    "pce": ["mesen"], "sms": ["mesen"], "gg": ["mesen"], "ws": ["mesen"],
    # "wiiu": ["cemu"],   later
}


def find_exe(key: str, configured: str = None, managed: bool = True):
    """The emulator's program: a path set in config.json first, then the copy
    RetroShelf installed, then the usual install locations."""
    if configured and Path(configured).expanduser().exists():
        return Path(configured).expanduser()
    if managed and tools.managed_exe(key):
        return tools.managed_exe(key)
    for candidate in EMULATORS[key]["paths"]:
        p = Path(candidate).expanduser()
        if p.exists():
            return p
    return None


def missing_for(console: str, configured_paths: dict = None) -> list:
    """What RetroShelf would install so this console's games can start ([] if they already can)."""
    configured_paths = configured_paths or {}
    if not console or resolve(console, configured_paths):
        return []
    prefs = PREFERENCE.get(console, [])
    if not prefs or prefs[0] not in tools.TOOLS:
        return []
    need = []
    if not find_exe(prefs[0], configured_paths.get(prefs[0])):
        need.append(prefs[0])
    core = RETROARCH_CORES.get(console) if prefs[0] == "retroarch" else None
    if core and not find_core(console, [configured_paths["retroarch_cores"]] if configured_paths.get("retroarch_cores") else []):
        need.append(core)
    return need


def resolve(console: str, configured_paths: dict = None):
    """Pick the first installed emulator for a console.
    Returns (key, exe, extra launch args) or None if nothing usable is installed."""
    configured_paths = configured_paths or {}
    for key in PREFERENCE.get(console, []):
        exe = find_exe(key, configured_paths.get(key))
        if not exe:
            continue
        if key == "retroarch":
            core = find_core(console, [configured_paths.get("retroarch_cores")] if configured_paths.get("retroarch_cores") else [])
            if not core:
                continue                     # RetroArch is here but this console's core isn't
            return key, exe, {"console": console, "core": core}
        return key, exe, {"console": console}
    return None


def preferred_name(console: str):
    """The emulator we'd ask the player to install, for messages."""
    prefs = PREFERENCE.get(console)
    return EMULATORS[prefs[0]]["name"] if prefs else None


def launch(console: str, game: Path, opts: dict, data_root: Path, configured_paths: dict = None,
           controls_data: dict = None, players: list = None):
    """Start a game. Returns (emulator name, process) or None if nothing can run it."""
    found = resolve(console, configured_paths)
    if not found:
        log.warning("No emulator for %s (%s)", game.name, console)
        return None
    key, exe, extra = found
    log.info("Starting %s in %s (%s)", game.name, EMULATORS[key]["name"], exe)
    proc = EMULATORS[key]["launch"](exe, data_root / key, game, opts, controls_data=controls_data,
                                    players=players, **extra)
    return EMULATORS[key]["name"], proc


# ------------------------------------------------------------- running and closing
def _spawn(args, name):
    """Start an emulator with its output saved to logs/emulators/<name>.log."""
    out = open(logs.emulator_log(name), "w", encoding="utf-8", errors="replace")
    out.write(f"# {time.strftime('%Y-%m-%d %H:%M:%S')}\n# {' '.join(args)}\n\n")
    out.flush()
    kw = {}
    if SYSTEM == "Windows":
        kw["creationflags"] = getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0)
    proc = subprocess.Popen(args, stdout=out, stderr=subprocess.STDOUT, stdin=subprocess.DEVNULL, **kw)
    out.close()                       # the emulator keeps its own handle
    return proc


def _ask_windows_to_close(pid: int):
    """Like clicking the window's X: lets the emulator save and shut down on its own."""
    import ctypes
    from ctypes import wintypes
    user32 = ctypes.windll.user32
    WM_CLOSE = 0x0010
    proc_id = wintypes.DWORD()

    @ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)
    def each(hwnd, _):
        user32.GetWindowThreadProcessId(hwnd, ctypes.byref(proc_id))
        if proc_id.value == pid and user32.IsWindowVisible(hwnd):
            user32.PostMessageW(hwnd, WM_CLOSE, 0, 0)
        return True
    user32.EnumWindows(each, 0)


def close(proc, force: bool = False, wait: float = 8.0) -> bool:
    """Close a running game. Normally asks politely (the emulator finishes writing saves
    first); force=True ends it at once, which can lose progress since the last save."""
    if proc is None or proc.poll() is not None:
        return True
    if force:
        log.warning("Force closing pid %s", proc.pid)
        proc.kill()
    elif SYSTEM == "Windows":
        _ask_windows_to_close(proc.pid)
    else:
        proc.terminate()              # SIGTERM: Dolphin and RetroArch stop cleanly on it
    try:
        proc.wait(timeout=wait)
        return True
    except subprocess.TimeoutExpired:
        log.warning("pid %s didn't close within %ss", proc.pid, wait)
        return False


CORE_MENU_NAMES = {
    "mesen_libretro": "Nintendo - NES / Famicom (Mesen)",
    "snes9x_libretro": "Nintendo - SNES / SFC (Snes9x - Current)",
    "mgba_libretro": "Nintendo - Game Boy Advance (mGBA)",
}


def launch_problem(console: str, configured_paths: dict = None):
    """A plain-language reason a game can't start, or None if it can."""
    configured_paths = configured_paths or {}
    if resolve(console, configured_paths):
        return None
    prefs = PREFERENCE.get(console, [])
    if not prefs:
        return "RetroShelf can't play this console yet."
    if tools.current_platform() and missing_for(console, configured_paths):
        names = [tools.TOOLS[k]["name"] for k in missing_for(console, configured_paths)]
        return f"This game needs {' and '.join(names)}. Select Install on the game's page to get it."
    if prefs[0] == "retroarch" and find_exe("retroarch", configured_paths.get("retroarch")):
        core = RETROARCH_CORES[console]
        return (f"RetroArch needs one more download for this game. In RetroArch, open Online Updater, "
                f"then Core Downloader, and install “{CORE_MENU_NAMES.get(core, core)}”.")
    return f"Couldn't find {EMULATORS[prefs[0]]['name']}. Install it in Applications, then try again."


def open_settings(key: str, data_root: Path, configured_paths: dict = None):
    """Open an emulator with no game, using RetroShelf's own settings folder,
    so you can look at the controls RetroShelf wrote. Returns the name or None."""
    exe = find_exe(key, (configured_paths or {}).get(key))
    if not exe:
        return None
    if key == "dolphin":
        _spawn([str(exe), "-u", str(data_root / "dolphin")], "dolphin")
    else:
        _spawn([str(exe)], key)
    return EMULATORS[key]["name"]
