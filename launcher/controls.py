"""RetroShelf's controls: one set of actions, translated for every controller.

Layers, from general to specific (the most specific wins):
  1. Your controls: a keyboard key and a gamepad button for each action
     (Move, Confirm, Back, Pause, ...). This is what most people edit.
  2. Controller type: adjustments for the kind of controller a player holds
     (Xbox, Nintendo, PlayStation, GameCube). By default each type puts
     Confirm on the button labeled A (Cross on PlayStation), so the letters on
     your controller match what games show.
  3. Console exceptions: rare one-off changes for a single console.

Every console button belongs to exactly one action (NES A -> Confirm,
GameCube Z -> Right shoulder, ...), so each button has one clear source.
At launch the layers are combined per player and written as RetroArch and
Dolphin settings. Games decide what each button does.

Wii Remotes are separate and keep their own fixed setup (wii_mode, wii_keyboard).
Settings live in controls.json next to this file (ignored by git).
"""
import copy
import json
import platform
import threading
from contextlib import contextmanager
from pathlib import Path

import store

SYSTEM = platform.system()  # "Darwin", "Windows", "Linux"
VERSION = 4

# ------------------------------------------------------------ gamepad positions
POSITION_LABELS = {
    "south": "Bottom button", "east": "Right button", "west": "Left button", "north": "Top button",
    "l": "Left bumper", "r": "Right bumper", "zl": "Left trigger", "zr": "Right trigger",
    "start": "Start / Menu", "select": "Select / View", "home": "Home / Guide",
    "l3": "Left stick click", "r3": "Right stick click",
    "up": "D-pad up", "down": "D-pad down", "left": "D-pad left", "right": "D-pad right",
    "ls_up": "Left stick up", "ls_down": "Left stick down", "ls_left": "Left stick left", "ls_right": "Left stick right",
    "rs_up": "Right stick up", "rs_down": "Right stick down", "rs_left": "Right stick left", "rs_right": "Right stick right",
    "": "Not set",
}
BUTTON_POSITIONS = ["south", "east", "west", "north", "l", "r", "zl", "zr", "start", "select", "l3", "r3", ""]
DIRECTION_POSITIONS = ["up", "down", "left", "right", "ls_up", "ls_down", "ls_left", "ls_right",
                       "rs_up", "rs_down", "rs_left", "rs_right", ""]

# ------------------------------------------------------------ layer 1: actions
DIRS = ["up", "down", "left", "right"]
ACTIONS = (
    [{"id": f"move_{d}", "label": f"Move {d}", "group": "Move", "kind": "direction"} for d in DIRS] +
    [{"id": "confirm", "label": "Confirm", "group": "Buttons", "kind": "button"},
     {"id": "back", "label": "Back", "group": "Buttons", "kind": "button"},
     {"id": "extra1", "label": "Extra 1", "group": "Buttons", "kind": "button"},
     {"id": "extra2", "label": "Extra 2", "group": "Buttons", "kind": "button"},
     {"id": "shoulder_l", "label": "Left shoulder", "group": "Buttons", "kind": "button"},
     {"id": "shoulder_r", "label": "Right shoulder", "group": "Buttons", "kind": "button"},
     {"id": "trigger_l", "label": "Left trigger", "group": "Buttons", "kind": "button"},
     {"id": "trigger_r", "label": "Right trigger", "group": "Buttons", "kind": "button"},
     {"id": "pause", "label": "Pause / Menu", "group": "Buttons", "kind": "button"},
     {"id": "select", "label": "Select / Map", "group": "Buttons", "kind": "button"},
     {"id": "walk", "label": "Walk (half tilt)", "group": "Buttons", "kind": "key",
      "hint": "Keyboard only: hold to tilt the stick partway on consoles with an analog stick"}] +
    [{"id": f"camera_{d}", "label": f"Camera {d}", "group": "Camera", "kind": "direction"} for d in DIRS] +
    [{"id": f"dpad_{d}", "label": f"D-pad {d}", "group": "D-pad", "kind": "direction"} for d in DIRS]
)
ACTION_IDS = [a["id"] for a in ACTIONS]
ACTION_LABELS = {a["id"]: a["label"] for a in ACTIONS}
FACE_ACTIONS = ["confirm", "back", "extra1", "extra2"]
SYSTEM_KEYS = [("Quit game", "escape"), ("Emulator menu", "f1"), ("Save state", "f2"), ("Load state", "f4")]
RESERVED_KEYS = {"escape", "f1", "f2", "f4"}
WALK_RANGE = 50.0   # percent of full tilt while Walk is held

# Gamepad side of the face actions for the base layout (used by unknown controllers).
LAYOUT_PADS = {
    "nintendo": {"confirm": "east", "back": "south", "extra1": "north", "extra2": "west"},  # A on the right
    "xbox":     {"confirm": "south", "back": "east", "extra1": "west", "extra2": "north"},  # A on the bottom
}
OTHER_PADS = {"shoulder_l": "l", "shoulder_r": "r", "trigger_l": "zl", "trigger_r": "zr", "pause": "start", "select": "select"}


def _dirs(prefix, keys):
    return {f"{prefix}_{d}": k for d, k in zip(DIRS, keys)}


# Keyboard presets. Left shoulder and Left trigger share a key on purpose: no
# console has both, so L is the same key everywhere (SNES L, GBA L, GameCube L).
# Right can't share: the GameCube has both Z (right shoulder) and R (right trigger).
KEYBOARD_PRESETS = {
    # Mirrors a controller: left hand moves, right hand presses the button diamond.
    "laptop": {**_dirs("move", "wsad"), "confirm": "l", "back": "k", "extra1": "i", "extra2": "j",
               "shoulder_l": "q", "shoulder_r": "e", "trigger_l": "q", "trigger_r": "o",
               "pause": "enter", "select": "backspace", "walk": "lshift",
               **_dirs("camera", ["up", "down", "left", "right"]), **_dirs("dpad", "tgfh")},
    # RetroArch's own keys (arrows, X/Z/S/A, Q/W, Enter, Right Shift). RetroArch has
    # no keys for triggers, camera or a second D-pad, so those come from Dolphin's.
    "retroarch": {**_dirs("move", ["up", "down", "left", "right"]), "confirm": "x", "back": "z", "extra1": "s", "extra2": "a",
                  "shoulder_l": "q", "shoulder_r": "w", "trigger_l": "q", "trigger_r": "e",
                  "pause": "enter", "select": "rshift", "walk": "",
                  **_dirs("camera", "ikjl"), **_dirs("dpad", "tgfh")},
    # Dolphin's GameCube keys (A=X, B=Z, X=C, Y=S, Z=D, L=Q, R=W, stick = arrows,
    # C-stick = I/K/J/L, D-pad = T/G/F/H). Select, which GameCube doesn't have, is Right Shift.
    "dolphin": {**_dirs("move", ["up", "down", "left", "right"]), "confirm": "x", "back": "z", "extra1": "c", "extra2": "s",
                "shoulder_l": "q", "shoulder_r": "d", "trigger_l": "q", "trigger_r": "w",
                "pause": "enter", "select": "rshift", "walk": "lshift",
                **_dirs("camera", "ikjl"), **_dirs("dpad", "tgfh")},
}
PRESET_NAMES = {"laptop": "WASD + IJKL", "retroarch": "RetroArch (+ GameCube)", "dolphin": "Dolphin (+ other consoles)"}

