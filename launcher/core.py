"""Everything RetroShelf does, in one place. app.py shows it in a window,
dev_server.py serves it to a browser; both use this same Api through web.py.

It works like Plex:
  account service  one computer (the library laptop) runs hub.py. Everyone
                   signs in there with one account, and can create one.
  game servers     anyone can host a server on their own computer. It belongs
                   to their account, and they share it with other people's
                   usernames. Those people accept the invite in their app.
  this computer    signs in to one account at a time, shows the libraries that
                   account can use, downloads games and plays them here. It can
                   also host a server, and let your phone control it (remote).
"""
import hashlib
import json
import os
import secrets
import socket
import threading
import time
from pathlib import Path

import bundle
import client
import controls
import devices
import emulators
import library_scan
import logs
import store
import tools
from downloader import Downloader
from library import LocalLibrary
from library_scan import public
from server import Announcer, GameServer, my_addresses
from sessions import Sessions

log = logs.get("core")

HERE = Path(__file__).parent
# Everything RetroShelf saves (settings, accounts, sign-ins, logs) goes in DATA.
# It's the launcher folder unless RETROSHELF_DATA says otherwise (for Docker later).
DATA = logs.DATA
CONFIG_FILE = DATA / "config.json"
CONTROLS_FILE = DATA / "controls.json"
HUB_DATA = DATA / "hub-data"
DEVICE_CHECKIN_SECONDS = 60
DEMO_LIBRARY = HERE.parent / "library" / "roms"
LIST_REFRESH_SECONDS = 10
GAMES_REFRESH_SECONDS = 60

REQUEST = threading.local()          # set by web.py for the request being handled


def _device_name():
    name = socket.gethostname().split(".")[0].replace("-", " ").strip()
    return name or "This computer"


DEFAULTS = {
    "device_name": None,
    "port": 4000,
    "hub_here": False,                # this computer runs the account service
    "hub_address": "",                # otherwise, where it is
    "account": None,                  # {"user": {"id", "username"}, "token"} signed in on this computer
    "known_users": [],                # usernames offered on the sign-in page
    "hosting": None,                  # {"server_id", "secret", "folder", "name", "owner"} when this computer hosts
    "current_server": None,           # the library shown on this computer
    "remote_enabled": True,           # other computers signed in to the same account, on the same network, may control this one
    "device_id": None,
    "install_folder": "~/RetroShelf/Games",
    "emulators": {"dolphin": "", "retroarch": "", "retroarch_cores": "", "mesen": ""},
    "sensor_bar": "Above TV",
    "hardware_tier": "Balanced",
    "per_game": {},
    "auto_install_tools": True,
    "extra_hosts": [],                # more names browsers may use for this computer (web.host_allowed)
    "last_libraries": None,           # the account's libraries as last seen, for when accounts can't be reached
}


def load_config() -> dict:
    cfg = store.load(CONFIG_FILE, {})
    if not isinstance(cfg, dict):
        cfg = {}
    old_host = (cfg.get("host") or {}).get("folder") if cfg.get("role") == "host" else None
    for old in ("server_url", "romm_user", "romm_password", "role", "host", "member", "console_account", "_setup_seen"):
        cfg.pop(old, None)
    for k, v in DEFAULTS.items():
        cfg.setdefault(k, json.loads(json.dumps(v)))
    cfg["device_name"] = cfg["device_name"] or _device_name()
    # A copy downloaded from another computer's page knows where the accounts are (bundle.py)
    if not cfg["hub_here"] and not cfg["hub_address"]:
        seed = store.load(HERE / bundle.SETUP_FILE, {})
        if isinstance(seed, dict) and seed.get("hub_address"):
            cfg["hub_address"] = seed["hub_address"]
    cfg["device_id"] = cfg["device_id"] or "d" + secrets.token_hex(6)
    # remember a folder this computer shared before, to offer it when hosting
    if old_host and not cfg.get("hosting"):
        cfg["suggested_folder"] = old_host
    elif not cfg.get("suggested_folder") and DEMO_LIBRARY.is_dir():
        cfg["suggested_folder"] = str(DEMO_LIBRARY)
    return cfg


def clean_game(g):
    """A game as another computer described it, checked before anything uses its
    names. The file name becomes a path on this computer, so it must be a plain
    game file name, in a console folder RetroShelf knows. None if it isn't."""
    try:
        gid, folder, name = int(g["id"]), str(g["folder"]), str(g["file"])
        size = float(g.get("sizeGB") or 0)
    except (KeyError, TypeError, ValueError):
        return None
    if (folder not in library_scan.FOLDER_TO_UI or not name or name.startswith(".")
            or any(c in name for c in '/\\:\0') or Path(name).suffix.lower() not in library_scan.GAME_EXTS):
        return None
    cover, note = g.get("coverUrl"), g.get("gamepadNote")
    return {"id": gid, "title": str(g.get("title") or name)[:200], "console": library_scan.FOLDER_TO_UI[folder],
            "folder": folder, "file": name, "sizeGB": max(size, 0.0), "players": None,
            "controller": str(g.get("controller") or "")[:80],
            "coverUrl": cover if isinstance(cover, str) and cover.startswith("https://art.gametdb.com/") else None,
            "gamepadNote": str(note)[:300] if note else None}


