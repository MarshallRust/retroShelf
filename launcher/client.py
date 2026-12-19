"""Talking to the account service and to game servers.

  HubClient    the account service on another computer, over HTTP
  LocalHub     the same calls, when this computer runs the account service
  ServerClient a game server: its game list and downloads (shown a ticket, never your sign-in token)
  discover()   RetroShelf computers on the home network
"""
import json
import socket
import time

import requests

import logs

log = logs.get("client")
DISCOVERY_PORT = 4001


class LibraryError(Exception):
    def __init__(self, message, status=None):
        super().__init__(message)
        self.status = status


def _json(r):
    try:
        return r.json()
    except ValueError:
        return {}


def normalize_address(text: str) -> str:
    a = (text or "").strip()
    for prefix in ("http://", "https://"):
        if a.startswith(prefix):
            a = a[len(prefix):]
    a = a.split("/")[0]
    return a if not a or ":" in a else f"{a}:4000"


def discover(timeout: float = 1.2) -> dict:
    """RetroShelf computers on this network. Returns {"hubs": [{"address", "name"}]}."""
    msg = json.dumps({"q": "retroshelf-hello"}).encode()
    hubs = {}
    sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        sock.setsockopt(socket.SOL_SOCKET, socket.SO_BROADCAST, 1)
        sock.settimeout(0.25)
        for target in ("255.255.255.255", "127.0.0.1"):
            try:
                sock.sendto(msg, (target, DISCOVERY_PORT))
            except OSError:
                pass
        end = time.time() + timeout
        while time.time() < end:
            try:
                data, (ip, _) = sock.recvfrom(4096)
                r = json.loads(data.decode())
            except socket.timeout:
                continue
            except (OSError, ValueError):
                break
            if r.get("app") != "retroshelf":
                continue
            if r.get("hub_here"):
                addr = f"{ip}:{r.get('port', 4000)}"
                hubs[r.get("hub_id") or addr] = {"address": addr, "name": r.get("name", addr)}
            elif r.get("hub"):
                hubs.setdefault(r.get("hub_id") or r["hub"], {"address": r["hub"], "name": f"used by {r.get('name', ip)}"})
    finally:
        sock.close()
    return {"hubs": list(hubs.values())}


class _Http:
    def __init__(self, addresses):
        self.addresses = [normalize_address(a) for a in addresses if a]

    def call(self, method, path, token=None, stream=False, timeout=10, **kw):
        last = None
        headers = {"Authorization": f"Bearer {token}"} if token else {}
        for addr in list(self.addresses):
            try:
                r = requests.request(method, f"http://{addr}{path}", headers=headers, stream=stream, timeout=timeout, **kw)
            except requests.RequestException as e:
                last = e
                continue
            if addr != self.addresses[0]:             # try the one that answered first next time
                self.addresses.remove(addr)
                self.addresses.insert(0, addr)
            if r.status_code >= 400:
                raise LibraryError(_json(r).get("error") or f"Error {r.status_code}.", r.status_code)
            return r
        raise LibraryError("Can't reach that computer. Check that it's on and on this network.") from last


class HubClient:
    """The account service on another computer."""

    def __init__(self, address):
        self.http = _Http([address])

    @property
    def address(self):
        return self.http.addresses[0] if self.http.addresses else ""

    def _post(self, action, token=None, timeout=10, **body):
        return self.http.call("POST", f"/hub/{action}", token=token, json=body, timeout=timeout).json()

    def info(self):
        return self.http.call("GET", "/hub/info", timeout=4).json()

    # ip: who is signing in. Only LocalHub can use it; over HTTP the account service
    # sees this computer's address (a header saying otherwise couldn't be trusted).
    def signup(self, username, password, device="", ip=None):
        return self._post("signup", username=username, password=password, device=device)

    def login(self, username, password, device="", ip=None):
        return self._post("login", username=username, password=password, device=device)

    def logout(self, token):
        try:
            self._post("logout", token)
        except LibraryError:
            pass

    def me(self, token):
        return self._post("me", token)

    def change_password(self, token, old, new, ip=None):
        return self._post("password", token, old=old, new=new)

    def claim(self, token, name, addresses):
        return self._post("claim", token, name=name, addresses=addresses)

    def heartbeat(self, sid, secret, addresses, name=None):
        return self._post("heartbeat", server_id=sid, secret=secret, addresses=addresses, name=name)

    def remove_server(self, token, sid):
        return self._post("remove-server", token, server_id=sid)

    def share(self, token, sid, username):
        return self._post("share", token, server_id=sid, username=username)

    def unshare(self, token, sid, uid):
        return self._post("unshare", token, server_id=sid, user_id=uid)

    def members(self, token, sid):
        return self._post("members", token, server_id=sid)

    def respond(self, token, sid, accept):
        return self._post("respond", token, server_id=sid, accept=bool(accept))

    def ticket(self, token, sid):
        return self._post("ticket", token, server_id=sid)

    def verify(self, sid, secret, ticket):
        return self._post("verify", server_id=sid, secret=secret, ticket=ticket, timeout=6)

    def whoami(self, token):
        return self._post("whoami", token, timeout=6)

    def device_checkin(self, token, device_id, name, addresses, port):
        return self._post("device", token, device_id=device_id, name=name, addresses=addresses, port=port)

    def device_checkout(self, token, device_id):
        try:
            return self._post("device-off", token, device_id=device_id)
        except LibraryError:
            return {"ok": False}

    def devices(self, token):
        return self._post("devices", token)