# ------------------------------------------------------------ layer 2: controller types
# Built-in layers. "pads" places the face actions so Confirm sits on the button
# printed A (Cross on PlayStation). Turn "match_labels" off to use your base layout.
DEVICE_LAYERS = {
    "xbox":        {"match_labels": True, "pads": {"confirm": "south", "back": "east", "extra1": "west", "extra2": "north"}},
    "nintendo":    {"match_labels": True, "pads": {"confirm": "east", "back": "south", "extra1": "north", "extra2": "west"}},
    "playstation": {"match_labels": True, "pads": {"confirm": "south", "back": "east", "extra1": "west", "extra2": "north"}},
    # A GameCube controller through an adapter: the big A reports as the bottom
    # button and B as the left one on most adapters. Check with Test a controller.
    "gamecube":    {"match_labels": True, "pads": {"confirm": "south", "back": "west", "extra1": "east", "extra2": "north"}},
    # Nintendo's own adapter: for GameCube games Dolphin reads it directly (exact layout,
    # real analog triggers). Other consoles use the same table as "gamecube".
    "gamecube_adapter": {"match_labels": True, "passthrough": True,
                         "pads": {"confirm": "south", "back": "west", "extra1": "east", "extra2": "north"}},
    "generic":     {"match_labels": False, "pads": {}},
}


def build_actions(preset: str = "laptop", layout: str = "nintendo") -> dict:
    kb = KEYBOARD_PRESETS.get(preset, KEYBOARD_PRESETS["laptop"])
    pads = {**LAYOUT_PADS.get(layout, LAYOUT_PADS["nintendo"]), **OTHER_PADS}
    return {a["id"]: ({"key": kb.get(a["id"], ""), "pad": pads.get(a["id"], "")} if a["kind"] == "button"
                      else {"key": kb.get(a["id"], "")}) for a in ACTIONS}


# ------------------------------------------------------------ console buttons -> actions
_MOVE_DPAD = [(d.capitalize(), f"move_{d}", d) for d in DIRS]
CONTROLLERS = {
    "nes":  _MOVE_DPAD + [("A", "confirm", None), ("B", "back", None), ("Start", "pause", None), ("Select", "select", None)],
    "snes": _MOVE_DPAD + [("A", "confirm", None), ("B", "back", None), ("X", "extra1", None), ("Y", "extra2", None),
                          ("L", "shoulder_l", None), ("R", "shoulder_r", None), ("Start", "pause", None), ("Select", "select", None)],
    "gb":   _MOVE_DPAD + [("A", "confirm", None), ("B", "back", None), ("Start", "pause", None), ("Select", "select", None)],
    "gbc":  _MOVE_DPAD + [("A", "confirm", None), ("B", "back", None), ("Start", "pause", None), ("Select", "select", None)],
    "gba":  _MOVE_DPAD + [("A", "confirm", None), ("B", "back", None), ("L", "shoulder_l", None), ("R", "shoulder_r", None),
                          ("Start", "pause", None), ("Select", "select", None)],
    "ngc":  [(f"Stick {d.capitalize()}", f"move_{d}", f"ls_{d}") for d in DIRS] +
            [(f"C-Stick {d.capitalize()}", f"camera_{d}", f"rs_{d}") for d in DIRS] +
            [(f"D-Pad {d.capitalize()}", f"dpad_{d}", d) for d in DIRS] +
            [("A", "confirm", None), ("B", "back", None), ("X", "extra1", None), ("Y", "extra2", None),
             ("Z", "shoulder_r", None), ("L", "trigger_l", None), ("R", "trigger_r", None), ("Start", "pause", None)],
}
CONSOLE_NAMES = {"nes": "NES", "snes": "SNES", "gb": "Game Boy", "gbc": "Game Boy Color",
                 "gba": "Game Boy Advance", "ngc": "GameCube"}


def _check_partition():
    """Each console button belongs to exactly one action (the groups don't overlap)."""
    for console, rows in CONTROLLERS.items():
        names = [r[0] for r in rows]
        assert len(names) == len(set(names)), f"{console}: a button is listed twice"
        assert all(r[1] in ACTION_IDS for r in rows), f"{console}: unknown action"
_check_partition()


def buttons_for_action(action: str) -> list:
    """Which console buttons an action drives, e.g. Confirm -> NES A, SNES A, ..."""
    return [f"{CONSOLE_NAMES[c]} {b}" for c, rows in CONTROLLERS.items() for b, a, _ in rows if a == action]


# Games that are hard to play on a keyboard because they rely on analog control.
# Keyed by the disc's game ID.
GAMEPAD_RECOMMENDED = {
    "GMSE01": "Spraying water uses light and hard presses of R. Keyboard keys are always a hard press.",
    "GALE01": "Light shields and precise stick angles need analog controls.",
    "GMBE8P": "Steering the ball needs fine analog stick control.",
    "GFZE01": "Steering and drifting need analog control.",
    "GZLE01": "Sailing and camera control are much easier with analog sticks.",
}


