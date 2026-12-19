"""RetroShelf accounts: one sign-in for everyone, like plex.tv is for Plex.

One computer runs this (the library laptop). Everyone else's RetroShelf
signs in here, and every game server checks with it before letting anyone in.

People
  Anyone who can reach this computer can create an account (username and
  password). Reaching it means being on your network or your Tailscale, so
  you still decide who can sign up.

Servers
  Any signed-in person can host a game server on their own computer. The
  server is registered here under their account (they own it) and gets a
  secret it uses when it asks this service questions.

Sharing
  An owner shares a server with someone by username. That person sees a
  pending invite in their RetroShelf and accepts or declines it. Only
  accepted people can download from the server. Owners can unshare at any
  time.

Computers
  Every computer running RetroShelf checks in every minute with the account
  signed in on it and its home-network address. That's how one of your
  devices can list your others and control one of them.

Tickets
  A game server never sees anyone's sign-in token. To use a server, a
  computer asks here for a ticket for that one server, and shows the server
  the ticket. The server checks it with this service. A ticket is no good
  anywhere else, and stops working when the sign-in it came from does
  (sign out, password change, or TOKEN_DAYS without use).

Stored in hub-data/hub.json. Passwords are salted PBKDF2; sign-in tokens,
tickets and server secrets are stored only as SHA-256 hashes. A hub.json that
can't be read stops the service instead of being replaced (store.py).
"""
import hashlib
import hmac
import re
import secrets
import threading
import time
from pathlib import Path

import logs
import store

log = logs.get("hub")

PBKDF2_ROUNDS = 200_000
MAX_FAILURES = 10                          # wrong passwords per address, per 10 minutes
SERVER_ONLINE_SECONDS = 150                # a server that checked in this recently counts as online
TOKEN_DAYS = 90                            # a sign-in unused this long is forgotten
USERNAME = re.compile(r"^[a-z0-9][a-z0-9_.-]{2,23}$")
USERNAME_RULE = "Usernames are 3 to 24 letters or numbers (. _ - allowed), starting with a letter or number."


class HubError(Exception):
    def __init__(self, status: int, message: str):
        super().__init__(message)
        self.status = status


def _h(secret: str) -> str:
    return hashlib.sha256(secret.encode()).hexdigest()


def _pw(password: str, salt: str):
    return hashlib.pbkdf2_hmac("sha256", password.encode(), bytes.fromhex(salt), PBKDF2_ROUNDS).hex()


def clean(username: str) -> str:
    return (username or "").strip().lower()


def check_password(password: str):
    if len(password or "") < 8:
        raise HubError(400, "Use a password with at least 8 characters.")


