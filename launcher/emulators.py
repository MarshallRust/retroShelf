"""Starts the right emulator for each console with the player's settings.

Dolphin runs from its own settings folder (-u) so it never clashes with a
Dolphin the player already has. To find a setting's exact name, change it
in Dolphin's own UI and see which line changes in the .ini file.
"""
import subprocess
from pathlib import Path

GRAPHICS_PRESETS = {
    # Internal resolution: 1 = native, 2 = 2x, 3 = 3x
    "Performance": {"InternalResolution": 1},
    "Balanced":    {"InternalResolution": 2},
    "Quality":     {"InternalResolution": 3},
}


def launch_dolphin(exe: Path, user_dir: Path, game: Path, opts: dict):
    preset = GRAPHICS_PRESETS.get(opts.get("graphics", "Balanced"), GRAPHICS_PRESETS["Balanced"])
    args = [str(exe.expanduser()), "-u", str(user_dir), "-b", "-e", str(game)]
    for key, value in preset.items():
        args += ["-C", f"GFX.Settings.{key}={value}"]
    if opts.get("reduceStutter", True):
        args += ["-C", "GFX.Settings.ShaderCompilationMode=2"]  # hybrid ubershaders; verify the value
    return subprocess.Popen(args)


LAUNCHERS = {
    "wii": launch_dolphin,
    "ngc": launch_dolphin,
    # "wiiu": launch_cemu,   later
}
