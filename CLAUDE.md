# CLAUDE.md — RetroShelf

Read this whole file before touching anything. It's the memory of a long
build. Everything below was decided with Marshall, the owner, over many
sessions; when something here conflicts with an older doc (README.md,
installer/README.md, server/), this file wins.

---

## 1. Who this is for and how to work with him

- **Marshall Rust.** College student (CS, Utah State), comfortable with
  Python, learning frontend by building things. Broke; RetroShelf is free and
  never charged for.
- **He wants honest, critical feedback**, and to be told when an idea won't
  work. Don't flatter. Push back with reasons, then build what he decides.
- **He likes step-by-step walkthroughs with checkpoints** ("run this, you
  should see X"). When you finish something, tell him exactly how to try it.
- **He dislikes AI-sounding writing.** Plain words, short sentences, no
  "Great question", no em-dash-heavy marketing tone, no headings for two
  lines of text. UI copy is sentence case, active voice, specific.
- **Never commit or push unless he asks.** The repo pushes to
  `git@github.com:MarshallRust/retroShelf.git`. Only two commits exist
  ("Initial commit", "basic functionality"); everything since is uncommitted.
- **Don't delete files without asking.** Old files (romm_client.py, server/)
  are kept until he says otherwise.
- **Game files never go in git, and BIOS files are never bundled or
  downloaded.** The library is games he owns; keep RetroShelf private
  (invite/share by username only, nothing public).
- **"Keep the Wii remotes as is, don't try and remap them."** The Wii
  Remote setup (wii_mode / wii_keyboard in controls.py) is its own fixed
  thing, separate from the action/layer control system.
- He tests on a **MacBook Pro (Apple Silicon)** at
  `/Users/marshallrust/Project_Files/retroShelf`, LAN IP 192.168.68.118,
  plus a Windows laptop (192.168.68.122) and an iPhone (192.168.68.120) on the
  same Wi-Fi. Run the app with `python3 dev_server.py --hub` from `launcher/`.
- Long term: the **account service and his personal game server will run as
  Docker containers on his homelab**. For now (development) everything runs
  on his Mac on the local network, with files stored in the launcher folder.

---

## 2. What RetroShelf is

A private, Plex-style library for retro games he owns (mostly Wii, plus
GameCube, NES, SNES, Game Boy/Color/Advance; Wii U, PS1/PS2/PSP planned but
not wired up). It works like Plex:

| Plex | RetroShelf |
|---|---|
| plex.tv accounts | `hub.py` "account service", run on one always-on computer |
| Plex Media Server | a **game server** any user can host from their own computer (`server.py`) |
| Share library with a username, they accept | same: owner shares by username, the other person accepts or declines |
| Plex app on TV/PC | the RetroShelf app (`app.py` window or `dev_server.py` in a browser) |
| Cast / "play on" | **Playing on** menu: control another of your computers signed in to the same account on the same network |

Games are downloaded to the computer that plays them, then run locally in
emulators (Dolphin for Wii/GameCube; RetroArch with cores for NES/SNES/GB/GBC/GBA;
standalone Mesen as a fallback). Streaming gameplay was ruled out.

---

## 3. History of decisions (so you don't undo them)

1. Started with **RomM + MariaDB in Docker** as the server and a launcher that
   talked to RomM. **Dropped**: friends can't run Docker, and Marshall wanted
   any device to be able to host. RomM files remain in `server/` and
   `launcher/romm_client.py` but are unused.
2. RetroShelf became **its own server**, with per-library accounts and 8-letter
   invite codes. **Replaced.**
3. Then **username/password accounts per library** and "invite by username".
   **Replaced.**
4. Now: **Plex model** — one general account service (hub), anyone can create
   an account, anyone can host a server under their account and share it by
   username; invites are accepted in the app. This is current.
5. Every browser, on the computer itself or another device, gets **the same
   general sign-in page** first ("no matter what"). There is no special
   "Control X" sign-in page anymore.
6. **Remote control** = two devices signed in to the **same account** on the
   **same network**; you pick the computer from the **Playing on** menu
   *inside the main page*, after signing in. On by default.
7. After sign-in with no libraries, the user sees a **landing page**:
   invites (accept/decline) and Host a library.
8. Logging middleware was requested and added (`logs.py`, request logging in
   `web.py`).
9. Emulators install themselves from official sites (`tools.py`), pinned
   versions.
10. A layered **controls system (v4)** translates any input device to every
    console without per-game binds (`controls.py`, `devices.py`).
11. **Browsers browse like the Plex website** (Dec 5, his words: "If I access
    a library, I want its games to just show up"). A browser on any device
    sees its account's libraries and games right after sign-in, with its own
    sign-in. Games still play on a computer running RetroShelf: a game's page
    shows **Play on <computer>** for each of the account's computers that's
    on (or says there's none, and to run RetroShelf there), and the Playing on
    menu does the same. The browser then works as that computer's remote.
    Playing inside the browser isn't built (would need web emulators).
12. **Download from the page** (Dec 5, "as seamless as possible"). Another
    computer gets RetroShelf from any RetroShelf page: sign-in page note, a
    game's page when there's no computer to play on, browser Settings, and
    the computer's own Settings (RetroShelf for another computer). It's a zip
    (`bundle.py`) with only program files (allowlist: launcher *.py except
    romm_client, ui/*.html, requirements*.txt, config.example.json), a start
    file for Windows or Mac, README.txt, and `retroshelf-setup.json`
    (`hub_address`, `source`). The start file installs Python if missing
    (winget on Windows, Homebrew on Mac, else opens python.org), makes
    `launcher/.venv`, runs `update.py`, `pip install -r requirements-core.txt`,
    then `dev_server.py --open` (browser, not the pywebview window, to avoid
    pythonnet/WebView2 install problems). `core.load_config` takes
    `hub_address` from the setup file when none is set, so the sign-in page is
    ready. `/download/*` needs no sign-in (program files only, from home
    network/Tailscale, nothing discovery doesn't already say).
    **Auto-update**: every start, `update.py` compares `bundle.version()` with
    `source`'s `/download/version` and replaces program files when they
    differ. Not signed: anyone who can impersonate `source` on the network
    could push code (see 13).

---

### Decision 14: the web app in `web/` (Dec 16, CS 2610 final project)
The professor grades a **separate web app**, not the Python launcher. The accepted
PROPOSAL.md says: React SPA (Vite + React Router) -> Express JSON API -> PostgreSQL
(`pg`), cover art with multer, no substitutions, hosted with Docker + Cloudflare Tunnel
(zip fallback: `npm install`, `npm run migrate`, `npm run client-dev`, `npm run
server-dev`). It lives in `web/` (see `web/README.md`) and does NOT touch `launcher/`.
It never stores or sends game files; demo data is homebrew only.
It follows the Plex model too: sign up / sign in (username or email), account page
(profile, password, authorized browsers, delete account), host a library, invite by
username or email, accept/decline, owner removes, members leave, copies + checkout +
waitlist (row-locked transaction), devices + launch requests + play history, owner
dashboard, public Downloads page with official emulator links, and a device-token
launcher API (`/api/launcher/*`) so the Python launcher can connect later (stretch).
Progress notes and what is untested: `docs/WEB_APP_PROGRESS.md`.

---

15. **Shelf hosting in the web app (Dec 16-17, BUILT and tested)**. Marshall's
    requirement, in his words: it works exactly like Plex. Each account hosts
    its own "shelf" (the UI word for a library) from its own computer. Games
    stay on that computer. The shelf is online while that computer is
    connected, and the owner invites people by username to use it. He will use
    Tailscale later; until it can be tested, the web server **relays** the
    downloads (like Plex relay). The accepted proposal said the web app never
    stores or sends game files; the relay streams bytes through the server and
    stores nothing, which stretches that sentence, so keep the public demo to
    homebrew games. Design (all in `web/`):
    - Migration 002: `games.file_name, file_size, file_missing`; unique index
      on (library_id, console_id, file_name); `libraries.host_device_id,
      host_seen_at`. Online = `host_seen_at` within 90 s.
    - Host agent: `web/host-agent/retroshelf-host.mjs`, zero-dependency Node
      (18+). `node retroshelf-host.mjs --server URL --token rsd_... --shelf ID
      --folder PATH`. Scans `<folder>/<console slug>/<file>` (same layout as
      `library/roms`), sends the list (`POST /api/host/sync`), then long-polls
      `GET /api/host/poll?shelf=ID` for download jobs. Uses a normal device
      token (`rsd_`, same as the launcher API). Only ever reads files inside
      the folder it was given; refuses names with path separators or `..`.
    - Server routes in `web/server/src/routes/host.js`, mounted at
      `/api/host` (device token, not cookie). Sync merges with games that
      already exist by console + title (so `npm run import-library` entries
      pick up their file), marks vanished files `file_missing` (never deletes),
      respects the 500-games cap.
    - Member download: `GET /api/games/:id/download-check` (JSON: ok or why not)
      then `GET /api/games/:id/download` (file). Needs: accepted member, a copy
      checked out (the owner needs none), host online. 404 for non-members.
    - Relay: the server makes a job, hands it to the waiting poll, and the
      agent sends the file as sequential chunk PUTs of at most 32 MB
      (`PUT /api/host/transfers/:id/chunk/:n`, then `POST .../done`), because
      Cloudflare caps request bodies at 100 MB. The server pipes each chunk
      into the member's response. No storage, no resume. At most 3 transfers per
      shelf at once. Job times out after 20 s with "The host's computer did not
      answer."
    - UI: Manage page "Host this shelf from your computer" panel (creates a
      host device, shows the token once and the exact command), online/offline
      pill on the shelf and game page, Download button on the game page,
      Downloads page link to the agent file (`GET /api/host/agent.mjs`).
      "Library" becomes "shelf" in visible text only; API paths and table
      names stay.
    - Later with Tailscale: add a direct address per shelf and give members a
      short-lived signed URL to the host instead of relaying.

16. **The RetroShelf app (Dec 17)**. Marshall: no terminal, "one download", and Play must open the
    game. One small Node program per computer (`web/host-agent/retroshelf-host.mjs`, shipped as
    `retroshelf.mjs`) plays and hosts. Devices "Add this computer" gives a zip with it, `retroshelf.json`
    (server, device, key), a double-click start file that fetches portable Node from nodejs.org if
    needed, and folders `Downloaded/`, `My shelf/<console>/`, `Emulators/`. Manage "Host from" picks
    which computer hosts the shelf (one shelf per computer). Play: launch request -> the app downloads
    through the relay -> opens Dolphin (`-b -e`) or RetroArch (`-L core`) -> reports downloading/
    started/done/failed. It finds emulators, it does not install them, and it leaves controls alone
    (that stays in the Python launcher). Setup pages `/setup/mac` and `/setup/windows` explain the
    unsigned-file warnings with his "not malware" note; signing isn't affordable. Hosting stays open to
    every account (the proposal promises anyone can create a library). `npm run demo-host` / compose
    profile `demo` keeps demo_host's Homebrew Shelf online from `web/demo-games` for grading. A real
    installer or .exe is the Python launcher later, not the web app.

17. **First sign-in and invite links (Dec 18)**. Marshall: build the experience his professor gets
    the first time he logs on, matching Plex. Plex ties an invite to an email and shows a link on the
    last screen of the share dialog, so: People accepts an email with no account, stores it in
    `email_invites` (migration 004), and returns a `/join/<token>` link to send (no email is sent).
    Signing up with that email, or adding it on Account, turns it into a normal invite. The link
    page shows who shared what, then sign-up with the email filled in, then Accept or Decline. The
    link works for whoever opens it (avoids Plex's wrong-email problem) and only once. New accounts
    (`users.welcomed_at` NULL) are sent to `/welcome` once: what RetroShelf is, shared shelves
    (accept there), how playing works, host your own. Home then shows a "Getting started" list from
    `GET /api/welcome`. demo_host skips the welcome; demo_member sees it. `PUBLIC_URL` now reaches the
    Docker app and makes invite links absolute.

18. **Hosting the web app (Dec 18)**. Live on Marshall's Linux desktop, public through Tailscale Funnel.
    Marshall asks Claude to make every change from now on, and to do it correctly: follow
    "Changing the live site" below every time.
    - Server: hostname `marshallrust`, Ubuntu 24.04, LAN 10.0.0.65, Tailscale 100.82.138.117. On 24/7,
      sleep disabled. From the Mac: `ssh shelf` (alias in ~/.ssh/config, key login, home network only:
      the Mac does not run Tailscale). The app is in `~/retroshelf` (a copy of `web/`), run with
      `docker compose --profile demo up -d --build`. Its `.env` (random DB_PASSWORD,
      `APP_PORT=127.0.0.1:4000`, SEED_DEMO=true) lives only on the server. Public link:
      `sudo tailscale funnel --bg 4000` -> `https://marshallrust.<tailnet>.ts.net` (Marshall has it).
    - Claude cannot reach the server from a chat. Claude edits and tests the Mac copy; Marshall runs
      `bash web/deploy.sh` on the Mac (rsync with no delete, then rebuild; site down ~40 s; data stays in
      Docker volumes; demo-games, uploads and .env on the server are never touched).

    **Changing the live site (do all of these):**
    1. Other Claude windows edit this same folder (one added the welcome flow while another was
       deploying). Copy the files fresh from the Mac right before changing them, and before writing
       back, check nothing on the Mac changed since you copied. Never overwrite someone else's edit.
    2. Run the full suite (`npm test`, all pass) and `npm run build` on the combined code before
       telling Marshall to deploy. Then tell him exactly what to check on the live link.
    3. Database: add a new numbered migration (005_...). Never edit 001-004: the server already ran them.
    4. Dockerfile: the build stage must stay `npm ci -w client`. `--omit=optional` drops Rollup's Linux
       binary and the build fails.
    5. After a deploy, demo-host shows "Up less than a second" for a moment: it waits ~35 s for the
       app's health check. That is normal, not a crash. Check `docker inspect -f '{{.RestartCount}}'
       retroshelf-demo-host-1` if in doubt.
    6. A change to `host-agent/retroshelf-host.mjs` only reaches people who click "Download again" on
       Devices. Say so when it matters.
    7. Don't deploy while the professor may be grading, and never commit or push unless Marshall asks.
    8. Check every page at phone size (390 px) too: Marshall asked for the app to be built for phones.
       Tables must sit in `.table-wrap` (they turn into cards there). The welcome rule: it opens by itself
       only while `users.welcome_done` is false (migration 005); "Take the tour again" uses /welcome?tour=1.

## 4. Repository layout

```
retroShelf/
├── CLAUDE.md                 this file
├── README.md                 the GitHub front page: points the grader at web/ and web/RUN_LOCALLY.md
├── docs/plan.md              short design notes, kept roughly current
├── installer/README.md       plan for a Windows installer (not built)
├── server/                   OLD RomM docker-compose + scripts (unused)
├── library/roms/<console>/   Marshall's test games (not in git). Console
│                             folder names: wii, ngc, nes, snes, gb, gbc, gba,
│                             wiiu, ps2, psx, psp (old RomM slugs)
└── launcher/                 the whole app
    ├── app.py                window (pywebview) pointed at the local web server
    ├── dev_server.py         same app headless in a browser; --hub, --setup, --lan, --debug
    ├── core.py               Api class: everything the page can call
    ├── web.py                HTTP server: pages, /api, /hub, /rs, auth, logging middleware
    ├── hub.py                account service (accounts, servers, shares, devices)
    ├── server.py             GameServer (hosting), Announcer (UDP discovery), address helpers
    ├── client.py             HubClient / LocalHub / ServerClient / DeviceClient / discover()
    ├── sessions.py           browser sessions (cookie rs_session, stored hashed)
    ├── store.py              JSON files: atomic writes; unreadable files kept aside, never replaced
    ├── bundle.py             the download other computers get (/download/RetroShelf.zip), allowlisted files
    ├── update.py             run by the start files: updates a downloaded copy from where it came from
    ├── start/                Start RetroShelf.bat / .command and README.txt, put in the download
    ├── logs.py               logging setup, redaction, RETROSHELF_DATA
    ├── library_scan.py       reads <folder>/<console>/<file>, game ids, titles
    ├── library.py            LocalLibrary: which games are downloaded on this computer
    ├── downloader.py         background downloads, progress, failures
    ├── emulators.py          find/launch/close Dolphin, RetroArch, Mesen
    ├── tools.py              installs Dolphin/RetroArch/cores from official sites
    ├── controls.py           the controls system (v4)
    ├── devices.py            controller detection (SDL via pysdl2, browser fallback)
    ├── metadata.py           Wii/GC disc header reading, GameTDB cover URLs
    ├── romm_client.py        UNUSED (RomM era)
    ├── requirements-core.txt what RetroShelf needs to run: requests, pysdl2, pysdl2-dll, py7zr (Windows)
    ├── requirements.txt      core + pywebview (app.py window) + hidapi (unused so far)
    ├── config.example.json
    └── ui/
        ├── login.html        the general sign-in page (static)
        └── index.html        the app (single file, vanilla JS, ~90 KB)
```

Runtime files (all gitignored), in the launcher folder unless
`RETROSHELF_DATA` points elsewhere:
`config.json`, `controls.json` (+ `controls.v*.backup.json`), `sessions.json`,
`hub-data/hub.json`, `logs/retroshelf.log` (+ `logs/emulators/<name>.log`).
Always in the launcher folder: `emulator-data/` (Dolphin user dir, RetroArch
overrides/remaps), `tools/` (installed emulators), `window-data/` (pywebview).
`server-data/` is from the per-library-accounts era and is unused.
A JSON file that can't be read is renamed `<name>.broken-<date>` and RetroShelf
starts fresh (`store.py`), except `hub.json`: then RetroShelf refuses to start,
so accounts are never written over.

---

## 5. Architecture in detail

### 5.1 One process per computer
`core.Api` holds everything. `web.WebServer` serves it on port **4000**
(config `port`). It listens on 127.0.0.1 only, or on 0.0.0.0 when this
computer runs the hub, hosts a server, or allows remote control
(`Api.wants_network()`); it reopens itself when that changes. `app.py` opens
a pywebview window at `http://127.0.0.1:4000/` (private_mode off so the
cookie persists). `dev_server.py` runs the same thing without a window.

`dev_server.py` flags:
- `--hub` run the account service on this computer (saved as `hub_here`)
- `--setup` terminal setup for a computer with no screen: account service,
  create/sign in account, folder to host (tested)
- `--lan` force listening on the network
- `--debug` log every request including polling

### 5.2 Account service (`hub.py`)
Data in `hub-data/hub.json`:
- `users {uid: {username, salt, pw}}` — PBKDF2-SHA256, 200k rounds, salted.
  Usernames: `^[a-z0-9][a-z0-9_.-]{2,23}$`, lowercased. Passwords ≥ 8.
- `tokens {sha256(token): {user, device, ip, created, last_seen}}` — sign-in
  tokens, stored hashed. Forgotten after 90 days unused (`TOKEN_DAYS`).
- `servers {sid: {name, owner, secret(hash), addresses, shares {uid: {status: pending|accepted}}, last_seen}}`
- `devices {device_id: {user, name, addresses, last_seen}}` — computers
  checking in, for the Playing on menu.
- `tickets {sha256(ticket): {user, server, via: sha256(token)}}` — what game
  servers are shown instead of sign-in tokens (5.3). One server only; dies
  with the sign-in it came from (sign out, password change, expiry).
Open sign-up (reaching the hub = being on Marshall's network/Tailscale is the
gate). 10 wrong passwords per IP per 10 minutes → 429 (the browser's own IP
when the hub runs in the same process; over HTTP the hub sees the computer). Server "online" =
checked in within 150 s. Methods: signup, login, logout, user_for, whoami,
change_password (signs out other devices), claim_server, heartbeat,
remove_server, share, unshare, members, respond (accept/decline),
my_servers (servers owned + accepted shares + pending invites), ticket,
verify (game server asks: who showed me this ticket, may they use me),
device_checkin, device_checkout, devices.

HTTP: `GET /hub/info`, `POST /hub/<action>` with
`signup login logout me password claim heartbeat remove-server share unshare
members respond ticket verify whoami device device-off devices`. Token in
`Authorization: Bearer`. Refused from the internet.

`client.HubClient` calls these over HTTP; `client.LocalHub` calls the same
methods in-process when `hub_here`. Both raise `client.LibraryError(msg, status)`.

### 5.3 Game servers (`server.py`)
`GameServer(server_id, secret, folder, name, port, hub)`:
- scans the folder (`library_scan.scan`, rescans every 30 s)
- checks every visitor's ticket with the hub (`verify`), caching answers
  120 s; access = owner or accepted share. Visitors get the ticket from the
  hub (`/hub/ticket`, `core._ticket`) and never send a game server their
  sign-in token, so a host can't use what it's shown anywhere else.
- heartbeats to the hub every 60 s with its addresses (LAN now; Tailscale
  name/IP added automatically if `tailscale status --json` works)
HTTP: `GET /rs/ping`, `GET /rs/library`, `GET /rs/file/<id>` (supports Range
for resume). Unshared → 403, no/unknown token → 401.

Game ids: `crc32(server_id/folder/filename) & 0x7FFFFFFF`, unique per server.

`Announcer` answers UDP `{"q":"retroshelf-hello"}` on **port 4001** with
`{name, port, hub_here, hub_id, hub}` so other computers find the account
service without typing an address (`client.discover()`).

### 5.4 The app's account model (`core.py`)
`config.json` keys (see `core.DEFAULTS`): `device_name`, `device_id`, `port`,
`hub_here`, `hub_address`, `account {user, token}` (the account signed in on
THIS computer; token is plaintext here — acceptable for dev, keychain later),
`known_users`, `hosting {server_id, secret, folder, name, owner}`,
`current_server`, `remote_enabled` (default true), `install_folder`
(`~/RetroShelf/Games`), `emulators` paths, `sensor_bar`, `hardware_tier`,
`per_game`, `auto_install_tools`, `suggested_folder`, `extra_hosts` (more
names browsers may use, 5.5), `last_libraries` (the account's libraries as
last seen, shown when the hub can't be reached). Old keys (`role`,
`host`, `member`, RomM keys) are dropped on load.

- Signing in **on the computer itself** (from 127.0.0.1) makes that account
  the computer's account (`cfg.account`). Switching accounts signs the old one
  out of the hub and ends its remote sessions.
- Signing in **from a browser on another device** creates that browser's own
  session with its own hub token, kept **in memory only**
  (`Api.browser_tokens`, keyed by the session hash) — never written to
  disk. After a restart those browsers sign in again.
- `list_libraries()` = hub `me` (cached 10 s): servers you own or that were
  shared with you (accepted), plus pending invites, plus `current`.
  `get_library()` = games of the current server: from the local
  GameServer if it's this computer's, else `ServerClient.library()`
  (cached 60 s, one fetch at a time) with `installed` from LocalLibrary and
  `needs` (missing emulators) per console folder. Another computer's game
  list goes through `core.clean_game` (a plain game file name in a known
  console folder) before any name becomes a path, and downloads must land
  inside the install folder. Offline (host or hub off, even after a restart)
  the page shows the games installed from that library: `installed.json`
  keeps each game's description.
- Hosting: `start_hosting(folder, name)` claims a server under the signed-in
  account; `stop_hosting`; `share_library(username)`, `unshare_library(uid)`,
  `get_members()`, `rename_library`.
- Invites: `answer_invite` (current account) and, for any session,
  `account_overview(token)` / `answer_invite_for(token, …)` /
  `change_password_for(token, …)`.
- Each computer checks in with the hub every 60 s (`_checkin_loop`) and at
  sign-in, so it shows up in its account's Playing on menu.
  `list_devices(token)`; `caller_is_me(token)` (hub `whoami`, cached 60 s)
  decides whether another computer may control this one.

### 5.5 Web server and auth (`web.py`)
- Every page request (`/`, `/index.html`, `/login.html`) from this computer,
  LAN or Tailscale gets **login.html** unless the cookie session is valid, then
  **index.html**. The internet gets a 403 page.
- `/api` only takes `application/json`, refuses an `Origin` that isn't the
  page's own address, and refuses `Host` names that aren't this computer's
  (`web.host_allowed`: IPs, dotless names, .local .lan .home.arpa .ts.net, or
  config `extra_hosts`). That stops other websites and DNS rebinding.
- Cookie `rs_session` (HttpOnly, SameSite=Strict, 30 days), stored hashed in
  `sessions.json`. A local session is only valid while its account is still
  the computer's account; a browser session needs its in-memory token, and
  ends once the hub says that token is signed out (checked once a minute).
- `/api/<method>` rules:
  - `PUBLIC` (no session): `auth_state login logout signup find_accounts start_accounts_here`;
    `find_accounts` and `start_accounts_here` only from the computer itself.
    Sign-ins return `_session`, which web.py turns into the cookie (and pulls
    the browser token out into memory).
  - `CHOOSING` (any signed-in session, run with that session's own token):
    `list_devices set_target account_overview answer_my_invite change_my_password`.
  - A **browser session without a target is browsing** (`_browse`):
    list_libraries, choose_library (kept in the session), get_library and
    get_settings run with the browser's own sign-in (`core.browse_*`; games
    come from the local GameServer if it's hosted here, else with a ticket);
    downloads and tool jobs are empty, now_playing is null, anything else is
    409 "Pick a computer to play on". `set_target(None)` goes back to browsing.
  - Session target = this computer (or none, for a local session) → run
    locally. A browser controlling this computer must pass
    `remote_may_use` (same account, remote enabled) and stay inside
    `REMOTE_METHODS`.
  - Session target = another computer → forwarded with
    `client.DeviceClient(addresses, token).call(name, args)`, only
    `REMOTE_METHODS`.
  - **Computer-to-computer control**: a request with `Authorization: Bearer`
    and no cookie is another computer controlling this one; allowed only if
    `caller_is_me(token)` and the method is in `REMOTE_METHODS`.
    `save_settings` can't touch `LOCAL_ONLY_SETTINGS`
    (`installFolder deviceName autoInstallTools`) remotely.
  - A local session may call `LOCAL_METHODS` (REMOTE_METHODS plus controls,
    hosting, remote switch and log calls). Nothing else on `core.Api` is
    reachable, so a new helper method is never an endpoint by accident.
  - `REMOTE_METHODS`: get_library get_settings get_downloads
    get_tool_jobs get_tools now_playing start_download cancel_download
    remove_game launch_game close_game launch_check emulator_for
    launch_problem control_legend tools_needed install_tools dismiss_tool
    save_settings list_libraries choose_library answer_invite.
- **Logging middleware**: every request gets a number and one line:
  `[00042] 192.168.68.122 (lan, marshallrust) POST /api/get_library -> 200 1671B 3ms`.
  Polling calls (`QUIET`) log at DEBUG; repeated identical refusals are
  logged once a minute with a count; slow (>3 s) is a warning; errors log
  the traceback with the request id, which is also returned to the page.
  Timing starts when the request line arrives (not during keep-alive idle).

### 5.6 Logging (`logs.py`)
`logs/retroshelf.log`, rotating 2 MB × 5, also to terminal and an in-memory
buffer for **Copy recent log** in Settings. `redact()` masks Bearer tokens,
`token/password/code` values, and 8-letter codes. Each emulator's
stdout/stderr goes to `logs/emulators/<emulator>.log`, overwritten per launch.
Verified: no passwords or tokens in any log or data file.

---

## 6. UI (`ui/login.html`, `ui/index.html`)

Design: light "console plastic" look, one blue LED accent (`--led #2f8cf0`),
rounded pill controls, per-console theming of the backdrop/cases, focus
rings, works with keyboard and gamepad (D-pad/stick moves, A opens, B back,
Y search). Vanilla JS, no framework: a global `state`, `render*()` functions
using `innerHTML`, `api` = an HTTP proxy that POSTs to `/api/<name>`;
401 sends you back to `/`.

- **login.html**: Sign in / Create account. On a computer that has no
  account service configured it lists services found on the network (UDP)
  or takes an address, and offers "Run accounts on this computer". A browser
  on another device uses the serving computer's account service; if that
  computer isn't set up it says so. Remembered usernames appear as buttons.
- **index.html**:
  - Header: brand, library picker (servers you can use, with owner/offline),
    **Playing on** picker (this computer / your other computers; in a browser
    "Pick a computer to play on" or "No computers on right now"), username
    chip, search, downloads, settings.
  - **Landing page** (`#gate`, `renderGate`): shown when the account has no
    libraries (`state.homeLocal`), on a computer or in a browser. A browser
    with libraries goes straight to the shelf (`state.browsing`, decision 11).
    Panels: Invites (accept/decline, or
    "give people your username"), Host a library (folder + name on a
    computer; explanation in a browser, since hosting needs RetroShelf on the
    machine with the games), Play on a computer (browser: your computers on
    this network), Your libraries.
  - Shelf of game cases with covers (GameTDB for Wii/GC), filters per
    console, "Installed only", invite bar.
  - Game sheet: Play / Download / Install <emulator> to play / Try again;
    while browsing, **Play on <computer>** buttons (`playOn`: picks that
    computer, opens the same library there, reopens the game) and no
    per-game options (they live on each computer);
    per-game options (graphics, Controller for Wii: Auto, Wii Remote,
    Remote + mouse, Gamepad, Keyboard; picture/fullscreen for cartridges),
    controls legend.
  - Now-playing bar with **Close game** (and Force close if a polite close
    fails), shown on the console and on remotes.
  - Settings: Your account (change password, sign out), Host a library
    (share by username, members with Cancel invite/Remove, stop hosting),
    Control from another device (switch), Controllers, Controls summary,
    Emulators (install what's missing, auto-install switch, VC++ note on
    Windows), This PC (graphics tier, install folder), Something not working
    (Copy recent log). When controlling another computer, Settings is a short
    "Remote" panel; a browser that's browsing sees only account settings.

---

## 7. Emulators (`emulators.py`, `tools.py`)

- `PREFERENCE`: wii/ngc → Dolphin; nes/snes/gb/gbc/gba → RetroArch, then Mesen.
  `find_exe`: config path → RetroShelf-installed (`tools/`) → usual install paths.
- **Dolphin**: `-u emulator-data/dolphin -b -e <game>`, `-C GFX.Settings.InternalResolution=1|2|3`,
  `-C GFX.Settings.ShaderCompilationMode=2` (reduce stutter),
  `-C Dolphin.Interface.ConfirmStop=False` (so Close game works).
  `controls.write_dolphin` writes `Config/GCPadNew.ini`, `WiimoteNew.ini`
  and `[Core] SIDevice0-3`, `WiimoteContinuousScanning`,
  `WiimoteControllerInterface` in `Dolphin.ini`.
- **RetroArch**: `-L <core> --appendconfig emulator-data/retroarch/retroshelf-override.cfg <game>`;
  overrides: fullscreen, integer scaling/smooth (Picture Sharp/Smooth),
  `input_exit_emulator = escape`, `config_save_on_exit = false`,
  `input_quit_gamepad_combo = 3` (L1+R1+Start+Select closes the game), plus
  per-player keyboard binds and per-game remap files.
  Cores: mesen_libretro, snes9x_libretro, mgba_libretro (mGBA has its own GBA BIOS stand-in).
- **Mesen**: fallback, `--fullscreen`.
- **Close game**: macOS/Linux SIGTERM, Windows WM_CLOSE to the process's
  windows (ctypes), wait 8 s; Force close = kill. Emulator output goes to the
  emulator log. Dolphin gamepad close combo NOT added (writing Hotkeys.ini
  would wipe Dolphin's other default hotkeys; section name unverified).
- **tools.py**: pinned **Dolphin 2609b** (dl.dolphin-emu.org dmg / x64 7z /
  arm64 7z), **RetroArch 1.22.2** (buildbot.libretro.com stable, Metal dmg /
  Win64 7z), cores from buildbot nightly `latest` zips (osx arm64/x86_64,
  windows x86_64). Installs into `launcher/tools/` (dmg via hdiutil + ditto,
  quarantine removed; 7z via py7zr → `tar` → 7-Zip; zip). Windows: installs
  the Microsoft VC++ x64 runtime for Dolphin (UAC prompt). Install queue runs
  one at a time with progress; game page shows "Install Dolphin to play";
  downloading a game also queues its emulator when auto-install is on.
  Real downloads and the real dmg/7z paths were never tested (no network in
  the build sandbox).

---

## 8. Controls system (v4) — `controls.py`, `devices.py`

Goal (Marshall's words): translate any kind of input accurately without
memorizing controls; bind per console, not per game.

- **Actions** (base layer): confirm, back, extra1, extra2, shoulder_l/r,
  trigger_l/r, pause, select, walk (keyboard half-tilt, `WALK_RANGE = 50%`),
  move_*, camera_*, dpad_*. You bind keys and gamepad positions to actions
  once; every console's buttons are a partition into actions (`CONTROLLERS`,
  asserted by `_check_partition`).
- **Controller-type layers** (`DEVICE_LAYERS`): xbox, nintendo,
  playstation, gamecube, gamecube_adapter (passthrough), generic — decide
  which physical face button is confirm/back so printed letters match.
- **Per-console exceptions** (`overrides`), kept or cleared when applying a
  preset.
- `KEYBOARD_PRESETS`: laptop (WASD + IJKL), retroarch, dolphin.
  `SYSTEM_KEYS`: Esc quit, F1 menu, F2 save state, F4 load state.
- `devices.detect()` uses SDL (pysdl2 + pysdl2-dll) or browser Gamepad API
  ids; classifies by vendor/product (045e Microsoft, 054c Sony, 057e Nintendo,
  2dc8 8BitDo, 057e:0337 GC adapter, 0079:1843/1844 Mayflash);
  `assign_players` gives P1 the keyboard plus first pad, P2–4 pads.
- Migrations from v1–v3 with a backup file; `controls.editing()` with an RLock
  prevents lost writes.
- **Wii** is separate and untouched by layers: `wii_mode` auto | real |
  remote_mouse | gamepad | keyboard, `wii_keyboard` fixed map
  (mouse pointer, Left Click = A, Right Click = B, 1/2, -/=, H home, arrows
  D-pad, Space shake, WASD nunchuk, C/Z).
  - Mac mouse buttons in Dolphin are `Left Click`/`Right Click`; the code
    writes `` `Left Click` | `Click 0` `` to cover old builds. Mac Backspace
    is `Backspace`, not `Delete`. Keyboard device `Quartz/0/Keyboard & Mouse`.
  - **Remote + mouse** (no sensor bar): emulated Wii Remote fed by a real one
    via Dolphin's controller interface (`Bluetooth/0/Wii Remote`: buttons,
    `Accel *`, `Gyro *`, `Nunchuk *`), IR from the mouse
    (`Quartz/0/Keyboard & Mouse:Cursor X+`). Nunchuk stick Y direction
    unverified.
  - Real Wii Remotes don't pair with Apple Silicon Macs over Bluetooth
    (known macOS bug since Monterey; Marshall confirmed his Mac sees it but
    can't connect). A Mayflash DolphinBar is the fix on Mac. Windows VM
    idea was rejected.

---

## 9. Running it (development, all on the MacBook)

```
cd ~/Project_Files/retroShelf/launcher
pip install -r requirements.txt          # in his venv if he uses one
python3 dev_server.py --hub              # account service + app (+ his server once hosting)
```
Then `localhost:4000` → Create account → landing page → Host a library
(folder defaults to `../library/roms`) → share with a username from Settings.
Other devices: `http://192.168.68.118:4000` → sign in → the library's games
(or the landing page to accept an invite) → Play on <computer>. To play on
that device itself, run RetroShelf there and sign in. macOS asks to allow
incoming connections for Python the first time (needed).

Another computer: open the Mac's address in a browser → Download RetroShelf
→ unzip → Start RetroShelf (decision 12). Or by hand: Python 3.10+,
`pip install -r requirements-core.txt`, `python dev_server.py --open`.

Later, Docker: set `RETROSHELF_DATA` to a volume path; one container runs the
hub (`--hub`), one hosts the game server. Not built yet.

---

## 10. Testing approach used so far

The build sandbox had no network and no macOS, so:
- Multiple copies of `launcher/` on different ports (4100 hub/host laptop,
  4200 living room PC, 4300 friend) with separate configs, plus Playwright
  (Node) browsers at 127.0.0.1 and the container's LAN IP to simulate a phone.
- A fake Dolphin shell script (`trap TERM`) to test play/close.
- Fake zip archives served locally to test tools.py.
- Security checks with `requests`: unshared → 403, no token → 401, forged
  tokens/secrets refused, owner-only sharing, other account can't control,
  console-only methods refused remotely, lockout after 10 wrong passwords,
  no secrets in data files or logs.
Every flow listed in sections 5–6 passed in that harness. Real-device items
below did not get tested.

---

## 11. Unverified on real hardware

- Dolphin on Mac: SIGTERM closing cleanly; SDL button names ("Button S",
  "Left Y-"); `SIDevice` values; Remote + mouse names and Nunchuk Y direction.
- RetroArch picking up remap files; core folder names; quit combo.
- tools.py real downloads, hdiutil/ditto, 7z on Windows, VC++ install.
- Windows close path (WM_CLOSE).
- UDP discovery across real Wi-Fi (works on one machine via loopback).
- Two real computers + phone on Marshall's network with the newest code.

---

## 12. Where the last session left off

- Dec 5 session: full review, then fixes. Each bug was reproduced first and
  retested after (two instances, a fake hostile host, fake phones):
  host file names writing outside the Games folder; account tokens sent to
  game servers (now tickets); other websites / DNS rebinding using /api;
  10 wrong passwords through the hub computer locking everyone out (all
  counted as 127.0.0.1); installed games invisible offline after a restart;
  a broken hub.json silently wiping accounts; a broken installed.json
  stopping start-up; failed password changes leaving tokens; Range past the
  end hanging; Cancel blocking the next download; double downloads; page
  polls piling up; browsers staying signed in after their token was revoked;
  stale remote-control text.
- Then: the download (decision 12). Tested: zip contents (no settings,
  sign-ins, accounts, logs, tools, emulator data even with decoys present),
  CRLF .bat, executable .command, fresh copy from the zip connecting to the
  accounts by itself, update.py (up to date / update / settings untouched),
  buttons in Chrome. **Not tested**: the .bat on real Windows (winget,
  SmartScreen), the .command on a real Mac (Gatekeeper), Python 3.9.
- Then: browsers browse (decision 11). Tested in Chrome against two
  instances: no-computer account, account with a computer (Play on, download
  there, back to browsing), and the computer's own page.
- **Every computer must run the new code together**: game servers now refuse
  sign-in tokens and only take tickets.
- Before that: landing page (invites + host), password change from a
  browser (`change_my_password`), invites for browser sessions.
- Marshall's Mac state at that time: hub running there; accounts
  `marshallrust` and `annierust`; server "marshallrust's library" hosted from
  `library/roms`, shared with annierust (pending — the invite wasn't visible
  in her browser before this fix). Devices: his MacBook.
- He was frustrated by how many rounds this took. Be efficient: understand
  the current code before changing it, test, then give a short walkthrough.

## 13. Known gaps / next steps (his priorities first)

1. Docker setup for the hub and his server on the homelab (`RETROSHELF_DATA`
   already exists for volumes).
2. Tailscale for friends outside the house (addresses already include the
   Tailscale name/IP when available; invites/discovery are LAN-only).
3. Save syncing per account (saves are per computer today).
4. A real installer. The download + start files (decision 12) cover most of
   it; still needs Python on the machine (installed by the start file), and
   the window opens in a browser. installer/README.md predates this.
5. Store `cfg.account.token` in the OS keychain instead of config.json.
6. Rate limiting: browsers signing in through a computer whose hub runs
   elsewhere still count as that computer's IP.
7. README.md is stale (RomM era); update when asked.
8. Wii U (Cemu), PS1/PS2/PSP not wired up. Dolphin gamepad close combo.
9. Delete `romm_client.py`, `server/`, `server-data/` only when he says so.
10. Docker will need: an "advertise this address" setting (in a container
    `lan_addresses()` reports the container's own address), host networking
    for UDP discovery, and ideally a small hub-only entry point instead of the
    whole player app.
11. Resume for game downloads (the server supports Range; the downloader
    still starts over).
12. Remote control is on by default and listens on 0.0.0.0, and "lan" means
    any private address, which includes campus Wi-Fi. Kept per decision 6;
    worth reconsidering for friends who only play.
13. Sign updates: update.py trusts whatever `source` serves over plain HTTP.
    Before friends update over the internet, sign the version (Ed25519 key on
    the source, public key in the setup file) or update only over Tailscale.