DEFAULTS = {
    "version": VERSION,
    "layout": "nintendo",            # base gamepad layout (used by unrecognized controllers)
    "preset": "laptop",              # last keyboard preset applied
    "keyboard_follows_layout": True, # switching layout also moves the keyboard's button diamond
    "actions": build_actions(),      # layer 1
    "device_layers": {},             # layer 2 edits: {"xbox": {"match_labels": False, "pads": {...}}}
    "overrides": {},                 # layer 3: {"nes": {"A": {"key": "m"}}}
    "player_order": [],              # controller keys, player 2 first...
    "device_types": {},              # "this controller is actually...": {device key: type}
    "known_devices": {},             # controllers seen before: {device key: {"name", "type"}}
    "notice": None,                  # one-time message for the Controls page
    "wii_mode": "auto",              # auto | real | remote_mouse | gamepad | keyboard
    "wii_keyboard": {                # Wii Remote on keyboard + mouse/touchpad (fixed)
        "pointer": "mouse", "A": "click_left", "B": "click_right",
        "up": "up", "down": "down", "left": "left", "right": "right",
        "1": "1", "2": "2", "-": "minus", "+": "equals", "Home": "h",
        "shake": "space",
        "nunchuk_up": "w", "nunchuk_down": "s", "nunchuk_left": "a", "nunchuk_right": "d",
        "C": "c", "Z": "z",
    },
    "dolphin_gamepad_name": "",      # set if Dolphin names your controller differently
}


# ------------------------------------------------------------ combining the layers
def device_layer(data: dict, kind: str) -> dict:
    base = copy.deepcopy(DEVICE_LAYERS.get(kind or "generic", DEVICE_LAYERS["generic"]))
    edits = data.get("device_layers", {}).get(kind or "generic", {})
    if "match_labels" in edits:
        base["match_labels"] = edits["match_labels"]
    base["pads"].update(edits.get("pads", {}))
    return base


def resolved(data: dict, console: str, device_type: str = None) -> dict:
    """One console's buttons for one player: {button: {"pad", "key", "action", "custom", "source"}}.
    device_type is the player's controller type (None = keyboard / unknown)."""
    layer = device_layer(data, device_type) if device_type else None
    use_layer = bool(layer and layer.get("match_labels"))
    own = data.get("overrides", {}).get(console, {})
    out = {}
    for button, action, dir_pad in CONTROLLERS[console]:
        bind = data["actions"].get(action, {})
        pad, source = bind.get("pad", ""), "Your controls"
        if dir_pad is not None:
            pad = dir_pad
        elif use_layer and action in layer["pads"]:
            pad, source = layer["pads"][action], "Controller type"
        row = {"pad": pad, "key": bind.get("key", ""), "action": action, "custom": False, "source": source}
        if button in own:
            row.update({k: v for k, v in own[button].items() if k in ("pad", "key")})
            row["custom"], row["source"] = True, "Exception"
        out[button] = row
    return out


def conflicts(data: dict) -> dict:
    """Actions that end up sharing a key or a gamepad button on the same console.
    Two actions may share a key when no console uses both (like Left shoulder
    and Left trigger). Returns {action: [{"field", "with", "consoles"}]}."""
    found = {}
    for console in CONTROLLERS:
        table = resolved(data, console)
        for field in ("key", "pad"):
            groups = {}
            for button, row in table.items():
                if row[field]:
                    groups.setdefault(row[field], []).append(row["action"])
            for actions in groups.values():
                if len(set(actions)) > 1:
                    for a in actions:
                        for other in actions:
                            if other != a:
                                found.setdefault(a, {}).setdefault((field, other), set()).add(CONSOLE_NAMES[console])
    return {a: [{"field": f, "with": ACTION_LABELS[o], "consoles": sorted(cs)} for (f, o), cs in items.items()]
            for a, items in found.items()}


def gamepad_note(game_id: str):
    return GAMEPAD_RECOMMENDED.get((game_id or "")[:6])


# ------------------------------------------------------------ converting older files
def _count_exceptions(converted: dict) -> int:
    return sum(len(b) for b in converted["overrides"].values())


# Where older versions put GameCube buttons by default. Not a customization.
_OLD_GC_DEFAULT_PADS = {"A": "south", "B": "west", "X": "east", "Y": "north", "Z": "r", "L": "zl", "R": "zr", "Start": "start"}


def _was_customized(console: str, button: str, field: str, old_value: str) -> bool:
    """Only carry over what the person actually set. An empty key was a gap in
    an old preset (now filled), and old GameCube default positions were defaults."""
    if field == "key" and old_value == "":
        return False
    if field == "pad" and console == "ngc" and _OLD_GC_DEFAULT_PADS.get(button) == old_value:
        return False
    return True


def _from_tables(tables: dict, preset: str, layout: str) -> dict:
    """Per-console tables -> actions (from a preset and layout) plus exceptions."""
    actions = build_actions(preset, layout)
    data = {"actions": actions, "overrides": {}}
    for console, table in tables.items():
        if console not in CONTROLLERS:
            continue
        base = resolved({"actions": actions, "overrides": {}}, console)
        for button, bind in table.items():
            if button in base:
                diff = {k: bind[k] for k in ("pad", "key")
                        if k in bind and bind[k] != base[button][k] and _was_customized(console, button, k, bind[k])}
                if diff:
                    data["overrides"].setdefault(console, {})[button] = diff
    return data


def _best_fit(tables: dict) -> tuple:
    """Pick the preset and layout that explain the most buttons, so the fewest exceptions remain."""
    best = None
    for preset in KEYBOARD_PRESETS:
        for layout in LAYOUT_PADS:
            conv = _from_tables(tables, preset, layout)
            score = _count_exceptions(conv)
            if best is None or score < best[0]:
                best = (score, preset, layout, conv)
    return best[1], best[2], best[3]


_V1_POS_KEYS = {"up": "w", "down": "s", "left": "a", "right": "d", "north": "i", "west": "j", "south": "k", "east": "l",
                "l": "q", "r": "e", "zl": "u", "zr": "o", "start": "enter", "select": "backspace",
                "ls_up": "w", "ls_down": "s", "ls_left": "a", "ls_right": "d",
                "rs_up": "up", "rs_down": "down", "rs_left": "left", "rs_right": "right"}
_V1_PRESETS = {"laptop": _V1_POS_KEYS,
               "classic": {**_V1_POS_KEYS, "up": "up", "down": "down", "left": "left", "right": "right",
                           "north": "s", "west": "a", "south": "z", "east": "x", "l": "q", "r": "w", "zl": "1", "zr": "3",
                           "select": "rshift", "ls_up": "up", "ls_down": "down", "ls_left": "left", "ls_right": "right",
                           "rs_up": "i", "rs_down": "k", "rs_left": "j", "rs_right": "l"},
               "retroarch": None, "dolphin": None}


