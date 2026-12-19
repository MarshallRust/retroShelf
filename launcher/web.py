"""RetroShelf's web server: the page, the page's API, and the library server.

  /                 the sign-in page, or RetroShelf once signed in
  /api/<method>     calls a method on core.Api (signed in, except PUBLIC)
  /download/...     RetroShelf itself, for another computer (bundle.py)
  /hub/...          the account service, for every RetroShelf (only where it runs)
  /rs/...           this computer's game server, for people it's shared with

Everything needs an account. Every browser, on this computer or another
device, gets the same sign-in page first. Signing in sets an HttpOnly cookie.
  this computer (127.0.0.1)   signs this computer in to the account
  another device's browser    signs that browser in to its own account; it then
                              picks one of that account's computers to control
  another of your computers   controls this one with its account token (same
                              account, same network, REMOTE_METHODS only)
  Tailscale (100.64.0.0/10)   /hub/* and /rs/* (for friends outside the house, later)
  anything else               refused

/api only answers RetroShelf's own pages: JSON requests, from the same address
the page was opened at (Origin), sent to a name for this computer (Host). That
stops other websites, and DNS rebinding, from using it through your browser.

Every request is logged with an id, who sent it, what they asked for, the
result, its size and how long it took. Polling requests the page makes every
second are only logged when they fail or with --debug.
"""
import ipaddress
import itertools
import json
import re
import threading
import time
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

import core
import logs
import sessions
from hub import HubError

log = logs.get("web")
HERE = Path(__file__).parent
UI_DIR = HERE / "ui"
TAILSCALE = ipaddress.ip_network("100.64.0.0/10")

PUBLIC = {"auth_state", "login", "logout", "signup", "find_accounts", "start_accounts_here"}
PUBLIC_LOCAL_ONLY = {"find_accounts", "start_accounts_here"}
CHOOSING = {"list_devices", "set_target", "account_overview", "answer_my_invite", "change_my_password"}
SIGN_IN_CALLS = {"login", "signup", "start_accounts_here"}
QUIET = {"list_libraries", "get_library", "get_downloads", "get_tool_jobs", "now_playing", "get_settings", "get_tools"}
REMOTE_METHODS = {
    "get_library", "get_settings", "get_downloads", "get_tool_jobs", "get_tools", "now_playing",
    "start_download", "cancel_download", "remove_game", "launch_game", "close_game", "launch_check",
    "emulator_for", "launch_problem", "control_legend", "tools_needed", "install_tools", "dismiss_tool",
    "save_settings", "list_libraries", "choose_library", "answer_invite",
}
# What a page signed in on this computer itself may call. Nothing else on core.Api
# is reachable, so adding a helper there never adds an endpoint by accident.
LOCAL_METHODS = REMOTE_METHODS | {
    "get_controls", "save_controls", "open_emulator_settings", "recent_log", "set_remote",
    "start_hosting", "stop_hosting", "share_library", "unshare_library", "get_members", "rename_library",
}
LOCAL_ONLY_SETTINGS = {"installFolder", "deviceName", "autoInstallTools"}
LOCAL_NAME_ENDINGS = (".local", ".lan", ".home", ".home.arpa", ".internal", ".localhost", ".ts.net")
_ids = itertools.count(1)
_repeats = {}                       # (ip, path, status) -> [first logged at, times since]
_repeats_lock = threading.Lock()
REPEAT_WINDOW = 60                  # seconds: the same refusal is logged once a minute, with a count


def _should_log_repeat(key):
    """True the first time a refusal is seen in a minute; returns how many were held back."""
    now = time.time()
    with _repeats_lock:
        first, held = _repeats.get(key, (0, 0))
        if now - first > REPEAT_WINDOW:
            _repeats[key] = (now, 0)
            return True, held
        _repeats[key] = (first, held + 1)
        return False, held


def where_from(ip: str) -> str:
    """'local', 'lan', 'tailscale' or 'internet'."""
    try:
        a = ipaddress.ip_address(ip)
    except ValueError:
        return "internet"
    if a.is_loopback:
        return "local"
    if a.version == 4 and a in TAILSCALE:
        return "tailscale"
    if a.is_private or a.is_link_local:
        return "lan"
    return "internet"