class LocalHub:
    """The same calls as HubClient, straight to the account service in this process."""

    def __init__(self, hub, address_fn):
        self.hub = hub
        self._address = address_fn

    @property
    def address(self):
        return self._address()

    def _run(self, fn, *a, **kw):
        from hub import HubError
        try:
            return fn(*a, **kw)
        except HubError as e:
            raise LibraryError(str(e), e.status)

    def info(self):
        return {"app": "retroshelf", "hub_id": self.hub.d["hub_id"]}

    def signup(self, username, password, device="", ip="127.0.0.1"):
        return self._run(self.hub.signup, username, password, device, ip)

    def login(self, username, password, device="", ip="127.0.0.1"):
        return self._run(self.hub.login, username, password, device, ip)

    def logout(self, token):
        self.hub.logout(token)

    def me(self, token):
        return self._run(self.hub.my_servers, token)

    def change_password(self, token, old, new, ip="127.0.0.1"):
        return self._run(self.hub.change_password, token, old, new, ip)

    def claim(self, token, name, addresses):
        return self._run(self.hub.claim_server, token, name, addresses)

    def heartbeat(self, sid, secret, addresses, name=None):
        return self._run(self.hub.heartbeat, sid, secret, addresses, name)

    def remove_server(self, token, sid):
        return self._run(self.hub.remove_server, token, sid)

    def share(self, token, sid, username):
        return self._run(self.hub.share, token, sid, username)

    def unshare(self, token, sid, uid):
        return self._run(self.hub.unshare, token, sid, uid)

    def members(self, token, sid):
        return self._run(self.hub.members, token, sid)

    def respond(self, token, sid, accept):
        return self._run(self.hub.respond, token, sid, accept)

    def ticket(self, token, sid):
        return self._run(self.hub.ticket, token, sid)

    def verify(self, sid, secret, ticket):
        return self._run(self.hub.verify, sid, secret, ticket)

    def whoami(self, token):
        return self._run(self.hub.whoami, token)

    def device_checkin(self, token, device_id, name, addresses, port):
        return self._run(self.hub.device_checkin, token, device_id, name, addresses, port)

    def device_checkout(self, token, device_id):
        return self._run(self.hub.device_checkout, token, device_id)

    def devices(self, token):
        return self._run(self.hub.devices, token)


class DeviceClient:
    """Another of your computers, for controlling it (remote)."""

    def __init__(self, addresses, token):
        self.http = _Http(addresses)
        self.token = token

    def call(self, method, args):
        r = self.http.call("POST", f"/api/{method}", token=self.token, json={"args": args}, timeout=15)
        return r.json()


class ServerClient:
    """A game server someone shared with you. It's shown a ticket for that one
    server (from the account service), never this account's sign-in token, so a
    server can't use what it's shown anywhere else.
    ticket_fn(refresh=False) returns the ticket; refresh=True asks for a new one."""

    def __init__(self, addresses, ticket_fn):
        self.http = _Http(addresses)
        self.ticket_fn = ticket_fn

    def _get(self, path, **kw):
        try:
            return self.http.call("GET", path, token=self.ticket_fn(), **kw)
        except LibraryError as e:
            if e.status != 401:                       # 401: the ticket ran out; get a new one, once
                raise
        return self.http.call("GET", path, token=self.ticket_fn(refresh=True), **kw)

    def library(self):
        return self._get("/rs/library", timeout=20).json()

    def download_stream(self, game_id: int):
        return self._get(f"/rs/file/{int(game_id)}", stream=True, timeout=30)