def _v1_untouched(saved: dict) -> bool:
    """A version 1 file that still matches its preset exactly (nothing customized)."""
    preset = saved.get("keyboard_preset")
    ref = _V1_PRESETS.get(preset)
    if not ref or saved.get("consoles") or saved.get("console_keys"):
        return False
    kb = saved.get("keyboard", {})
    return all(kb.get(k, v) == v for k, v in ref.items())


def _v1_to_tables(saved: dict) -> dict:
    layout = saved.get("layout", "nintendo")
    kb = {**_V1_POS_KEYS, **saved.get("keyboard", {})}
    face = LAYOUT_PADS[layout]
    old_default = {"ngc": {"A": "south", "B": "west", "X": "east", "Y": "north", "Z": "r", "L": "zl", "R": "zr", "Start": "start"}}
    tables = {}
    for console, rows in CONTROLLERS.items():
        table = {}
        for button, action, dir_pad in rows:
            if dir_pad is not None:
                pad = dir_pad
            else:
                pad = old_default.get(console, {}).get(button) or face.get(action) or OTHER_PADS.get(action, "")
            pad = saved.get("consoles", {}).get(console, {}).get(button, pad)
            key = saved.get("console_keys", {}).get(console, {}).get(button, kb.get(pad, ""))
            table[button] = {"pad": pad, "key": key}
        tables[console] = table
    return tables


def _migrate(saved: dict) -> dict:
    version = saved.get("version", 1)
    if version >= 4:
        return saved
    keep = {k: saved[k] for k in ("wii_mode", "wii_keyboard", "dolphin_gamepad_name") if k in saved}
    if version == 3:
        return {**saved, "version": VERSION}
    if version == 1 and _v1_untouched(saved):
        # Nothing was customized: start fresh on the matching new preset, no exceptions.
        preset = {"classic": "retroarch"}.get(saved["keyboard_preset"], saved["keyboard_preset"])
        layout = saved.get("layout", "nintendo")
        return {**keep, "layout": layout, "preset": preset, "actions": build_actions(preset, layout), "overrides": {},
                "notice": {"kind": "converted", "exceptions": 0}}
    tables = saved.get("controllers", {}) if version == 2 else _v1_to_tables(saved)
    preset, layout, conv = _best_fit(tables)
    return {**keep, "layout": layout, "preset": preset, **conv,
            "notice": {"kind": "converted", "exceptions": _count_exceptions(conv)}}


# ------------------------------------------------------------ load / save / update
def load(path: Path) -> dict:
    data = copy.deepcopy(DEFAULTS)
    saved = store.load(path, None)     # a broken file is kept aside and the defaults are used
    if not isinstance(saved, dict):
        return data
    old_version = saved.get("version", 1)
    if old_version < VERSION:
        backup = path.with_name(f"{path.stem}.v{old_version}.backup.json")
        if not backup.exists():
            backup.write_text(json.dumps(saved, indent=2))   # keep the original, just in case
    saved = _migrate(saved)
    for k, v in saved.items():
        if k == "actions":
            for a, bind in v.items():
                if a in data["actions"]:
                    data["actions"][a].update({kk: vv for kk, vv in bind.items() if kk in data["actions"][a]})
        elif k == "overrides":
            data["overrides"] = {c: dict(b) for c, b in v.items() if c in CONTROLLERS}
        elif isinstance(v, dict) and isinstance(data.get(k), dict):
            data[k].update(v)
        elif k in DEFAULTS:
            data[k] = v
    data["version"] = VERSION
    return data


def save(path: Path, data: dict):
    store.save(path, data)


# The page can send several requests at once (a controller connecting while a
# setting is saved). One lock makes each read-change-write happen on its own,
# so a request holding an older copy can never overwrite a newer save.
_LOCK = threading.RLock()


def read(path: Path) -> dict:
    with _LOCK:
        return load(path)


@contextmanager
def editing(path: Path):
    """with editing(path) as data: ... changes are saved when the block ends,
    only if something actually changed."""
    with _LOCK:
        try:
            on_disk = json.loads(path.read_text()).get("version") if path.exists() else None
        except (ValueError, OSError):
            on_disk = None
        data = load(path)
        before = json.dumps(data, sort_keys=True)
        yield data
        # Save if something changed, or if the file was an older version that was just converted.
        if json.dumps(data, sort_keys=True) != before or on_disk != VERSION:
            save(path, data)


def _apply_layout(data: dict, layout: str):
    """Change which gamepad button is Confirm/Back/Extra for unrecognized
    controllers. With keyboard_follows_layout, the keyboard's face keys move
    the same way, so the key diamond keeps matching the gamepad."""
    old = {a: data["actions"][a]["pad"] for a in FACE_ACTIONS}
    new = LAYOUT_PADS[layout]
    if data.get("keyboard_follows_layout", True):
        key_at = {old[a]: data["actions"][a]["key"] for a in FACE_ACTIONS}
        if len(key_at) == 4:   # each face action on its own position: safe to move keys with them
            for a in FACE_ACTIONS:
                data["actions"][a]["key"] = key_at.get(new[a], data["actions"][a]["key"])
    for a in FACE_ACTIONS:
        data["actions"][a]["pad"] = new[a]
    data["layout"] = layout