def host_allowed(host_header: str, extra=()) -> bool:
    """Names a browser may use for this computer: IP addresses, names without a dot
    (localhost, homelab), home-network names (.local, .lan, .home.arpa, .ts.net),
    and any in config "extra_hosts". A public name pointing at a home address is
    how DNS rebinding gets in, so those are refused."""
    h = (host_header or "").strip().lower()
    if h.startswith("["):                                  # [::1]:4000
        h = h[1:].split("]")[0]
    elif h.count(":") == 1:
        h = h.split(":")[0]
    h = h.rstrip(".")
    if not h:
        return False
    try:
        ipaddress.ip_address(h)
        return True
    except ValueError:
        pass
    return "." not in h or h.endswith(LOCAL_NAME_ENDINGS) or h in {x.lower() for x in extra}


def make_handler(api: "core.Api", debug: bool = False):
    class Handler(SimpleHTTPRequestHandler):
        server_version = "RetroShelf"
        protocol_version = "HTTP/1.1"

        def __init__(self, *a, **kw):
            super().__init__(*a, directory=str(UI_DIR), **kw)

        # ------------------------------------------------ logging middleware
        def _begin(self):
            self._rid = None
            self._set_cookie = None
            self.t0 = time.time()
            self.status = 0
            self.sent = 0
            self.who = where_from(self.client_address[0])
            self.label = None              # set once the request line is read
            self.quiet = False
            self.account = None

        @property
        def rid(self):
            """A number for this request, shared by its log lines and any error shown to the player."""
            if self._rid is None:
                self._rid = f"{next(_ids):05d}"
            return self._rid

        def parse_request(self):
            self.t0 = time.time()          # time the request itself, not the idle wait before it
            return super().parse_request()

        def send_response(self, code, message=None):
            self.status = code
            super().send_response(code, message)

        def _end(self, error=None):
            ms = (time.time() - self.t0) * 1000
            label = self.label or getattr(self, "path", "?").split("?")[0]
            line = (f"[{self.rid}] {self.client_address[0]} ({self.who}{', ' + self.account if self.account else ''}) "
                    f"{self.command} {label} -> {self.status} {self.sent}B {ms:.0f}ms")
            if error:
                log.error("%s: %s", line, error)
            elif self.status >= 500:
                log.error(line)
            elif label == "/favicon.ico":
                log.debug(line)
            elif self.status >= 400:
                show, held = _should_log_repeat((self.client_address[0], label, self.status))
                if show:
                    log.warning("%s%s", line, f" (plus {held} more like this in the last minute)" if held else "")
                else:
                    log.debug(line)
            elif ms > 3000 and not label.startswith("/rs/file"):
                log.warning("%s (slow)", line)
            elif self.quiet and not debug:
                log.debug(line)
            else:
                log.info(line)

        def log_message(self, fmt, *args):     # the standard per-request line is replaced by _end()
            pass

        def handle_one_request(self):
            self._begin()
            try:
                super().handle_one_request()
            finally:
                if getattr(self, "command", None) and self.status:
                    self._end()

        # ------------------------------------------------ helpers
        def _json(self, data, status=200):
            body = json.dumps(data).encode()
            self.send_response(status)
            self.send_header("content-type", "application/json")
            self.send_header("content-length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            self.sent += len(body)

        def _deny(self, status, message):
            self._json({"error": message, "requestId": self.rid}, status)

        def _body(self):
            length = int(self.headers.get("content-length", 0) or 0)
            if length > 1_000_000:
                raise ValueError("request too large")
            return json.loads(self.rfile.read(length) or b"{}")

        def _cookie(self):
            for part in self.headers.get("cookie", "").split(";"):
                k, _, v = part.strip().partition("=")
                if k == sessions.COOKIE:
                    return v
            return ""

        def _session(self):
            s = api.sessions.get(self._cookie())
            if s and s["remote"] != (self.who != "local"):     # a cookie only works where it was made
                return None
            if s and not s["remote"] and (not api.me or s["account"] != api.me["id"]):
                # signed out here since, or someone else signed in on this computer
                api.sessions.end(self._cookie())
                return None
            if s and s["remote"]:
                key = api.sessions.key(self._cookie())
                token = api.browser_tokens.get(key)
                # RetroShelf restarted (the token was only in memory), or the account service
                # ended this sign-in (password changed, signed out): the browser signs in again
                if not token or api.token_signed_out(token):
                    api.browser_tokens.pop(key, None)
                    api.sessions.end(self._cookie())
                    return None
            if s:
                self.account = s["username"]
            return s

        def _account_token(self, session):
            if not session:
                return None
            return api.browser_tokens.get(api.sessions.key(self._cookie())) if session["remote"] else api.token

        def _token(self):
            h = self.headers.get("authorization", "")
            return h[7:].strip() if h.lower().startswith("bearer ") else ""

        # ------------------------------------------------ GET
        def do_GET(self):
            try:
                return self._get()
            except Exception as e:
                self._failed(e)

        def _failed(self, e):
            """Anything unexpected: logged with this request's id, and a 500 if nothing was sent yet."""
            log.exception("[%s] %s %s failed", self.rid, self.command, self.label or self.path.split("?")[0])
            if not self.status:
                self._json({"error": f"{type(e).__name__}: {e}", "requestId": self.rid}, 500)
            else:
                self.close_connection = True

        def _get(self):
            path = self.path.split("?")[0]
            if path == "/api/ping":
                self.quiet = True
                return self._json({"ok": True})
            if path.startswith("/rs/"):
                return self._library_get(path)
            if path == "/hub/info":
                return self._hub_info()
            if path in ("/download/RetroShelf.zip", "/download/version"):
                return self._download(path)
            allowed = self.who != "internet"
            if path in ("/", "/index.html", "/login.html"):
                if not allowed:
                    return self._closed_page()
                self.path = "/index.html" if self._session() else "/login.html"
                self.quiet = True
                return super().do_GET()
            return self._deny(404 if allowed else 403, "Not found." if allowed else "Not available from here.")

        def _download(self, path):
            """RetroShelf for another computer, and its version for update.py. Program files
            only (bundle.py), so it's open to anyone who can reach this page, like the sign-in
            page; it says nothing the network discovery doesn't already."""
            if self.who == "internet":
                return self._deny(403, "Not available from the internet.")
            import bundle
            if path == "/download/version":
                self.quiet = True
                return self._json({"app": "retroshelf", "version": bundle.version()})
            os_name = (parse_qs(urlsplit(self.path).query).get("os") or ["windows"])[0]
            here = self._address_for_others()
            hub = here if api.cfg["hub_here"] else api.cfg["hub_address"]
            body = bundle.make_zip(os_name, {"hub_address": hub, "source": here})
            self.send_response(200)
            self.send_header("content-type", "application/zip")
            self.send_header("content-disposition", 'attachment; filename="RetroShelf.zip"')
            self.send_header("content-length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            self.sent += len(body)
            log.info("[%s] Sent RetroShelf for %s to %s (accounts at %s)", self.rid, os_name, self.client_address[0], hub)

        def _address_for_others(self):
            """This computer's address as another computer on the network reaches it: the one
            this browser used, unless that was localhost, then the network address."""
            host = self.headers.get("host", "").strip()
            name = host[1:].split("]")[0] if host.startswith("[") else host.rsplit(":", 1)[0] if host.count(":") == 1 else host
            loopback = name.lower() in ("", "localhost", "::1") or name.startswith("127.")
            if not loopback and host_allowed(host, api.cfg.get("extra_hosts") or ()):
                return host if host.count(":") == 1 or host.startswith("[") and "]:" in host else f"{host}:{api.cfg['port']}"
            from server import my_addresses
            return (my_addresses(api.cfg["port"]) or [f"127.0.0.1:{api.cfg['port']}"])[0]

        def end_headers(self):
            if getattr(self, "_set_cookie", None):
                self.send_header("set-cookie", self._set_cookie)
            self.send_header("cache-control", "no-store")
            super().end_headers()

        def _closed_page(self):
            """What another device sees when it opens this computer's address but can't use it."""
            from html import escape
            name = escape(api.cfg["device_name"])
            if self.who == "lan":
                body = (f"<h1>This is RetroShelf on {name}</h1>"
                        "<p><b>To control it from here</b> (pick games and close them on that computer): on "
                        f"{name}, open Settings and turn on <i>Let my other devices control this one</i>. Then reload this page.</p>"
                        "<p><b>To play games on this device instead</b>, install RetroShelf here and sign in to the library, "
                        f"or accept the invite its owner sent to your username.</p>")
                status = 200
            else:
                body = f"<h1>RetroShelf</h1><p>{name} only accepts devices on its own network.</p>"
                status = 403
            page = ("<!doctype html><meta charset=utf-8><meta name=viewport content='width=device-width,initial-scale=1'>"
                    "<title>RetroShelf</title><style>body{font:16px/1.55 system-ui,sans-serif;max-width:560px;margin:60px auto;"
                    "padding:0 20px;color:#1d2433;background:#eceef2}h1{font-size:22px}</style>" + body).encode()
            self.send_response(status)
            self.send_header("content-type", "text/html; charset=utf-8")
            self.send_header("content-length", str(len(page)))
            self.end_headers()
            self.wfile.write(page)
            self.sent += len(page)

        def copyfile(self, source, outputfile):
            n = 0
            while True:
                chunk = source.read(256 * 1024)
                if not chunk:
                    break
                outputfile.write(chunk)
                n += len(chunk)
            self.sent += n

        # ------------------------------------------------ POST
        def do_POST(self):
            path = self.path.split("?")[0]
            try:
                if path.startswith("/rs/"):
                    return self._library_post(path)
                if path.startswith("/hub/"):
                    return self._hub_post(path[5:])
                if path.startswith("/api/"):
                    refused = self._not_from_page()
                    if refused:
                        self.label = path
                        return self._deny(403, refused)
                    return self._api(path[5:])
                return self._deny(404, "Unknown address.")
            except (ValueError, KeyError) as e:
                return self._deny(400, f"Bad request: {e}")
            except Exception as e:
                self._failed(e)

        def _not_from_page(self):
            """Why this /api request can't be from RetroShelf's own page or another
            RetroShelf computer, or None. Other websites can't send JSON here without
            asking first (which is never answered), and must show their own Origin."""
            if self.headers.get("content-type", "").split(";")[0].strip().lower() != "application/json":
                return "RetroShelf only takes JSON here."
            host = self.headers.get("host", "")
            if not host_allowed(host, api.cfg.get("extra_hosts") or ()):
                return (f"RetroShelf doesn't answer to the name {host}. Open it by this computer's address, "
                        "or add the name to extra_hosts in config.json.")
            origin = self.headers.get("origin")
            if origin is not None and urlsplit(origin).netloc.lower() != host.lower():
                return "Requests from other websites aren't allowed."
            return None

        def _api(self, name):
            self.label = f"/api/{name}"
            self.quiet = name in QUIET or name in CHOOSING
            remote = self.who != "local"
            if self.who == "internet":
                return self._deny(403, "Not available from the internet.")
            args = self._body().get("args", [])
            if not isinstance(args, list):
                return self._deny(400, "Bad request: args must be a list.")
            ip = self.client_address[0]

            # Another of your computers controlling this one (no cookie, its account token instead).
            bearer = self._token()
            if bearer and not self._cookie():
                if not api.caller_is_me(bearer):
                    return self._deny(403, "This computer only takes control from devices signed in to the same account.")
                self.account = (api.me or {}).get("username")
                return self._run_here(name, args, controlled=True)

            session = self._session()
            if name in PUBLIC:
                return self._public(name, args, session, remote, ip)
            if not session:
                return self._deny(401, "Sign in first.")
            if not remote and not api.session_still_valid():
                api.sessions.end(self._cookie())
                self._set_cookie = f"{sessions.COOKIE}=; Path=/; Max-Age=0; HttpOnly; SameSite=Strict"
                return self._deny(401, "Sign in again.")
            token = self._account_token(session)

            if name == "list_devices":
                devs = api.list_devices(token)
                if not remote:
                    devs = [d for d in devs if not d["here"]]
                return self._json({"devices": devs, "target": session.get("target")})
            if name == "set_target":
                return self._set_target(session, token, (args or [None])[0], remote)
            if name == "account_overview":            # invites and libraries, whatever computer you're on
                return self._json(api.account_overview(token))
            if name == "change_my_password":
                old, new = (list(args) + ["", ""])[:2]
                return self._json(api.change_password_for(token, old, new, ip=ip))
            if name == "answer_my_invite":
                sid, accept = (list(args) + [None, False])[:2]
                return self._json(api.answer_invite_for(token, sid, accept))

            target = session.get("target")
            if remote and not target:
                return self._browse(name, args, session, token)
            if not target or target == api.cfg["device_id"]:
                if remote and not api.remote_may_use(session):
                    return self._deny(403, f"{api.cfg['device_name']} isn't signed in to your account, or doesn't allow remote control.")
                return self._run_here(name, args, controlled=remote)
            if name not in REMOTE_METHODS:
                return self._deny(403, f"That can only be changed on {session.get('target_name', 'that computer')} itself.")
            try:
                import client
                result = client.DeviceClient(session.get("target_addresses", []), token).call(name, args)
            except Exception as e:
                status = getattr(e, "status", None) or 502
                if status in (401, 403, 404):                  # it answered, and said no
                    return self._deny(status, f"{session.get('target_name', 'That computer')}: {e}")
                return self._deny(502, f"Couldn't reach {session.get('target_name', 'that computer')}: {e}")
            return self._json(result)

        def _browse(self, name, args, session, token):
            """A browser that hasn't picked a computer to play on: its libraries and their
            games, with its own sign-in. Anything that needs a computer waits for one."""
            first = args[0] if args else None
            if name == "choose_library":
                api.sessions.update(self._cookie(), library=first)
                return self._json(api.browse_libraries(token, first))
            if name == "list_libraries":
                return self._json(api.browse_libraries(token, session.get("library"), force=bool(first)))
            if name == "get_library":
                return self._json(api.browse_games(token, session.get("library"), force=bool(first)))
            if name == "get_settings":
                return self._json(api.browse_settings(token, session["username"], session.get("library")))
            if name in ("get_downloads", "get_tool_jobs"):
                return self._json({})
            if name == "now_playing":
                return self._json(None)
            return self._deny(409, "Pick a computer to play on first (the Playing on menu).")

        def _public(self, name, args, session, remote, ip):
            if remote and name in PUBLIC_LOCAL_ONLY:
                return self._deny(403, "Do that on the computer itself.")
            if name == "auth_state":
                self.quiet = True
                state = api.auth_state(remote, session)
                state["target"] = session and session.get("target") and {
                    "id": session["target"], "name": session.get("target_name"),
                    "here": session["target"] == api.cfg["device_id"]}
                return self._json(state)
            if name == "logout":
                key = api.sessions.key(self._cookie())
                api.logout(session=session, remote=remote, ip=ip, token=api.browser_tokens.pop(key, None))
                api.sessions.end(self._cookie())
                self._set_cookie = f"{sessions.COOKIE}=; Path=/; Max-Age=0; HttpOnly; SameSite=Strict"
                return self._json({"ok": True})
            kw = {}
            if name in SIGN_IN_CALLS:
                kw = {"ip": ip, "remote": remote, "device": self.headers.get("user-agent", "")[:60]}
            try:
                result = getattr(api, name)(*args, **kw)
            except TypeError as e:
                return self._deny(400, f"Bad request: {e}")
            if isinstance(result, dict) and "_session" in result:
                info = result.pop("_session")
                token = info.pop("token", None)
                sid = api.sessions.create(info)
                if token:
                    api.browser_tokens[api.sessions.key(sid)] = token
                self._set_cookie = (f"{sessions.COOKIE}={sid}; Path=/; Max-Age={sessions.SESSION_DAYS * 86400}; "
                                    "HttpOnly; SameSite=Strict")
                self.account = info["username"]
            return self._json(result)

        def _set_target(self, session, token, device_id, remote):
            sid = self._cookie()
            if not device_id or (device_id == api.cfg["device_id"] and not remote):
                api.sessions.update(sid, target=None, target_addresses=[], target_name=None)
                log.info("%s is %s", session["username"], "browsing" if remote else "using this computer again")
                return self._json({"ok": True, "target": None})
            dev = next((d for d in api.list_devices(token) if d["id"] == device_id), None)
            if not dev:
                return self._deny(404, "That computer isn't on right now, or isn't signed in to your account.")
            api.sessions.update(sid, target=dev["id"], target_addresses=dev["addresses"], target_name=dev["name"])
            log.info("%s is controlling %s", session["username"], dev["name"])
            return self._json({"ok": True, "target": {"id": dev["id"], "name": dev["name"], "here": dev["here"]}})

        def _run_here(self, name, args, controlled):
            """Run a call on this computer. controlled: it came from another device."""
            if controlled:
                if name not in REMOTE_METHODS:
                    return self._deny(403, "That can only be changed on the computer itself.")
                if name == "save_settings" and args and set(args[0]) & LOCAL_ONLY_SETTINGS:
                    return self._deny(403, "That can only be changed on the computer itself.")
            elif name not in LOCAL_METHODS:
                return self._deny(404, "Unknown method.")
            method = getattr(api, name, None)
            if not callable(method):
                return self._deny(404, "Unknown method.")
            core.REQUEST.remote = controlled
            try:
                result = method(*args)
            except Exception as e:
                log.exception("[%s] %s failed", self.rid, name)
                return self._json({"error": f"{type(e).__name__}: {e}", "requestId": self.rid}, 500)
            finally:
                core.REQUEST.remote = False
            return self._json(result)

        # ------------------------------------------------ the account service (/hub)
        def _hub_info(self):
            if not api.hub_service:
                return self._deny(404, "Accounts aren't run on this computer.")
            return self._json({"app": "retroshelf", "hub_id": api.hub_service.d["hub_id"], "name": api.cfg["device_name"]})

        def _hub_post(self, action):
            hub = api.hub_service
            self.label = f"/hub/{action}"
            if not hub:
                return self._deny(404, "Accounts aren't run on this computer.")
            if self.who == "internet":
                return self._deny(403, "Not available from the internet.")
            b = self._body()
            tok, ip = self._token(), self.client_address[0]
            u = hub.user_for(tok)
            if u:
                self.account = u["username"]
            self.quiet = action in ("me", "verify", "ticket", "heartbeat", "device", "devices", "whoami")
            calls = {
                "signup": lambda: hub.signup(b.get("username"), b.get("password"), b.get("device", ""), ip),
                "login": lambda: hub.login(b.get("username"), b.get("password"), b.get("device", ""), ip),
                "logout": lambda: hub.logout(tok) or {"ok": True},
                "me": lambda: hub.my_servers(tok),
                "password": lambda: hub.change_password(tok, b.get("old"), b.get("new"), ip) or {"ok": True},
                "claim": lambda: hub.claim_server(tok, b.get("name"), b.get("addresses")),
                "heartbeat": lambda: hub.heartbeat(b.get("server_id"), b.get("secret"), b.get("addresses"), b.get("name")),
                "remove-server": lambda: hub.remove_server(tok, b.get("server_id")) or {"ok": True},
                "share": lambda: hub.share(tok, b.get("server_id"), b.get("username")),
                "unshare": lambda: hub.unshare(tok, b.get("server_id"), b.get("user_id")) or {"ok": True},
                "members": lambda: hub.members(tok, b.get("server_id")),
                "respond": lambda: hub.respond(tok, b.get("server_id"), b.get("accept")),
                "ticket": lambda: hub.ticket(tok, b.get("server_id")),
                "verify": lambda: hub.verify(b.get("server_id"), b.get("secret"), b.get("ticket")),
                "whoami": lambda: hub.whoami(tok),
                "device": lambda: hub.device_checkin(tok, b.get("device_id"), b.get("name"), b.get("addresses"), b.get("port")),
                "device-off": lambda: hub.device_checkout(tok, b.get("device_id")),
                "devices": lambda: hub.devices(tok),
            }
            if action not in calls:
                return self._deny(404, "Unknown address.")
            try:
                return self._json(calls[action]())
            except HubError as e:
                return self._deny(e.status, str(e))

        # ------------------------------------------------ this computer's game server (/rs)
        def _server_or_deny(self):
            gs = api.game_server
            if not gs:
                self._deny(404, "This computer isn't hosting a library.")
                return None
            if self.who == "internet":
                self._deny(403, "Not available from the internet.")
                return None
            return gs

        def _allowed_user(self, gs):
            try:
                ans = gs.check(self._token())
            except Exception as e:
                log.warning("[%s] Couldn't check with the account service: %s", self.rid, e)
                self._deny(503, "The library can't reach the account service right now.")
                return None
            if not ans.get("user"):
                self._deny(401, "Sign in again.")
                return None
            self.account = ans["user"]["username"]
            if not ans.get("access"):
                self._deny(403, "This library isn't shared with you.")
                return None
            return ans

        def _library_get(self, path):
            gs = self._server_or_deny()
            if not gs:
                return
            if path == "/rs/ping":
                return self._json({"app": "retroshelf", "server_id": gs.server_id, "name": gs.name})
            if not self._allowed_user(gs):
                return
            if path == "/rs/library":
                self.quiet = True
                from library_scan import public
                return self._json([public(g) for g in gs.games()])
            m = re.fullmatch(r"/rs/file/(\d+)", path)
            if m:
                return self._send_game(gs, int(m.group(1)))
            return self._deny(404, "Unknown address.")

        def _send_game(self, host, game_id):
            g = host.game(game_id)
            if not g or not Path(g["path"]).exists():
                return self._deny(404, "That game isn't in the library anymore.")
            size = Path(g["path"]).stat().st_size
            start, end = 0, size - 1
            rng = self.headers.get("range", "")
            m = re.fullmatch(r"bytes=(\d*)-(\d*)", rng.strip())
            if m and (m.group(1) or m.group(2)):          # resume a download partway
                if m.group(1):
                    start = int(m.group(1))
                    end = min(int(m.group(2)), size - 1) if m.group(2) else size - 1
                else:
                    start = max(0, size - int(m.group(2)))
                if start >= size or end < start:
                    self.send_response(416)
                    self.send_header("content-range", f"bytes */{size}")
                    self.send_header("content-length", "0")
                    self.end_headers()
                    return
                self.send_response(206)
                self.send_header("content-range", f"bytes {start}-{end}/{size}")
            else:
                self.send_response(200)
            length = end - start + 1
            self.send_header("content-type", "application/octet-stream")
            self.send_header("content-length", str(length))
            self.send_header("accept-ranges", "bytes")
            self.end_headers()
            log.info("[%s] Sending %s to %s (%.1f GB%s)", self.rid, g["file"], self.account, length / 1e9,
                     f", from byte {start}" if start else "")
            with open(g["path"], "rb") as f:
                f.seek(start)
                left = length
                try:
                    while left > 0:
                        chunk = f.read(min(1024 * 1024, left))
                        if not chunk:
                            break
                        self.wfile.write(chunk)
                        self.sent += len(chunk)
                        left -= len(chunk)
                except (BrokenPipeError, ConnectionResetError):
                    log.info("[%s] %s stopped downloading %s after %.1f GB", self.rid, self.account, g["file"], self.sent / 1e9)
                    self.close_connection = True

        def _library_post(self, path):
            return self._deny(404, "Unknown address.")

    return Handler


class WebServer:
    """Serves on 127.0.0.1 normally, and on every network address while this
    computer shares a library or allows remotes. Reopens itself when that changes."""

    def __init__(self, api, port=4000, debug=False, force_network=False):
        self.api, self.port, self.debug, self.force = api, port, debug, force_network
        self.httpd = None
        self.thread = None
        self._lock = threading.Lock()
        api.on_network_change = lambda: threading.Thread(target=self.reopen, daemon=True).start()

    def _bind_host(self):
        return "0.0.0.0" if (self.force or self.api.wants_network()) else "127.0.0.1"

    def start(self):
        with self._lock:
            host = self._bind_host()
            ThreadingHTTPServer.request_queue_size = 64
            ThreadingHTTPServer.daemon_threads = True
            ThreadingHTTPServer.allow_reuse_address = True
            self.httpd = ThreadingHTTPServer((host, self.port), make_handler(self.api, self.debug))
            self.thread = threading.Thread(target=self.httpd.serve_forever, daemon=True)
            self.thread.start()
            log.info("Listening on %s:%s (%s)", host, self.port,
                     "this computer and your network" if host == "0.0.0.0" else "this computer only")

    def reopen(self):
        time.sleep(0.3)                       # let the request that changed it finish
        if self.httpd and self.httpd.server_address[0] == self._bind_host():
            return
        self.stop()
        self.start()

    def stop(self):
        with self._lock:
            if self.httpd:
                self.httpd.shutdown()
                self.httpd.server_close()
                self.httpd = None

    def wait(self):
        while True:
            time.sleep(3600)