class Hub:
    def __init__(self, data_dir: Path):
        self.file = Path(data_dir) / "hub.json"
        self._lock = threading.RLock()
        self._failed = {}
        self.d = store.load(self.file, None, broken="raise")      # never start over on top of existing accounts
        if self.d is None:
            self.d = {"hub_id": secrets.token_hex(6)}
            log.info("Started a new account service")
        for k in ("users", "tokens", "servers", "devices", "tickets"):
            self.d.setdefault(k, {})
        with self._lock:
            self._prune()

    def _save(self):
        store.save(self.file, self.d)

    def _prune(self):
        """Forget sign-ins unused for TOKEN_DAYS, and tickets whose sign-in is gone."""
        now = time.time()
        self.d["tokens"] = {h: t for h, t in self.d["tokens"].items() if now - t["last_seen"] < TOKEN_DAYS * 86400}
        self.d["tickets"] = {h: t for h, t in self.d["tickets"].items() if t["via"] in self.d["tokens"]}

    # ------------------------------------------------------------ people
    def _uid(self, username):
        u = clean(username)
        return next((uid for uid, x in self.d["users"].items() if x["username"] == u), None)

    def _public(self, uid):
        return {"id": uid, "username": self.d["users"][uid]["username"]}

    def _guard(self, ip):
        now = time.time()
        recent = [t for t in self._failed.get(ip, []) if now - t < 600]
        self._failed[ip] = recent
        if len(recent) >= MAX_FAILURES:
            log.warning("Blocked %s for ten minutes: too many wrong passwords", ip)
            raise HubError(429, "Too many wrong passwords. Wait ten minutes and try again.")

    def _token_for(self, uid, device, ip):
        self._prune()
        token = secrets.token_urlsafe(32)
        self.d["tokens"][_h(token)] = {"user": uid, "device": (device or "Device")[:60], "ip": ip,
                                       "created": time.time(), "last_seen": time.time()}
        return token

    def signup(self, username, password, device="", ip=""):
        u = clean(username)
        if not USERNAME.match(u):
            raise HubError(400, USERNAME_RULE)
        check_password(password)
        with self._lock:
            self._guard(ip)
            if self._uid(u):
                raise HubError(409, "That username is taken. Pick another, or sign in if it's yours.")
            uid = "u" + secrets.token_hex(5)
            salt = secrets.token_hex(16)
            self.d["users"][uid] = {"username": u, "salt": salt, "pw": _pw(password, salt), "created": time.time()}
            token = self._token_for(uid, device, ip)
            self._save()
        log.info("New account: %s (from %s)", u, ip)
        return {"token": token, "user": self._public(uid)}

    def _check(self, username, password, ip):
        """The account's id if the password is right. A wrong one counts against ip."""
        with self._lock:
            self._guard(ip)
            uid = self._uid(username)
            salt = self.d["users"][uid]["salt"] if uid else "00" * 16
        digest = _pw(password or "", salt)          # the slow part, outside the lock; unknown names cost the same
        with self._lock:
            if not uid or not hmac.compare_digest(digest, self.d["users"][uid]["pw"]):
                self._failed.setdefault(ip, []).append(time.time())
                log.warning("Wrong username or password for %r from %s", clean(username), ip)
                raise HubError(403, "That username and password don't match.")
        return uid

    def login(self, username, password, device="", ip=""):
        uid = self._check(username, password, ip)
        with self._lock:
            token = self._token_for(uid, device, ip)
            self._save()
        log.info("Signed in: %s on %s", self.d["users"][uid]["username"], device or ip)
        return {"token": token, "user": self._public(uid)}

    def user_for(self, token):
        if not token:
            return None
        with self._lock:
            t = self.d["tokens"].get(_h(token))
            if not t or t["user"] not in self.d["users"] or time.time() - t["last_seen"] > TOKEN_DAYS * 86400:
                return None
            if time.time() - t["last_seen"] > 600:
                t["last_seen"] = time.time()
                self._save()
            return self._public(t["user"])

    def _need_user(self, token):
        u = self.user_for(token)
        if not u:
            raise HubError(401, "Sign in again.")
        return u

    def logout(self, token):
        with self._lock:
            if self.d["tokens"].pop(_h(token or ""), None):
                self._save()

    def change_password(self, token, old, new, ip=""):
        me = self._need_user(token)
        check_password(new)
        try:
            self._check(me["username"], old, ip)
        except HubError as e:
            raise HubError(e.status, "That isn't your current password." if e.status == 403 else str(e))
        with self._lock:
            salt = secrets.token_hex(16)
            self.d["users"][me["id"]].update(salt=salt, pw=_pw(new, salt))
            keep = _h(token)                                         # sign out everywhere else
            self.d["tokens"] = {h: t for h, t in self.d["tokens"].items() if t["user"] != me["id"] or h == keep}
            self._save()
        log.info("Password changed for %s; other devices signed out", me["username"])

    # ------------------------------------------------------------ servers
    def claim_server(self, token, name, addresses):
        me = self._need_user(token)
        sid, secret = "s" + secrets.token_hex(6), secrets.token_urlsafe(32)
        with self._lock:
            self.d["servers"][sid] = {"name": (name or f"{me['username']}'s library").strip()[:60], "owner": me["id"],
                                      "secret": _h(secret), "addresses": list(addresses or []), "shares": {},
                                      "created": time.time(), "last_seen": time.time()}
            self._save()
        log.info("%s started hosting %r (%s)", me["username"], name, sid)
        return {"server_id": sid, "secret": secret}

    def _server(self, sid, secret):
        s = self.d["servers"].get(sid)
        if not s or not hmac.compare_digest(s["secret"], _h(secret or "")):
            raise HubError(401, "This server isn't registered with the account service.")
        return s

    def heartbeat(self, sid, secret, addresses, name=None):
        with self._lock:
            s = self._server(sid, secret)
            s["addresses"], s["last_seen"] = list(addresses or []), time.time()
            if name:
                s["name"] = name[:60]
            self._save()
        return {"ok": True}

    @staticmethod
    def _access(s, uid):
        return "owner" if s["owner"] == uid else \
            "shared" if s["shares"].get(uid, {}).get("status") == "accepted" else None

    def _owned(self, token, sid):
        me = self._need_user(token)
        s = self.d["servers"].get(sid)
        if not s or s["owner"] != me["id"]:
            raise HubError(403, "Only the server's owner can do that.")
        return me, s

    def remove_server(self, token, sid):
        with self._lock:
            me, s = self._owned(token, sid)
            del self.d["servers"][sid]
            self._save()
        log.info("%s stopped hosting %r", me["username"], s["name"])

    def share(self, token, sid, username):
        with self._lock:
            me, s = self._owned(token, sid)
            uid = self._uid(username)
            if not uid:
                raise HubError(404, f"There's no account called {clean(username)}. Ask them to create one first.")
            if uid == me["id"]:
                raise HubError(400, "That's you.")
            if uid in s["shares"]:
                return {"username": clean(username), "status": s["shares"][uid]["status"]}
            s["shares"][uid] = {"status": "pending", "since": time.time()}
            self._save()
        log.info("%s shared %r with %s", me["username"], s["name"], clean(username))
        return {"username": clean(username), "status": "pending"}

    def unshare(self, token, sid, uid):
        with self._lock:
            me, s = self._owned(token, sid)
            if s["shares"].pop(uid, None) is not None:
                self._save()
                log.info("%s stopped sharing %r with %s", me["username"], s["name"],
                         self.d["users"].get(uid, {}).get("username"))

    def members(self, token, sid):
        with self._lock:
            _, s = self._owned(token, sid)
            return [{"id": uid, "username": self.d["users"][uid]["username"], "status": x["status"]}
                    for uid, x in s["shares"].items() if uid in self.d["users"]]

    def respond(self, token, sid, accept: bool):
        me = self._need_user(token)
        with self._lock:
            s = self.d["servers"].get(sid)
            if not s or me["id"] not in s["shares"]:
                raise HubError(404, "That invite isn't there anymore.")
            if accept:
                s["shares"][me["id"]]["status"] = "accepted"
            else:
                del s["shares"][me["id"]]
            self._save()
        log.info("%s %s the invite to %r", me["username"], "accepted" if accept else "declined", s["name"])
        return {"ok": True}

    def my_servers(self, token):
        """Everything this person can see: servers they own or that are shared with them, and pending invites."""
        me = self._need_user(token)
        now = time.time()
        servers, invites = [], []
        with self._lock:
            for sid, s in self.d["servers"].items():
                owner = self.d["users"].get(s["owner"], {}).get("username", "someone")
                entry = {"id": sid, "name": s["name"], "owner": owner, "addresses": s["addresses"],
                         "online": now - s["last_seen"] < SERVER_ONLINE_SECONDS}
                if s["owner"] == me["id"]:
                    servers.append({**entry, "role": "owner"})
                elif s["shares"].get(me["id"], {}).get("status") == "accepted":
                    servers.append({**entry, "role": "shared"})
                elif me["id"] in s["shares"]:
                    invites.append({"id": sid, "name": s["name"], "owner": owner})
        return {"user": me, "servers": servers, "invites": invites}

    # ------------------------------------------------------------ computers
    def whoami(self, token):
        return {"user": self._need_user(token)}

    def device_checkin(self, token, device_id, name, addresses, port):
        me = self._need_user(token)
        with self._lock:
            d = self.d["devices"].get(device_id)
            if d and d["user"] != me["id"]:
                log.info("%s is now signed in as %s", name, me["username"])
            self.d["devices"][device_id] = {"user": me["id"], "name": (name or "Computer")[:60],
                                            "addresses": [f"{a}:{port}" for a in addresses or []], "last_seen": time.time()}
            self._save()
        return {"ok": True}

    def device_checkout(self, token, device_id):
        me = self.user_for(token)
        with self._lock:
            d = self.d["devices"].get(device_id)
            if d and me and d["user"] == me["id"]:
                del self.d["devices"][device_id]
                self._save()
        return {"ok": True}

    def devices(self, token):
        """This account's computers that checked in recently."""
        me = self._need_user(token)
        now = time.time()
        with self._lock:
            return [{"id": did, "name": d["name"], "addresses": d["addresses"]}
                    for did, d in self.d["devices"].items()
                    if d["user"] == me["id"] and now - d["last_seen"] < SERVER_ONLINE_SECONDS]

    # ------------------------------------------------------------ for game servers
    def ticket(self, token, sid):
        """A ticket for one game server, for someone who may use it."""
        me = self._need_user(token)
        with self._lock:
            s = self.d["servers"].get(sid)
            if not s or not self._access(s, me["id"]):
                raise HubError(403, "This library isn't shared with you.")
            via = _h(token)
            for h in [h for h, t in self.d["tickets"].items() if t["via"] == via and t["server"] == sid]:
                del self.d["tickets"][h]                 # one ticket per sign-in and server
            ticket = secrets.token_urlsafe(32)
            self.d["tickets"][_h(ticket)] = {"user": me["id"], "server": sid, "via": via, "created": time.time()}
            self._save()
        return {"ticket": ticket}

    def verify(self, sid, secret, ticket):
        """A game server asks: who showed me this ticket, and may they use me?"""
        with self._lock:
            s = self._server(sid, secret)
            t = self.d["tickets"].get(_h(ticket or ""))
            if (not t or t["server"] != sid or t["user"] not in self.d["users"]
                    or not self.user_for_hash(t["via"])):
                return {"user": None, "access": None}
            return {"user": self._public(t["user"]), "access": self._access(s, t["user"])}

    def user_for_hash(self, token_hash):
        t = self.d["tokens"].get(token_hash)
        return bool(t and time.time() - t["last_seen"] <= TOKEN_DAYS * 86400)
