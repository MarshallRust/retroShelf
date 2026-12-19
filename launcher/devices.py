"""Which controllers are connected, and what kind each one is.

Two ways to see controllers:
  1. SDL (pysdl2), when installed. Works even if no button has been pressed,
     and gives the same names Dolphin uses, so Dolphin finds the controller.
  2. The launcher's page (the browser's gamepad list), as a fallback. Browsers
     only reveal a controller after one of its buttons is pressed.

Each controller gets a type, which picks its translation layer:
  xbox, nintendo, playstation, gamecube, gamecube_adapter, generic
"""
import re

TYPE_NAMES = {
    "xbox": "Xbox-style",
    "nintendo": "Nintendo-style",
    "playstation": "PlayStation",
    "gamecube": "GameCube controller",
    "gamecube_adapter": "GameCube adapter (Nintendo)",
    "generic": "Other controller",
}

# USB vendor IDs
VENDOR_TYPES = {
    "045e": "xbox",          # Microsoft
    "054c": "playstation",   # Sony
    "057e": "nintendo",      # Nintendo (Switch Pro, Joy-Con)
    "2dc8": "nintendo",      # 8BitDo in Switch / D-input mode
}
PRODUCT_TYPES = {
    ("057e", "0337"): "gamecube_adapter",   # Nintendo's GameCube adapter for Wii U / Switch
    ("0079", "1843"): "gamecube",           # Mayflash GameCube adapter, PC mode
    ("0079", "1844"): "gamecube",
}
NAME_RULES = [  # checked in order, lower-case substring -> type
    ("gamecube", "gamecube"),
    ("xbox", "xbox"), ("xinput", "xbox"), ("x-box", "xbox"),
    ("dualsense", "playstation"), ("dualshock", "playstation"), ("playstation", "playstation"),
    ("ps5", "playstation"), ("ps4", "playstation"), ("ps3", "playstation"),
    ("pro controller", "nintendo"), ("joy-con", "nintendo"), ("switch", "nintendo"), ("8bitdo", "nintendo"),
]


def parse_browser_id(raw: str) -> dict:
    """Pull name, vendor and product out of a browser's controller id.
    Chrome:          'Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)'
    Safari, Firefox: '45e-b13-Xbox Wireless Controller'"""
    vendor = product = ""
    m = re.search(r"Vendor:\s*([0-9a-fA-F]+)\s*Product:\s*([0-9a-fA-F]+)", raw)
    if m:
        vendor, product = m.group(1), m.group(2)
        name = re.sub(r"\s*\(.*\)\s*$", "", raw).strip()
    else:
        m = re.match(r"^([0-9a-fA-F]{1,4})-([0-9a-fA-F]{1,4})-(.+)$", raw)
        if m:
            vendor, product, name = m.group(1), m.group(2), m.group(3).strip()
        else:
            name = raw.strip()
    return {"name": name or "Controller", "vendor": vendor.lower().zfill(4) if vendor else "",
            "product": product.lower().zfill(4) if product else ""}


def classify(name: str, vendor: str = "", product: str = "") -> str:
    if (vendor, product) in PRODUCT_TYPES:
        return PRODUCT_TYPES[(vendor, product)]
    low = name.lower()
    if "gamecube" in low:
        return "gamecube"
    if vendor in VENDOR_TYPES:
        return VENDOR_TYPES[vendor]
    for needle, kind in NAME_RULES:
        if needle in low:
            return kind
    return "generic"


def device_key(d: dict) -> str:
    """Stable identity for remembering a controller's type and player slot."""
    return f"{d.get('vendor') or '?'}:{d.get('product') or '?'}:{d['name']}"


def _finish(devices: list, source: str) -> list:
    """Add type, identity and Dolphin's numbering (identical names get /0, /1, ...)."""
    seen = {}
    for d in devices:
        d["source"] = source
        d["detected_type"] = classify(d["name"], d["vendor"], d["product"])
        d["key"] = device_key(d)
        d["dolphin_index"] = seen.get(d["name"], 0)
        seen[d["name"]] = d["dolphin_index"] + 1
    return devices


def from_browser(ids: list) -> list:
    return _finish([parse_browser_id(i) for i in ids or [] if i], "browser")


def from_sdl():
    """Controllers SDL can see, or None when pysdl2 isn't installed."""
    try:
        import warnings
        warnings.filterwarnings("ignore", message="Using SDL2 binaries from pysdl2-dll")
        import sdl2
    except Exception:
        return None
    try:
        sdl2.SDL_SetHint(b"SDL_JOYSTICK_ALLOW_BACKGROUND_EVENTS", b"1")
        if sdl2.SDL_Init(sdl2.SDL_INIT_JOYSTICK | sdl2.SDL_INIT_GAMECONTROLLER) != 0:
            return None
        out = []
        for i in range(sdl2.SDL_NumJoysticks()):
            if sdl2.SDL_IsGameController(i):
                raw = sdl2.SDL_GameControllerNameForIndex(i)
            else:
                raw = sdl2.SDL_JoystickNameForIndex(i)
            name = raw.decode("utf-8", "replace") if raw else "Controller"
            out.append({"name": name,
                        "vendor": f"{sdl2.SDL_JoystickGetDeviceVendor(i):04x}",
                        "product": f"{sdl2.SDL_JoystickGetDeviceProduct(i):04x}"})
        return _finish(out, "sdl")
    except Exception:
        return None
    finally:
        try:
            sdl2.SDL_QuitSubSystem(sdl2.SDL_INIT_JOYSTICK | sdl2.SDL_INIT_GAMECONTROLLER)
        except Exception:
            pass


def detect(browser_ids: list = None) -> list:
    """SDL first; the page's list when SDL isn't available."""
    sdl = from_sdl()
    return sdl if sdl is not None else from_browser(browser_ids)


def assign_players(devices: list, settings: dict) -> list:
    """Players 1-4. Player 1 always has the keyboard; gamepads fill players in
    the order you set on the Controls page, then in the order they were found.
    Each entry: {"player", "keyboard", "device" (or None), "type"}."""
    order = settings.get("player_order", [])
    overrides = settings.get("device_types", {})
    rank = {k: i for i, k in enumerate(order)}
    pads = sorted(devices, key=lambda d: (rank.get(d["key"], len(order)), devices.index(d)))
    players = []
    for n in range(4):
        dev = pads[n] if n < len(pads) else None
        if dev is None and n > 0:
            break
        kind = overrides.get(dev["key"], dev["detected_type"]) if dev else None
        players.append({"player": n + 1, "keyboard": n == 0, "device": dev, "type": kind})
    return players
