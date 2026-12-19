"""Hosting a game server: this computer shares a folder of games.

The server belongs to whoever started it (their RetroShelf account). It
doesn't keep accounts of its own: when a device asks for games it shows a
ticket the account service gave it for this server (never its sign-in token),
and the server asks the account service (hub.py) who that is and whether they
own it or had it shared with them. Answers are kept for VERIFY_SECONDS so the
account service isn't asked on every request.

Every minute the server tells the account service it's still on, and at
which addresses (home network now, Tailscale later), so the people it's
shared with can find it.
"""
import json
import socket
import subprocess
import threading
import time
from pathlib import Path

import library_scan
import logs

log = logs.get("server")

DISCOVERY_PORT = 4001
RESCAN_SECONDS = 30
VERIFY_SECONDS = 120
HEARTBEAT_SECONDS = 60


def lan_addresses() -> list:
    """This computer's address on the home network (no traffic is sent)."""
    found = []
    for probe in ("192.168.1.1", "10.0.0.1", "172.16.0.1"):
        try:
            with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
                s.connect((probe, 9))
                ip = s.getsockname()[0]
                if ip not in found and not ip.startswith("127."):
                    found.append(ip)
        except OSError:
            continue
    return found[:1]


def tailscale_addresses() -> list:
    """The Tailscale name and address, if Tailscale runs here (for friends outside the house, later)."""
    out, exe = [], "tailscale"
    for candidate in ("/Applications/Tailscale.app/Contents/MacOS/Tailscale", "C:/Program Files/Tailscale/tailscale.exe"):
        if Path(candidate).exists():
            exe = candidate
    try:
        st = json.loads(subprocess.run([exe, "status", "--json"], capture_output=True, timeout=3).stdout or b"{}")
        me = st.get("Self") or {}
        if me.get("DNSName"):
            out.append(me["DNSName"].rstrip("."))
        out += [ip for ip in me.get("TailscaleIPs", []) if "." in ip]
    except (OSError, ValueError, subprocess.SubprocessError):
        pass
    return out


_addr = {"at": 0.0, "list": []}


def my_addresses(port: int) -> list:
    if time.time() - _addr["at"] > 60:
        _addr["list"] = lan_addresses() + tailscale_addresses()
        _addr["at"] = time.time()
    return [f"{a}:{port}" for a in _addr["list"]]


class GameServer:
    def __init__(self, server_id, secret, folder, name, port, hub):
        self.server_id, self.secret = server_id, secret
        self.folder, self.name, self.port = folder, name, port
        self.hub = hub                         # HubClient or LocalHub
        self._lock = threading.RLock()
        self._games, self._scanned = [], 0.0
        self._verified = {}                    # token hash -> (answer, time)
        self._stop = threading.Event()
        threading.Thread(target=self._heartbeat_loop, daemon=True).start()

    def stop(self):
        self._stop.set()

    # ------------------------------------------------------------ games
    def games(self, refresh=False):
        with self._lock:
            if refresh or time.time() - self._scanned > RESCAN_SECONDS:
                self._games = library_scan.scan(Path(self.folder), self.server_id)
                self._scanned = time.time()
            return self._games

    def game(self, game_id: int):
        return next((g for g in self.games() if g["id"] == int(game_id)), None)

    def addresses(self):
        return my_addresses(self.port)

    # ------------------------------------------------------------ who may use it
    def check(self, token):
        """{"user": {...}, "access": "owner" | "shared" | None} for a ticket, asking the account service at most every 2 minutes."""
        import hashlib
        if not token:
            return {"user": None, "access": None}
        key = hashlib.sha256(token.encode()).hexdigest()
        hit = self._verified.get(key)
        if hit and time.time() - hit[1] < VERIFY_SECONDS:
            return hit[0]
        try:
            answer = self.hub.verify(self.server_id, self.secret, token)
        except Exception as e:               # account service unreachable: use the last answer if there is one
            if hit:
                log.warning("Account service unreachable (%s); using the last answer for %s", e, hit[0]["user"]["username"] if hit[0]["user"] else "?")
                return hit[0]
            raise
        self._verified[key] = (answer, time.time())
        return answer

    def forget_checks(self):
        self._verified.clear()

    # ------------------------------------------------------------ staying listed
    def _heartbeat_loop(self):
        while not self._stop.is_set():
            try:
                self.hub.heartbeat(self.server_id, self.secret, self.addresses(), self.name)
            except Exception as e:
                log.warning("Couldn't check in with the account service: %s", e)
            self._stop.wait(HEARTBEAT_SECONDS)


class Announcer:
    """Answers "who's here?" on the home network so other RetroShelf computers
    can find the account service without typing an address."""

    def __init__(self, info_fn):
        self.info_fn = info_fn
        self.sock = None

    def start(self):
        if self.sock:
            return
        try:
            sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
            sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
            sock.bind(("0.0.0.0", DISCOVERY_PORT))
        except OSError as e:
            log.warning("Can't answer searches on the network (port %s): %s", DISCOVERY_PORT, e)
            return
        self.sock = sock
        threading.Thread(target=self._answer, args=(sock,), daemon=True).start()

    def stop(self):
        if self.sock:
            try:
                self.sock.close()
            except OSError:
                pass
            self.sock = None

    def _answer(self, sock):
        while self.sock is sock:
            try:
                data, addr = sock.recvfrom(2048)
                if json.loads(data.decode()).get("q") == "retroshelf-hello":
                    sock.sendto(json.dumps({"app": "retroshelf", **self.info_fn()}).encode(), addr)
            except (OSError, ValueError):
                if self.sock is not sock:
                    return