def update(data: dict, changes: dict) -> dict:
    """Apply one change from the Controls page:
      {"action": {"id": "confirm", "key": "m"}} / {"action": {"id": "confirm", "pad": "south"}}
      {"apply_preset": "retroarch", "keep_exceptions": True}
      {"apply_layout": "xbox"}
      {"keyboard_follows_layout": False}
      {"device_layer": {"type": "xbox", "match_labels": False}} / {"device_layer": {"type": "xbox", "action": "confirm", "pad": "east"}}
      {"reset_device_layer": "xbox"}
      {"device_type": {"key": "<device key>", "type": "nintendo"}}   ("this controller is actually...")
      {"player_order": ["<device key>", ...]}
      {"seen_devices": [{"key", "name", "type"}, ...]}
      {"override": {"console": "nes", "button": "A", "key": "m"}} / {"clear_override": {...}} / {"reset_console": "nes"}
      {"dismiss_notice": True}, {"reset": "all"}, {"wii_mode": ...}, {"dolphin_gamepad_name": ...}"""
    if "action" in changes:
        a = changes["action"]
        bind = data["actions"][a["id"]]
        if "key" in a and a["key"] not in RESERVED_KEYS:
            bind["key"] = a["key"]
        if "pad" in a and "pad" in bind:
            bind["pad"] = a["pad"]
    if "apply_preset" in changes and changes["apply_preset"] in KEYBOARD_PRESETS:
        kb = KEYBOARD_PRESETS[changes["apply_preset"]]
        for a, bind in data["actions"].items():
            bind["key"] = kb.get(a, "")
        if data.get("keyboard_follows_layout", True) and data.get("layout") == "xbox":
            # The preset's diamond is drawn for the Nintendo layout; turn it to match.
            data["actions"].update({a: dict(data["actions"][a], pad=LAYOUT_PADS["nintendo"][a]) for a in FACE_ACTIONS})
            _apply_layout(data, "xbox")
        if not changes.get("keep_exceptions", True):
            data["overrides"] = {}
        data["preset"] = changes["apply_preset"]
    if "apply_layout" in changes and changes["apply_layout"] in LAYOUT_PADS:
        _apply_layout(data, changes["apply_layout"])
    if "keyboard_follows_layout" in changes:
        data["keyboard_follows_layout"] = bool(changes["keyboard_follows_layout"])
    if "device_layer" in changes:
        d = changes["device_layer"]
        edits = data["device_layers"].setdefault(d["type"], {})
        if "match_labels" in d:
            edits["match_labels"] = bool(d["match_labels"])
        if "action" in d:
            edits.setdefault("pads", {})[d["action"]] = d["pad"]
    if "reset_device_layer" in changes:
        data["device_layers"].pop(changes["reset_device_layer"], None)
    if "device_type" in changes:
        d = changes["device_type"]
        if d.get("type"):
            data["device_types"][d["key"]] = d["type"]
        else:
            data["device_types"].pop(d["key"], None)
    if "player_order" in changes:
        data["player_order"] = list(changes["player_order"])
    if "seen_devices" in changes:
        for dev in changes["seen_devices"]:
            data["known_devices"][dev["key"]] = {"name": dev["name"], "type": dev.get("type")}
    if "override" in changes:
        o = changes["override"]
        entry = data["overrides"].setdefault(o["console"], {}).setdefault(o["button"], {})
        if "key" in o and o["key"] not in RESERVED_KEYS:
            entry["key"] = o["key"]
        if "pad" in o:
            entry["pad"] = o["pad"]
    if "clear_override" in changes:
        o = changes["clear_override"]
        data["overrides"].get(o["console"], {}).pop(o["button"], None)
        if not data["overrides"].get(o["console"]):
            data["overrides"].pop(o["console"], None)
    if "reset_console" in changes:
        data["overrides"].pop(changes["reset_console"], None)
    if changes.get("dismiss_notice"):
        data["notice"] = None
    if changes.get("reset") == "all":
        keep = {k: data[k] for k in ("player_order", "device_types", "known_devices")}
        data.clear()
        data.update(copy.deepcopy(DEFAULTS))
        data.update(keep)
    for k in ("wii_mode", "dolphin_gamepad_name"):
        if k in changes:
            data[k] = changes[k]
    return data


# ------------------------------------------------------------ legend
def key_label(name: str) -> str:
    names = {"enter": "Enter", "backspace": "Backspace", "escape": "Esc", "space": "Space", "tab": "Tab",
             "lshift": "Left Shift", "rshift": "Right Shift", "up": "↑", "down": "↓", "left": "←", "right": "→",
             "minus": "-", "equals": "=", "click_left": "Left click", "click_right": "Right click", "mouse": "Mouse",
             "f1": "F1", "f2": "F2", "f4": "F4"}
    return names.get(name, name.upper()) if name else "—"


def legend(data: dict, console: str, device_type: str = None) -> list:
    """Each button with its action, gamepad input and key, for a game's Controls card."""
    if console == "wii":
        w = data["wii_keyboard"]
        rows = [("Point", "Right stick", "Mouse / touchpad"), ("A", "Bottom button", key_label(w["A"])),
                ("B", "Right trigger", key_label(w["B"])), ("D-pad", "D-pad", "Arrow keys"),
                ("1 / 2", "Left / top button", f"{key_label(w['1'])} / {key_label(w['2'])}"),
                ("− / +", "Select / Start", f"{key_label(w['-'])} / {key_label(w['+'])}"),
                ("Shake", "Right bumper", key_label(w["shake"])),
                ("Nunchuk stick", "Left stick", "W A S D"), ("C / Z", "Left bumper / left trigger",
                                                             f"{key_label(w['C'])} / {key_label(w['Z'])}")]
        return [{"button": b, "pad": p, "key": k} for b, p, k in rows]
    if console not in CONTROLLERS:
        return []
    table = resolved(data, console, device_type)
    rows, grouped = [], set()
    groups = [("D-pad", ["Up", "Left", "Down", "Right"]), ("Stick", [f"Stick {d}" for d in ["Up", "Left", "Down", "Right"]]),
              ("C-Stick", [f"C-Stick {d}" for d in ["Up", "Left", "Down", "Right"]]),
              ("D-Pad", [f"D-Pad {d}" for d in ["Up", "Left", "Down", "Right"]])]
    for label, names in groups:
        if all(n in table for n in names):
            grouped.update(names)
            pads = {table[n]["pad"] for n in names}
            pad = ("D-pad" if pads <= {"up", "down", "left", "right"} else
                   "Left stick" if all(p.startswith("ls_") for p in pads) else
                   "Right stick" if all(p.startswith("rs_") for p in pads) else "Custom")
            keys = [table[n]["key"] for n in names]
            rows.append({"button": label, "pad": pad, "key": " ".join(key_label(k) for k in keys) if any(keys) else "—"})
    for button, row in table.items():
        if button not in grouped:
            label = ACTION_LABELS[row["action"]]
            same = label.lower().split(" ")[0] == button.lower()   # "Select (Select / Map)" -> "Select"
            rows.append({"button": button if same else f"{button} ({label})",
                         "pad": POSITION_LABELS.get(row["pad"], row["pad"]), "key": key_label(row["key"])})
    if any(r["action"].startswith("move_") for r in table.values()) and console == "ngc" and data["actions"]["walk"]["key"]:
        rows.append({"button": "Walk (half tilt)", "pad": "Tilt the stick partway", "key": key_label(data["actions"]["walk"]["key"])})
    rows.append({"button": "Quit game", "pad": "—", "key": "Esc"})
    return rows