class Api(tools.ToolsApi):
    def __init__(self, hub_here=False):
        self.cfg = load_config()
        if hub_here:
            self.cfg["hub_here"] = True
        self._cfg_lock = threading.Lock()
        self.local = LocalLibrary(Path(self.cfg["install_folder"]))
        self.downloads = Downloader()
        DATA.mkdir(parents=True, exist_ok=True)
        self.sessions = Sessions(DATA / "sessions.json")
        self.browser_tokens = {}                  # session -> account token, for browsers on other devices (kept in memory only)
        self._callers = {}                        # token hash -> (user, checked at), for computers controlling this one
        self.hub_service = None
        self.hub = None
        self.game_server = None
        self._list, self._list_at = None, 0.0
        self._games = {}                          # server id -> (games, fetched at)
        self._fetching = set()                    # server ids whose game list is being fetched right now
        self._fetch_guard = threading.Lock()
        self._tickets = {}                        # (sign-in token, server id) -> ticket for that game server
        self._browse_lists = {}                   # token hash -> (account service's list for it, fetched at)
        self.running = None
        self.on_network_change = None
        self.announcer = Announcer(self._announce)
        self._start()
        self.save_config()
        threading.Thread(target=self._checkin_loop, daemon=True).start()

    # ================================================================ setup
    def save_config(self):
        with self._cfg_lock:
            store.save(CONFIG_FILE, self.cfg)

    def _start(self):
        """Connect to the account service and start hosting, from the saved settings."""
        if self.game_server:
            self.game_server.stop()
            self.game_server = None
        if self.cfg["hub_here"]:
            if not self.hub_service:
                from hub import Hub
                self.hub_service = Hub(HUB_DATA)
                log.info("Running the account service on this computer")
            self.hub = client.LocalHub(self.hub_service, lambda: (my_addresses(self.cfg["port"]) or [f"127.0.0.1:{self.cfg['port']}"])[0])
        elif self.cfg["hub_address"]:
            self.hub = client.HubClient(self.cfg["hub_address"])
        else:
            self.hub = None
        h = self.cfg.get("hosting")
        if self.hub and h:
            self.game_server = GameServer(h["server_id"], h["secret"], h["folder"], h["name"], self.cfg["port"], self.hub)
            log.info("Hosting %s from %s", h["name"], h["folder"])
        if self.cfg["hub_here"] or self.game_server:
            self.announcer.start()
        else:
            self.announcer.stop()

    def _announce(self):
        return {"name": self.cfg["device_name"], "port": self.cfg["port"], "hub_here": self.cfg["hub_here"],
                "hub_id": self.hub_service.d["hub_id"] if self.hub_service else None,
                "hub": None if self.cfg["hub_here"] else self.cfg["hub_address"]}

    def wants_network(self) -> bool:
        return bool(self.cfg["hub_here"] or self.game_server or self.cfg["remote_enabled"])

    def _network_changed(self):
        if self.on_network_change:
            self.on_network_change()

    @property
    def me(self):
        """The account signed in on this computer: {"id", "username"} or None."""
        a = self.cfg.get("account")
        return a and a["user"]

    @property
    def token(self):
        a = self.cfg.get("account")
        return a and a["token"]

    # ================================================================ signing in
    # Called by web.py with who is asking. A sign-in returns {"ok": True, "_session": {...}};
    # web.py turns that into a cookie.

    def auth_state(self, remote: bool, session: dict = None):
        return {
            "remote": remote,
            "signedIn": bool(session),
            "username": session and session["username"],
            "consoleName": self.cfg["device_name"],
            "hubReady": bool(self.hub),
            "hubHere": self.cfg["hub_here"],
            "hubAddress": None if self.cfg["hub_here"] else self.cfg["hub_address"],
            "remoteEnabled": self.cfg["remote_enabled"],
            "knownUsers": [] if remote else self.cfg["known_users"],
        }

    def _session(self, user, remote, ip, device):
        return {"_session": {"account": user["id"], "username": user["username"], "remote": remote,
                             "ip": ip, "device": (device or "")[:40]}}

    def _use_hub(self, hub_address):
        if self.hub:
            return None
        addr = client.normalize_address(hub_address)
        if not addr:
            return "Pick where accounts live first."
        try:
            client.HubClient(addr).info()
        except client.LibraryError:
            return f"Couldn't reach accounts at {addr}."
        self.cfg["hub_address"] = addr
        self._start()
        return None

    def _signed_in_here(self, res):
        old = self.me
        self.cfg["account"] = {"user": res["user"], "token": res["token"]}
        if res["user"]["username"] not in self.cfg["known_users"]:
            self.cfg["known_users"].append(res["user"]["username"])
        if old and old["id"] != res["user"]["id"]:
            self.cfg["current_server"] = None
            self.cfg["last_libraries"] = None
            self._end_browser_sessions(old["id"])
        self._list = None
        self.save_config()

    def signup(self, username, password, hub_address=None, *, ip, remote, device=""):
        if not remote:
            err = self._use_hub(hub_address)
            if err:
                return {"ok": False, "error": err}
        if not self.hub:
            return {"ok": False, "error": "This computer isn't set up yet."}
        try:
            res = self.hub.signup(username, password, self._label(remote, device), ip=ip)
        except client.LibraryError as e:
            return {"ok": False, "error": str(e)}
        return self._finish_sign_in(res, remote, ip, device, "Created account")

    def login(self, username, password, hub_address=None, *, ip, remote, device=""):
        if not remote:
            err = self._use_hub(hub_address)
            if err:
                return {"ok": False, "error": err}
        if not self.hub:
            return {"ok": False, "error": "This computer isn't set up yet."}
        try:
            res = self.hub.login(username, password, self._label(remote, device), ip=ip)
        except client.LibraryError as e:
            return {"ok": False, "error": str(e)}
        return self._finish_sign_in(res, remote, ip, device, "Signed in")

    def _label(self, remote, device):
        return f"Browser ({device[:30]}) through {self.cfg['device_name']}" if remote else self.cfg["device_name"]

    def _finish_sign_in(self, res, remote, ip, device, what):
        """This computer itself takes on the account; a browser on another device keeps its own."""
        if remote:
            log.info("%s: %s in a browser from %s", what, res["user"]["username"], ip)
            sess = self._session(res["user"], True, ip, device)
            sess["_session"]["token"] = res["token"]        # web.py keeps this in memory, never on disk
            return {"ok": True, "username": res["user"]["username"], **sess}
        if self.token and self.me and self.me["id"] != res["user"]["id"]:
            self.hub.logout(self.token)
        self._signed_in_here(res)
        self._checkin_now()
        log.info("%s: %s on this computer", what, res["user"]["username"])
        return {"ok": True, "username": res["user"]["username"], **self._session(res["user"], False, ip, device)}

    def start_accounts_here(self, *, ip, remote, device=""):
        """Make this computer the account service (do this on the computer that stays on)."""
        if remote or self.hub:
            return {"ok": False, "error": "Accounts are already set up for this computer."}
        self.cfg["hub_here"] = True
        self._start()
        self.save_config()
        self._network_changed()
        return {"ok": True}

    def find_accounts(self):
        return client.discover()

    def logout(self, *, session, remote, ip, token=None):
        if remote and token and self.hub:
            self.hub.logout(token)
        if session and not remote and self.me and session["account"] == self.me["id"]:
            if self.hub and self.token:
                self.hub.device_checkout(self.token, self.cfg["device_id"])
                self.hub.logout(self.token)
            self.cfg["account"] = None
            self.cfg["last_libraries"] = None
            self.save_config()
            self._end_browser_sessions(session["account"])
        log.info("%s signed out%s", session and session["username"], " (remote)" if remote else "")
        return {"ok": True}

    def _end_browser_sessions(self, account_id):
        """Sign out browsers on other devices that signed in to account_id through this computer."""
        for key in self.sessions.end_account(account_id, remote_only=True):
            token = self.browser_tokens.pop(key, None)
            if token and self.hub:
                threading.Thread(target=self.hub.logout, args=(token,), daemon=True).start()

    def change_password(self, old, new, ip=""):
        try:
            self.hub.change_password(self.token, old, new, ip=ip or "127.0.0.1")
        except client.LibraryError as e:
            return {"ok": False, "error": str(e)}
        return {"ok": True}

    # ================================================================ your computers (remote)
    def _checkin_now(self):
        if not (self.hub and self.token):
            return
        from server import lan_addresses
        try:
            self.hub.device_checkin(self.token, self.cfg["device_id"], self.cfg["device_name"],
                                    lan_addresses() or ["127.0.0.1"], self.cfg["port"])
        except client.LibraryError as e:
            if e.status == 401:
                log.warning("The account service signed this computer out")
                self.cfg["account"] = None
                self.save_config()
            else:
                log.info("Couldn't check in with the account service: %s", e)

    def _checkin_loop(self):
        while True:
            self._checkin_now()
            time.sleep(DEVICE_CHECKIN_SECONDS)

    def list_devices(self, token):
        """Computers signed in to this account and on right now (for the remote picker)."""
        if not (self.hub and token):
            return []
        try:
            found = self.hub.devices(token)
        except client.LibraryError:
            return []
        for d in found:
            d["here"] = d["id"] == self.cfg["device_id"]
        return found

    def account_overview(self, token):
        """For a browser on another device: this account's invites and libraries, straight from the account service."""
        if not (self.hub and token):
            return {"servers": [], "invites": []}
        try:
            r = self.hub.me(token)
        except client.LibraryError as e:
            return {"servers": [], "invites": [], "error": str(e)}
        return {"servers": r.get("servers", []), "invites": r.get("invites", [])}

    def answer_invite_for(self, token, server_id, accept):
        try:
            self.hub.respond(token, server_id, bool(accept))
        except client.LibraryError as e:
            return {"ok": False, "error": str(e)}
        self._list = None
        return {"ok": True, **self.account_overview(token)}

    def change_password_for(self, token, old, new, ip=""):
        try:
            self.hub.change_password(token, old, new, ip=ip or "127.0.0.1")
        except client.LibraryError as e:
            return {"ok": False, "error": str(e)}
        return {"ok": True}

    def _account_of(self, token):
        """(user or None, signed out?) for a sign-in token, asking the account service at most once a minute.
        signed out is True only when the account service says so, not when it can't be reached."""
        key = hashlib.sha256(token.encode()).hexdigest()
        hit = self._callers.get(key)
        if not hit or time.time() - hit[2] > 60:
            try:
                user, gone = self.hub.whoami(token)["user"], False
            except client.LibraryError as e:
                user, gone = None, e.status == 401
            hit = (user, gone, time.time())
            self._callers[key] = hit
        return hit[0], hit[1]

    def caller_is_me(self, token) -> bool:
        """A computer asking to control this one: is it signed in to this computer's account?"""
        if not (self.cfg["remote_enabled"] and self.me and token and self.hub):
            return False
        user, _ = self._account_of(token)
        return bool(user and user["id"] == self.me["id"])

    def token_signed_out(self, token) -> bool:
        """A browser's sign-in that the account service has ended (password changed, signed out elsewhere)."""
        return bool(self.hub and token and self._account_of(token)[1])

    def remote_may_use(self, session) -> bool:
        return bool(self.cfg["remote_enabled"] and session and self.me and session["account"] == self.me["id"])

    def session_still_valid(self) -> bool:
        """False once the account service has forgotten this computer's sign-in."""
        return bool(self.me)

    # ================================================================ libraries
    def list_libraries(self, force=False):
        """Libraries this account can use, plus invites waiting for an answer."""
        if not self.hub or not self.token:
            return {"servers": [], "invites": [], "current": None}
        if force or self._list is None or time.time() - self._list_at > LIST_REFRESH_SECONDS:
            try:
                self._list = self.hub.me(self.token)
                self._remember_libraries(self._list)
            except client.LibraryError as e:
                if e.status == 401:
                    log.warning("The account service signed this computer out")
                    self.cfg["account"] = None
                    self.save_config()
                elif self._list is None:
                    self._list = self._last_libraries()
                self._list = self._list or {"servers": [], "invites": []}
            self._list_at = time.time()
        servers = self._list.get("servers", [])
        mine = (self.cfg.get("hosting") or {}).get("server_id")
        for s in servers:
            s["here"] = s["id"] == mine
        cur = self.cfg.get("current_server")
        if cur not in [s["id"] for s in servers]:
            cur = (next((s for s in servers if s["online"]), None) or (servers[0] if servers else {})).get("id")
            self.cfg["current_server"] = cur
        return {"servers": servers, "invites": self._list.get("invites", []), "current": cur}

    def _remember_libraries(self, lst):
        """Keep the account's libraries, so installed games still show when accounts can't be reached."""
        keep = {"user": (self.me or {}).get("id"),
                "servers": [{k: s.get(k) for k in ("id", "name", "owner", "addresses", "role")} for s in lst.get("servers", [])]}
        if keep != self.cfg.get("last_libraries"):
            self.cfg["last_libraries"] = keep
            self.save_config()

    def _last_libraries(self):
        last = self.cfg.get("last_libraries") or {}
        if not self.me or last.get("user") != self.me["id"]:
            return None
        log.info("Accounts can't be reached; showing this computer's libraries as last seen")
        return {"servers": [dict(s, online=False) for s in last.get("servers", [])], "invites": []}

    def choose_library(self, server_id):
        self.cfg["current_server"] = server_id
        self.save_config()
        return self.list_libraries()

    def answer_invite(self, server_id, accept):
        try:
            self.hub.respond(self.token, server_id, bool(accept))
        except client.LibraryError as e:
            return {"ok": False, "error": str(e)}
        if accept:
            self.cfg["current_server"] = server_id
        return {"ok": True, **self.list_libraries(force=True)}

    def _current(self):
        lst = self.list_libraries()
        return next((s for s in lst["servers"] if s["id"] == lst["current"]), None)

    def get_library(self, force=False):
        srv = self._current()
        if not srv:
            return []
        if srv["here"] and self.game_server:
            games = [dict(public(g), installed=True) for g in self.game_server.games(refresh=force)]
        else:
            games = [dict(g, installed=self.local.is_installed(g["id"])) for g in self._cached_games(srv, force)]
        needs = {}
        for g in games:
            g["needs"] = needs.setdefault(g["folder"], emulators.missing_for(g["folder"], self._emulator_paths()))
        return games

    def _cached_games(self, srv, force=False, token=None):
        """Another computer's game list: kept GAMES_REFRESH_SECONDS, one fetch per library at a time.
        token: whose sign-in to fetch it with (this computer's account unless a browser is browsing)."""
        cached = self._games.get(srv["id"])
        if force or not cached or time.time() - cached[1] > GAMES_REFRESH_SECONDS:
            with self._fetch_guard:
                mine = srv["id"] not in self._fetching
                self._fetching.add(srv["id"])
            if mine:
                try:
                    cached = self._fetch_games(srv, cached, token)
                finally:
                    with self._fetch_guard:
                        self._fetching.discard(srv["id"])
        if not cached:                                # still being fetched: show what's installed meanwhile
            return self.local.games_for(srv["id"])
        return cached[0]

    def _fetch_games(self, srv, cached, token=None):
        try:
            raw = self._server_client(srv, token).library()
            fetched = [c for c in (clean_game(g) for g in (raw if isinstance(raw, list) else [])) if c]
            if isinstance(raw, list) and len(fetched) < len(raw):
                log.warning("%s listed %d games with names RetroShelf won't use; skipped them",
                            srv["name"], len(raw) - len(fetched))
            self.local.remember(srv["id"], fetched)
        except client.LibraryError as e:
            log.warning("%s unavailable: %s", srv["name"], e)
            fetched = cached[0] if cached else self.local.games_for(srv["id"])   # offline: the installed ones
        cached = (fetched, time.time())
        self._games[srv["id"]] = cached
        return cached

    def _ticket(self, server_id, refresh=False, token=None):
        """A ticket for one game server (the server never sees the sign-in token)."""
        token = token or self.token
        if not (self.hub and token):
            raise client.LibraryError("Sign in first.", 401)
        key = (token, server_id)
        if refresh or key not in self._tickets:
            self._tickets[key] = self.hub.ticket(token, server_id)["ticket"]
        return self._tickets[key]

    def _server_client(self, srv, token=None):
        return client.ServerClient(srv["addresses"], lambda refresh=False: self._ticket(srv["id"], refresh, token))

    # ================================================================ browsing (a browser, no computer picked)
    # Like the Plex website: a browser on any device sees its account's libraries and
    # their games right away. Games play on a computer running RetroShelf, picked from
    # the Playing on menu; until then nothing is downloaded or started.

    def _account_list(self, token, force=False):
        """The account service's list for any sign-in, kept LIST_REFRESH_SECONDS (pages poll every second)."""
        key = hashlib.sha256(token.encode()).hexdigest()
        hit = self._browse_lists.get(key)
        if force or not hit or time.time() - hit[1] > LIST_REFRESH_SECONDS:
            hit = (self.hub.me(token), time.time())
            self._browse_lists[key] = hit
        return hit[0]

    def browse_libraries(self, token, chosen=None, force=False):
        if not (self.hub and token):
            return {"servers": [], "invites": [], "current": None}
        try:
            r = self._account_list(token, force)
        except client.LibraryError as e:
            return {"servers": [], "invites": [], "current": None, "error": str(e)}
        servers = [dict(s, here=False) for s in r.get("servers", [])]
        cur = chosen if chosen in [s["id"] for s in servers] else \
            (next((s for s in servers if s["online"]), None) or (servers[0] if servers else {})).get("id")
        return {"servers": servers, "invites": r.get("invites", []), "current": cur}

    def browse_games(self, token, chosen=None, force=False):
        lst = self.browse_libraries(token, chosen)
        srv = next((s for s in lst["servers"] if s["id"] == lst["current"]), None)
        if not srv:
            return []
        if self.game_server and self.game_server.server_id == srv["id"]:   # it's hosted right here
            games = [public(g) for g in self.game_server.games(refresh=force)]
        else:
            games = self._cached_games(srv, force, token)
        return [dict(g, installed=False, needs=[]) for g in games]

    def browse_settings(self, token, username, chosen=None):
        """What the page needs from Settings while browsing (the real ones live on each computer)."""
        lst = self.browse_libraries(token, chosen)
        cur = next((s for s in lst["servers"] if s["id"] == lst["current"]), None)
        return {"browsing": True, "username": username, "deviceName": None, "hubHere": False, "hubAddress": None,
                "hosting": None, "libraryName": cur and cur["name"], "serverOnline": bool(cur and cur["online"]),
                "remoteEnabled": False, "consoleAddresses": [], "hardwareTier": "Balanced", "sensorBar": "Above TV",
                "perGame": {}, "autoInstallTools": True,
                "controllers": {"dolphinbar": 0, "bluetoothWiimotes": 0, "gamepads": 0, "dolphinbarWrongMode": False}}

    def _game(self, game_id):
        game_id = int(game_id)
        srv = self._current()
        if srv and srv["here"] and self.game_server:
            g = self.game_server.game(game_id)
            if g:
                return {**public(g), "path": g["path"]}
        for games, _ in self._games.values():
            for g in games:
                if g["id"] == game_id:
                    p = self.local.path_for(game_id)
                    return {**g, "path": p if p and p.exists() else None}
        return None

    # ================================================================ hosting
    def start_hosting(self, folder, name=None):
        if not self.me:
            return {"ok": False, "error": "Sign in first."}
        folder = str(Path(folder or "").expanduser())
        if not folder or not Path(folder).is_dir():
            return {"ok": False, "error": "That folder doesn't exist on this computer."}
        name = (name or f"{self.me['username']}'s library").strip()
        try:
            claim = self.hub.claim(self.token, name, my_addresses(self.cfg["port"]))
        except client.LibraryError as e:
            return {"ok": False, "error": str(e)}
        self.cfg["hosting"] = {"server_id": claim["server_id"], "secret": claim["secret"], "folder": folder,
                               "name": name, "owner": self.me["id"]}
        self.cfg["current_server"] = claim["server_id"]
        self._move_old_game_settings(folder, claim["server_id"])
        self._start()
        self._list = None
        self.save_config()
        self._network_changed()
        return {"ok": True}

    def stop_hosting(self):
        h = self.cfg.get("hosting")
        if not h:
            return {"ok": True}
        try:
            self.hub.remove_server(self.token, h["server_id"])
        except client.LibraryError as e:
            if e.status != 403:
                return {"ok": False, "error": str(e)}
        self.cfg["hosting"] = None
        self._start()
        self._list = None
        self.save_config()
        self._network_changed()
        return {"ok": True}

    def _hosting_owned(self):
        h = self.cfg.get("hosting")
        if not h or not self.me or h["owner"] != self.me["id"]:
            raise client.LibraryError("Only the account that started this server can manage it.", 403)
        return h

    def share_library(self, username):
        try:
            h = self._hosting_owned()
            r = self.hub.share(self.token, h["server_id"], username)
        except client.LibraryError as e:
            return {"ok": False, "error": str(e)}
        return {"ok": True, **r}

    def unshare_library(self, user_id):
        try:
            h = self._hosting_owned()
            self.hub.unshare(self.token, h["server_id"], user_id)
            self.game_server and self.game_server.forget_checks()
        except client.LibraryError as e:
            return {"ok": False, "error": str(e)}
        return {"ok": True}

    def get_members(self):
        try:
            h = self._hosting_owned()
            return {"ok": True, "members": self.hub.members(self.token, h["server_id"])}
        except client.LibraryError as e:
            return {"ok": False, "members": [], "error": str(e)}

    def rename_library(self, name):
        try:
            h = self._hosting_owned()
        except client.LibraryError as e:
            return {"ok": False, "error": str(e)}
        h["name"] = name.strip() or h["name"]
        if self.game_server:
            self.game_server.name = h["name"]
        self.save_config()
        return {"ok": True}

    def _move_old_game_settings(self, folder, server_id):
        """Per-game choices saved before used different game numbers."""
        import zlib
        import library_scan
        per, moved = self.cfg.get("per_game", {}), 0
        for g in library_scan.scan(Path(folder), server_id):
            for old in (str(zlib.crc32(g["file"].encode()) % 1_000_000),):
                if old in per and str(g["id"]) not in per:
                    per[str(g["id"])] = per.pop(old)
                    moved += 1
        if moved:
            log.info("Kept per-game settings for %d games", moved)

    # ================================================================ remotes
    def set_remote(self, enabled):
        self.cfg["remote_enabled"] = bool(enabled)
        self.save_config()
        self._network_changed()
        log.info("Remote control %s", "on" if enabled else "off")
        return {"ok": True}

    def console_addresses(self):
        from server import lan_addresses
        return [f"http://{a}:{self.cfg['port']}" for a in lan_addresses()]

    # ================================================================ downloads
    def start_download(self, game_id):
        game_id = int(game_id)
        srv = self._current()
        if not srv or srv["here"]:
            return False
        if self.downloads.running(game_id):
            return True                      # already downloading (another device pressed Download too)
        g = next((x for x in self._games.get(srv["id"], ([], 0))[0] if x["id"] == game_id), None)
        if not g:
            return False
        dest = Path(self.cfg["install_folder"]).expanduser() / g["folder"] / g["file"]
        if not self.local.inside(dest):      # clean_game already checked; never write outside the games folder
            log.warning("Refused to save %r outside the games folder", g["file"])
            return False
        try:
            response = self._server_client(srv).download_stream(game_id)
        except client.LibraryError as e:
            log.warning("Download of %s didn't start: %s", g["title"], e)
            self.downloads.fail(game_id, f"{e} Select Try again.")
            return False
        total = int(response.headers.get("content-length", 0)) or int(g["sizeGB"] * 1e9)
        log.info("Downloading %s (%.1f GB) from %s to %s", g["title"], total / 1e9, srv["name"], dest)
        server_id = srv["id"]

        def done(gid, path):
            self.local.add(gid, g["console"], path, server_id, g)
            log.info("Downloaded %s", g["title"])
        self.downloads.start(game_id, response, dest, total, on_done=done)
        self._queue_tools_for(game_id)
        return True

    def cancel_download(self, game_id):
        self.downloads.cancel(int(game_id))
        return True

    def get_downloads(self):
        return self.downloads.snapshot()

    def remove_game(self, game_id):
        srv = self._current()
        if srv and srv["here"]:
            return False                     # never delete the files this computer shares
        self.local.remove(int(game_id))
        log.info("Removed game %s from this computer", game_id)
        return True

    # ================================================================ playing
    def _folder_for(self, game_id):
        g = self._game(game_id)
        return g and g["folder"]

    def _console_of(self, game_id):
        return self._folder_for(game_id)

    def now_playing(self):
        r = self.running
        if not r:
            return None
        code = r["proc"].poll()
        if code is not None:
            log.info("%s closed (exit code %s) after %d min", r["title"], code, (time.time() - r["started"]) // 60)
            if code not in (0, None) and time.time() - r["started"] < 10:
                log.warning("%s quit right away. See logs/emulators/%s.log", r["emulator"], r["emulator"].lower())
            self.running = None
            return None
        return {"title": r["title"], "emulator": r["emulator"], "gameId": r["game_id"],
                "minutes": int((time.time() - r["started"]) // 60)}

    def launch_game(self, game_id, opts):
        if self.now_playing():
            return False
        g = self._game(game_id)
        if not g or not g.get("path"):
            return False
        with controls.editing(CONTROLS_FILE) as data:
            _, players = self._players(data, opts.get("gamepads"))
        started = emulators.launch(g["folder"], Path(g["path"]), opts, HERE / "emulator-data",
                                   self._emulator_paths(), controls_data=data, players=players)
        if not started:
            return False
        name, proc = started
        self.running = {"proc": proc, "title": g["title"], "emulator": name, "game_id": g["id"], "started": time.time()}
        return True

    def close_game(self, force=False):
        r = self.running
        if not r:
            return {"ok": True}
        log.info("Closing %s%s", r["title"], " (forced)" if force else "")
        closed = emulators.close(r["proc"], force=bool(force))
        self.now_playing()
        return {"ok": closed, "error": None if closed else
                f"{r['emulator']} didn't close. Close it on the console, or select Force close (progress since your last save is lost)."}

    def emulator_for(self, game_id):
        folder = self._folder_for(game_id)
        return folder and emulators.preferred_name(folder)

    def launch_problem(self, game_id):
        if self.running and self.now_playing():
            return f"{self.running['title']} is still playing. Close it first."
        folder = self._folder_for(game_id)
        return folder and emulators.launch_problem(folder, self._emulator_paths())

    # ================================================================ controls
    def _players(self, data, browser_ids=None):
        if getattr(REQUEST, "remote", False):
            browser_ids = None            # a remote's own gamepads aren't plugged into this console
        found = devices.detect(browser_ids)
        if found:   # remember controllers, so a missing one can be asked for next time
            controls.update(data, {"seen_devices": [{"key": d["key"], "name": d["name"],
                                                     "type": data["device_types"].get(d["key"], d["detected_type"])}
                                                    for d in found]})
        return found, devices.assign_players(found, data)

    def get_controls(self, browser_ids=None):
        with controls.editing(CONTROLS_FILE) as data:
            found, players = self._players(data, browser_ids)
        editable = ["xbox", "nintendo", "playstation", "gamecube", "generic"]
        return {
            "data": data,
            "actions": [{**a, "drives": controls.buttons_for_action(a["id"])} for a in controls.ACTIONS],
            "binds": data["actions"],
            "conflicts": controls.conflicts(data),
            "systemKeys": [{"label": l, "key": controls.key_label(k)} for l, k in controls.SYSTEM_KEYS],
            "consoles": {c: [{"button": b, "actionLabel": controls.ACTION_LABELS[r["action"]],
                              "direction": r["action"].split("_")[0] in ("move", "camera", "dpad"), **r}
                             for b, r in controls.resolved(data, c).items()] for c in controls.CONTROLLERS},
            "consoleNames": controls.CONSOLE_NAMES,
            "presetNames": controls.PRESET_NAMES,
            "labels": controls.POSITION_LABELS,
            "buttonPositions": controls.BUTTON_POSITIONS,
            "directionPositions": controls.DIRECTION_POSITIONS,
            "typeNames": devices.TYPE_NAMES,
            "layers": {t: controls.device_layer(data, t) for t in editable},
            "layerEdited": {t: t in data.get("device_layers", {}) for t in editable},
            "devices": [{**d, "type": data["device_types"].get(d["key"], d["detected_type"])} for d in found],
            "players": [{"player": p["player"], "keyboard": p["keyboard"], "type": p["type"],
                         "name": p["device"]["name"] if p["device"] else None,
                         "key": p["device"]["key"] if p["device"] else None} for p in players],
            "detection": "sdl" if found and found[0]["source"] == "sdl" else "page",
            "exceptionCount": sum(len(b) for b in data["overrides"].values()),
        }

    def save_controls(self, changes, browser_ids=None):
        with controls.editing(CONTROLS_FILE) as data:
            controls.update(data, changes)
        return self.get_controls(browser_ids)

    def control_legend(self, game_id, browser_ids=None):
        folder = self._folder_for(game_id)
        if folder not in controls.CONTROLLERS and folder != "wii":
            return []
        with controls.editing(CONTROLS_FILE) as data:
            _, players = self._players(data, browser_ids)
        return controls.legend(data, folder, players[0]["type"])

    def launch_check(self, game_id, browser_ids=None):
        """Before Play: is a controller you've used before missing right now?"""
        with controls.editing(CONTROLS_FILE) as data:
            found, _ = self._players(data, browser_ids)
        if found or not data["known_devices"]:
            return {"ask": False}
        return {"ask": True, "known": sorted({d["name"] for d in data["known_devices"].values()})}

    def open_emulator_settings(self, key, browser_ids=None):
        """Write the current controls, then open the emulator with no game to check them."""
        with controls.editing(CONTROLS_FILE) as data:
            _, players = self._players(data, browser_ids)
        if key == "dolphin":
            controls.write_dolphin(data, HERE / "emulator-data" / "dolphin", players)
        return emulators.open_settings(key, HERE / "emulator-data", self._emulator_paths())

    def _emulator_paths(self):
        return self.cfg.get("emulators", {})

    def _auto_tools(self):
        return self.cfg.get("auto_install_tools", True)

    # ================================================================ settings
    def get_settings(self):
        h = self.cfg.get("hosting")
        lst = self.list_libraries()
        cur = next((s for s in lst["servers"] if s["id"] == lst["current"]), None)
        return {
            "deviceName": self.cfg["device_name"],
            "username": (self.me or {}).get("username"),
            "hubHere": self.cfg["hub_here"],
            "hubAddress": self.cfg["hub_address"],
            "hosting": {"name": h["name"], "folder": h["folder"], "addresses": my_addresses(self.cfg["port"]),
                        "mine": bool(self.me and h["owner"] == self.me["id"])} if h else None,
            "suggestedFolder": self.cfg.get("suggested_folder", ""),
            "libraryName": cur and cur["name"],
            "serverOnline": bool(cur and cur["online"]),
            "remoteEnabled": self.cfg["remote_enabled"],
            "consoleAddresses": self.console_addresses() if self.cfg["remote_enabled"] else [],
            "hardwareTier": self.cfg["hardware_tier"],
            "installFolder": self.cfg["install_folder"],
            "sensorBar": self.cfg["sensor_bar"],
            "controllers": {"dolphinbar": 0, "bluetoothWiimotes": 0, "gamepads": 0, "dolphinbarWrongMode": False},
            "perGame": self.cfg.get("per_game", {}),
            "autoInstallTools": self._auto_tools(),
            "logFile": str(logs.LOG_FILE),
        }

    def save_settings(self, changes):
        keys = {"hardwareTier": "hardware_tier", "installFolder": "install_folder", "sensorBar": "sensor_bar",
                "perGame": "per_game", "autoInstallTools": "auto_install_tools", "deviceName": "device_name"}
        for k, v in changes.items():
            if k in keys:
                self.cfg[keys[k]] = v
        if "installFolder" in changes:
            self.local = LocalLibrary(Path(self.cfg["install_folder"]))
        self.save_config()
        return True

    def recent_log(self):
        return logs.recent()