# ------------------------------------------------------------ RetroArch
# RetroArch's "RetroPad" slots: name used in settings, and its id.
RETROPAD = {"b": 0, "y": 1, "select": 2, "start": 3, "up": 4, "down": 5, "left": 6, "right": 7,
            "a": 8, "x": 9, "l": 10, "r": 11, "l2": 12, "r2": 13, "l3": 14, "r3": 15}
# Gamepad position -> the RetroPad slot it arrives on (RetroArch's autoconfig is positional).
POSITION_TO_RETROPAD = {"south": "b", "west": "y", "select": "select", "start": "start",
                        "up": "up", "down": "down", "left": "left", "right": "right",
                        "east": "a", "north": "x", "l": "l", "r": "r", "zl": "l2", "zr": "r2", "l3": "l3", "r3": "r3"}
# The RetroPad slot each console button is read from inside the cores we use.
BUTTON_TO_RETROPAD = {"A": "a", "B": "b", "X": "x", "Y": "y", "L": "l", "R": "r", "Start": "start", "Select": "select",
                      "Up": "up", "Down": "down", "Left": "left", "Right": "right"}
# Folder name RetroArch uses for each core's remap files.
CORE_REMAP_DIRS = {"mesen_libretro": "Mesen", "snes9x_libretro": "Snes9x", "mgba_libretro": "mGBA"}

RA_KEY = {"lshift": "shift", "rshift": "rshift"}
# Default RetroArch hotkeys that sit on letter keys. Turned off so a game
# button never triggers one. F1 (menu), F2/F4 (save/load state), Esc (quit) stay.
RA_HOTKEYS_OFF = ["input_hold_fast_forward", "input_hold_slowmotion", "input_toggle_slowmotion",
                  "input_frame_advance", "input_netplay_game_watch", "input_movie_record_toggle",
                  "input_cheat_toggle", "input_cheat_index_plus", "input_cheat_index_minus",
                  "input_reset", "input_rewind", "input_shader_next", "input_shader_prev",
                  "input_osk_toggle", "input_ai_service", "input_streaming_toggle", "input_recording_toggle",
                  "input_runahead_toggle", "input_preemptive_frames_toggle", "input_overlay_next",
                  "input_game_focus_toggle"]


def retroarch_settings(data: dict, console: str, core_file: str, game_stem: str, remap_root: Path,
                       players: list = None) -> dict:
    """RetroArch settings for one launch.

    RetroArch reads keyboard and gamepads into a positional "RetroPad" per
    player, then applies the remap file. For each player we build that
    player's table (base + their controller's type + console exceptions) and
    write remap lines that turn positions into console buttons. Player 1's
    keyboard keys are bound to the slots player 1's remap reads, so keyboard
    and gamepad agree. Players 2-4 are gamepad only."""
    players = players or [{"player": 1, "keyboard": True, "device": None, "type": None}]
    out = {}
    lines = []
    for p in players:
        n = p["player"]
        table = resolved(data, console, p.get("type"))
        targets = dict(RETROPAD)                      # every slot is itself unless set below
        taken = set()
        keys = {}
        for button, bind in table.items():
            native = BUTTON_TO_RETROPAD.get(button)
            if not native:
                continue
            slot = POSITION_TO_RETROPAD.get(bind["pad"])
            if not slot or slot in taken:
                slot = native if native not in taken else None
            if not slot:
                continue
            taken.add(slot)
            targets[slot] = RETROPAD[native]
            if p.get("keyboard") and bind["key"]:
                keys[slot] = RA_KEY.get(bind["key"], bind["key"])
        for slot in RETROPAD:
            out[f"input_player{n}_{slot}"] = keys.get(slot, "nul")
        out[f"input_player{n}_analog_dpad_mode"] = "1"   # the left stick also works as the D-pad
        lines += [f'input_player{n}_btn_{slot} = "{rid}"' for slot, rid in targets.items()]
    for hotkey in RA_HOTKEYS_OFF:
        out[hotkey] = "nul"
    out.update({"input_exit_emulator": "escape", "input_menu_toggle": "f1",
                "input_save_state": "f2", "input_load_state": "f4",
                "input_remapping_directory": str(remap_root),
                "auto_remaps_enable": True, "remap_save_on_exit": False})
    core_dir = remap_root / CORE_REMAP_DIRS.get(core_file, core_file)
    core_dir.mkdir(parents=True, exist_ok=True)
    (core_dir / f"{game_stem}.rmp").write_text("\n".join(lines) + "\n")
    return out


# ------------------------------------------------------------ Dolphin
DOLPHIN_KEYBOARD_DEVICE = {"Darwin": "Quartz/0/Keyboard & Mouse", "Windows": "DInput/0/Keyboard Mouse"}.get(
    SYSTEM, "XInput2/0/Virtual core pointer")

if SYSTEM == "Darwin":
    DOLPHIN_KEYS = {"up": "Up Arrow", "down": "Down Arrow", "left": "Left Arrow", "right": "Right Arrow",
                    "enter": "Return", "backspace": "Backspace", "escape": "Escape", "space": "Space", "tab": "Tab",
                    "lshift": "Left Shift", "rshift": "Right Shift", "minus": "-", "equals": "="}
else:
    DOLPHIN_KEYS = {"up": "UP", "down": "DOWN", "left": "LEFT", "right": "RIGHT", "enter": "RETURN",
                    "backspace": "BACK", "escape": "ESCAPE", "space": "SPACE", "tab": "TAB",
                    "lshift": "LSHIFT", "rshift": "RSHIFT", "minus": "MINUS", "equals": "EQUALS"}
# Mouse buttons. Newer Dolphin on Mac calls them "Left Click"/"Right Click";
# older builds used "Click 0"/"Click 1". Both are written, joined with "|",
# so whichever name this Dolphin knows is the one that fires.
if SYSTEM == "Darwin":
    DOLPHIN_KEYS.update({"click_left": ["Left Click", "Click 0"], "click_right": ["Right Click", "Click 1"]})
elif SYSTEM == "Windows":
    DOLPHIN_KEYS.update({"click_left": "Click 0", "click_right": "Click 1"})
else:
    DOLPHIN_KEYS.update({"click_left": "Click 1", "click_right": "Click 3"})

# Dolphin's names for a standard (SDL) gamepad's inputs.
DOLPHIN_PAD = {"south": "Button S", "east": "Button E", "west": "Button W", "north": "Button N",
               "l": "Shoulder L", "r": "Shoulder R", "zl": "Trigger L", "zr": "Trigger R",
               "start": "Start", "select": "Back", "home": "Guide", "l3": "Thumb L", "r3": "Thumb R",
               "up": "Pad N", "down": "Pad S", "left": "Pad W", "right": "Pad E",
               "ls_up": "Left Y-", "ls_down": "Left Y+", "ls_left": "Left X-", "ls_right": "Left X+",
               "rs_up": "Right Y-", "rs_down": "Right Y+", "rs_left": "Right X-", "rs_right": "Right X+"}


def _dk(name: str) -> str:
    """A keyboard key in Dolphin's spelling, wrapped in backticks."""
    if not name:
        return ""
    names = DOLPHIN_KEYS.get(name, name.upper())
    if isinstance(names, list):
        return " | ".join(f"`{n}`" for n in names)
    return f"`{names}`"


def guess_gamepad_name(browser_ids: list) -> str:
    """Turn a browser's controller name into the name Dolphin likely uses.
    Chrome: 'Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e ...)'
    Safari: '45e-b13-Xbox Wireless Controller'"""
    import re
    if not browser_ids:
        return ""
    name = re.sub(r"\s*\(.*\)$", "", browser_ids[0])
    return re.sub(r"^[0-9a-f]+-[0-9a-f]+-", "", name).strip()


def _gc_section(data: dict, port: int, player: dict) -> list:
    """One GameCube port for one player: their gamepad if they have one,
    otherwise the keyboard (player 1 only)."""
    dev = player.get("device") if player else None
    if not dev and not (player and player.get("keyboard")):
        return [f"[GCPad{port}]", "Device = "]
    t = resolved(data, "ngc", player.get("type") if dev else None)
    name = data.get("dolphin_gamepad_name") if (dev and port == 1 and data.get("dolphin_gamepad_name")) else (dev or {}).get("name")
    def src(button):
        bind = t[button]
        if dev:
            return f"`{DOLPHIN_PAD[bind['pad']]}`" if bind["pad"] in DOLPHIN_PAD else ""
        return _dk(bind["key"])
    device = f"SDL/{dev.get('dolphin_index', 0)}/{name}" if dev else DOLPHIN_KEYBOARD_DEVICE
    lines = [f"[GCPad{port}]", f"Device = {device}"]
    for b in ["A", "B", "X", "Y", "Z", "Start"]:
        lines.append(f"Buttons/{b} = {src(b)}")
    for b in ["L", "R"]:
        lines.append(f"Triggers/{b} = {src(b)}")
    for d in ["Up", "Down", "Left", "Right"]:
        lines.append(f"Main Stick/{d} = {src('Stick ' + d)}")
    if not dev and data["actions"].get("walk", {}).get("key"):
        # Holding Walk tilts the stick partway, for walking on keyboard.
        lines.append(f"Main Stick/Modifier = {_dk(data['actions']['walk']['key'])}")
        lines.append(f"Main Stick/Modifier/Range = {WALK_RANGE}")
    for d in ["Up", "Down", "Left", "Right"]:
        lines.append(f"C-Stick/{d} = {src('C-Stick ' + d)}")
    for d in ["Up", "Down", "Left", "Right"]:
        lines.append(f"D-Pad/{d} = {src('D-Pad ' + d)}")
    return lines


# Dolphin's numbers for what is plugged into each GameCube port (Dolphin.ini, [Core] SIDevice0-3).
SI_NONE, SI_STANDARD_CONTROLLER, SI_WIIU_ADAPTER = 0, 6, 12


def _set_ini_values(path: Path, section: str, values: dict):
    """Change a few keys in an INI file and leave everything else as it is."""
    lines = path.read_text().splitlines() if path.exists() else []
    out, in_section, done = [], False, set()
    for line in lines:
        stripped = line.strip()
        if stripped.startswith("[") and stripped.endswith("]"):
            if in_section:
                out += [f"{k} = {v}" for k, v in values.items() if k not in done]
                done.update(values)
            in_section = stripped[1:-1] == section
        elif in_section and "=" in line and line.split("=", 1)[0].strip() in values:
            k = line.split("=", 1)[0].strip()
            out.append(f"{k} = {values[k]}")
            done.add(k)
            continue
        out.append(line)
    if in_section:
        out += [f"{k} = {v}" for k, v in values.items() if k not in done]
        done.update(values)
    if len(done) < len(values):
        out += ["", f"[{section}]"] + [f"{k} = {v}" for k, v in values.items() if k not in done]
    path.write_text("\n".join(out).strip() + "\n")


# A real Wii Remote read by Dolphin as an ordinary input device ("Bluetooth"
# source, needs WiimoteControllerInterface on). Its buttons, motion and Nunchuk
# drive an emulated Wii Remote, so the pointer can come from somewhere else.
WIIMOTE_DEVICE = "Bluetooth/0/Wii Remote"


def _remote_mouse_section(data: dict) -> list:
    """Wii Remote for buttons, motion and Nunchuk; the computer's mouse for pointing.
    For players with no sensor bar."""
    w = data["wii_keyboard"]
    mouse = lambda axis: f"`{DOLPHIN_KEYBOARD_DEVICE}:Cursor {axis}`"
    click = lambda key: " | ".join(f"`{DOLPHIN_KEYBOARD_DEVICE}:{n[1:-1]}`" for n in _dk(w[key]).split(" | "))
    lines = ["[Wiimote1]", "Source = 1", "Extension = Nunchuk", f"Device = {WIIMOTE_DEVICE}",
             f"Buttons/A = `A` | {click('A')}", f"Buttons/B = `B` | {click('B')}",
             "Buttons/1 = `1`", "Buttons/2 = `2`", "Buttons/- = `-`", "Buttons/+ = `+`", "Buttons/Home = `HOME`"]
    lines += [f"D-Pad/{d} = `{d}`" for d in ["Up", "Down", "Left", "Right"]]
    lines += [f"IR/Up = {mouse('Y-')}", f"IR/Down = {mouse('Y+')}",
              f"IR/Left = {mouse('X-')}", f"IR/Right = {mouse('X+')}"]
    lines += [f"IMUAccelerometer/{d} = `Accel {d}`" for d in ["Up", "Down", "Left", "Right", "Forward", "Backward"]]
    lines += [f"IMUGyroscope/{d} = `Gyro {d}`" for d in
              ["Pitch Up", "Pitch Down", "Roll Left", "Roll Right", "Yaw Left", "Yaw Right"]]
    lines += ["Nunchuk/Buttons/C = `Nunchuk C`", "Nunchuk/Buttons/Z = `Nunchuk Z`",
              "Nunchuk/Stick/Up = `Nunchuk Y+`", "Nunchuk/Stick/Down = `Nunchuk Y-`",
              "Nunchuk/Stick/Left = `Nunchuk X-`", "Nunchuk/Stick/Right = `Nunchuk X+`"]
    lines += [f"Nunchuk/IMUAccelerometer/{d} = `Nunchuk Accel {d}`"
              for d in ["Up", "Down", "Left", "Right", "Forward", "Backward"]]
    return lines


def _wii_section(data: dict, mode: str, pad_name: str) -> list:
    if mode == "real":
        return ["[Wiimote1]", "Source = 2"]
    if mode == "remote_mouse":
        return _remote_mouse_section(data)
    lines = ["[Wiimote1]", "Source = 1", "Extension = Nunchuk"]
    if mode == "keyboard":
        w = data["wii_keyboard"]
        lines.append(f"Device = {DOLPHIN_KEYBOARD_DEVICE}")
        lines += [f"Buttons/A = {_dk(w['A'])}", f"Buttons/B = {_dk(w['B'])}",
                  f"Buttons/1 = {_dk(w['1'])}", f"Buttons/2 = {_dk(w['2'])}",
                  f"Buttons/- = {_dk(w['-'])}", f"Buttons/+ = {_dk(w['+'])}", f"Buttons/Home = {_dk(w['Home'])}"]
        for d in ["up", "down", "left", "right"]:
            lines.append(f"D-Pad/{d.capitalize()} = {_dk(w[d])}")
        lines += ["IR/Up = `Cursor Y-`", "IR/Down = `Cursor Y+`", "IR/Left = `Cursor X-`", "IR/Right = `Cursor X+`"]
        lines += [f"Shake/{axis} = {_dk(w['shake'])}" for axis in "XYZ"]
        lines += [f"Nunchuk/Buttons/C = {_dk(w['C'])}", f"Nunchuk/Buttons/Z = {_dk(w['Z'])}"]
        for d in ["up", "down", "left", "right"]:
            lines.append(f"Nunchuk/Stick/{d.capitalize()} = {_dk(w['nunchuk_' + d])}")
        return lines
    p = lambda pos: f"`{DOLPHIN_PAD[pos]}`"
    lines.append(f"Device = SDL/0/{pad_name}")
    lines += [f"Buttons/A = {p('south')}", f"Buttons/B = {p('zr')}", f"Buttons/1 = {p('west')}",
              f"Buttons/2 = {p('north')}", f"Buttons/- = {p('select')}", f"Buttons/+ = {p('start')}",
              f"Buttons/Home = {p('home')}"]
    for d in ["up", "down", "left", "right"]:
        lines.append(f"D-Pad/{d.capitalize()} = {p(d)}")
    lines += [f"IR/Up = {p('rs_up')}", f"IR/Down = {p('rs_down')}", f"IR/Left = {p('rs_left')}", f"IR/Right = {p('rs_right')}"]
    lines += [f"Shake/{axis} = {p('r')}" for axis in "XYZ"]
    lines += [f"Nunchuk/Buttons/C = {p('l')}", f"Nunchuk/Buttons/Z = {p('zl')}"]
    for d, pos in [("Up", "ls_up"), ("Down", "ls_down"), ("Left", "ls_left"), ("Right", "ls_right")]:
        lines.append(f"Nunchuk/Stick/{d} = {p(pos)}")
    return lines


def write_dolphin(data: dict, user_dir: Path, players: list = None, wii_choice: str = "Auto") -> dict:
    """Write the controller files into the launcher's Dolphin folder.
    GameCube: one port per player (up to 4). If a Nintendo GameCube adapter is
    connected, Dolphin reads the adapter directly for all four ports instead.
    Wii: unchanged, one Wii Remote set up for player 1."""
    players = players or [{"player": 1, "keyboard": True, "device": None, "type": None}]
    cfg = user_dir / "Config"
    cfg.mkdir(parents=True, exist_ok=True)

    adapter = any(p.get("type") == "gamecube_adapter" and device_layer(data, "gamecube_adapter").get("passthrough")
                  for p in players)
    gc = []
    si = {}
    for port in range(1, 5):
        p = next((x for x in players if x["player"] == port), None)
        gc += _gc_section(data, port, p) if not adapter else [f"[GCPad{port}]", "Device = "]
        if adapter:
            si[f"SIDevice{port - 1}"] = SI_WIIU_ADAPTER
        else:
            si[f"SIDevice{port - 1}"] = SI_STANDARD_CONTROLLER if p else SI_NONE
    (cfg / "GCPadNew.ini").write_text("\n".join(gc) + "\n")
    _set_ini_values(cfg / "Dolphin.ini", "Core", si)

    p1 = players[0]
    pad_name = data.get("dolphin_gamepad_name") or (p1["device"]["name"] if p1.get("device") else "")
    have_pad = bool(pad_name)
    choice = {"Wii Remote": "real", "Remote + mouse": "remote_mouse",
              "Gamepad": "gamepad", "Keyboard": "keyboard"}.get(wii_choice)
    mode = choice or data.get("wii_mode", "auto")
    if mode == "auto":
        mode = "gamepad" if have_pad else "keyboard"
    if mode == "gamepad" and not have_pad:
        mode = "keyboard"
    wii = _wii_section(data, mode, pad_name)
    # Real remotes connect on their own when the game starts (no Refresh button
    # to press, since Dolphin's settings window never opens). Remote + mouse
    # also needs Dolphin to treat the remote as an ordinary input device.
    _set_ini_values(cfg / "Dolphin.ini", "Core", {
        "WiimoteContinuousScanning": mode in ("real", "remote_mouse"),
        "WiimoteControllerInterface": mode == "remote_mouse"})
    for n in (2, 3, 4):
        wii += [f"[Wiimote{n}]", "Source = 0"]
    (cfg / "WiimoteNew.ini").write_text("\n".join(wii) + "\n")
    return {"gamecube": "adapter" if adapter else ["gamepad" if x.get("device") else "keyboard" for x in players],
            "wii": mode, "ports": si}
