# RetroShelf web app (CS 2610 final project): progress log

Read this first if a session ran out. Newest entries at the bottom.

## What this is
The graded app. It follows the accepted PROPOSAL.md exactly: React SPA (Vite +
React Router) -> Express JSON API -> PostgreSQL (`pg`), cover art with multer,
no substitutions. It lives in `web/` and is separate from the Python launcher
(`launcher/`), which is not graded and is untouched. The web app never stores
or sends game files. Demo data is homebrew and freely distributable games only.

Marshall's ask (Dec 16): work like Plex (accounts, sign-in, account
management, share a library by username, accept/decline), a link he can give
the professor, download links for emulators, and the professor can create his
own library and invite people. No questions, just make it work.

## Layout (all under web/)
- package.json (root, npm workspaces): scripts migrate, client-dev, server-dev, build, start, db
- server/  Express API (src/), migrations/*.sql, scripts/migrate.js
- client/  Vite + React app
- Dockerfile, docker-compose.yml (postgres + app + cloudflared quick tunnel)
- README.md (how to run, how to host, how to test)

## Log
- 2026-12-16: found the accepted proposal text in an earlier chat (stack,
  views, endpoints, tables). Scratch dev copy is in the VM, synced to this
  folder after each stage. Plan: server, migrations + seed, client, Plex-style
  account page, downloads page, Docker + tunnel, tests, README.
- 2026-12-16 (stage 1 done): web/server written and tested. Express app with
  Plex-style accounts (sign up, sign in by username or email, authorized
  devices list, sign out others, change password, change email/username,
  delete account), libraries, invites (accept/decline, owner can remove), games
  with multer covers, checkout/return/waitlist (row-locked transaction), devices,
  launch requests, play history, owner stats, launcher API (device token),
  public /api/downloads. Migration + demo seed. 9 auth tests pass (node --test).
  NOT DONE YET: sharing/checkout tests, React client, Dockerfile/compose, README.
- 2026-12-16 (stage 2): server tests done, 22 pass (auth, sharing, browse,
  covers, checkout race with 10 users on 3 copies, expiry, waitlist promotion,
  play/history, launcher token API). Run them with Postgres up: `npm test`.
  Sync note: the scratch copy lives in the VM; files are copied here with tar
  --overwrite (the shell cannot delete). NEXT: React client, then
  Dockerfile/compose, README, browser test.
- 2026-12-16 (stage 3): React client written and builds (vite build OK):
  Login/Sign up, Home, Invites, Library (search/filter/sort), Game (copies,
  checkout, waitlist, play on device, stop), Manage (add/edit/delete games, cover
  upload, rename, delete library), People (invite/remove/leave), Dashboard,
  Devices, History, Account (profile, password, authorized browsers, delete),
  Downloads (public). NEXT: browser test, Dockerfile/compose/tunnel, README.
- 2026-12-16 (stage 4, DONE): everything below is built and synced to web/.
  * Browser test (headless Chrome, 20 checks) passed: opens on /login, sign up,
    empty state, Downloads links, host a library, add game, invite, unknown
    username message, second account sees invite and accepts, checkout, waitlist,
    return hands the copy to the waitlist, add device (token shown once), Play
    creates a launch request, cancel, history, account page, sign in by email,
    phone-width login.
  * 22 server tests pass. Upload check reads file bytes, not just the type.
    Limits: 10 libraries per user, 500 games per library, 100 people per library,
    10 devices per user, 20 sign-ups/hour/address.
  * Added Dockerfile, docker-compose.yml (db + app + optional cloudflared quick
    or named tunnel), .dockerignore, .env.example, web/README.md, repo
    .gitignore entries, CLAUDE.md decision 14.
  * NOT TESTED: Docker build and compose (no Docker in the build sandbox), the
    Cloudflare tunnel itself, running on the Mac (everything was built and tested
    on Linux), and the real launcher talking to /api/launcher.
  * Marshall still has to: put the accepted PROPOSAL.md in web/ (not changed by
    me), run the Docker steps in web/README.md to get the public link, and
    decide what the professor sees (demo library is homebrew only).
  * Ideas if time: launcher support for /api/launcher (stretch goal in the
    proposal), a named Cloudflare tunnel so the link stops changing.
- 2026-12-16 (stage 5, DONE): accepted proposal received and saved unchanged as
  web/PROPOSAL.md. Audited the build against it line by line.
  * Matches: every endpoint in the proposal exists, all tables and views, game
    fields (title, console, region, year, cover), copies/checkout/waitlist,
    devices + Play on, history with continue playing and hours per game,
    seeded host and member accounts with a homebrew library and play history.
  * Gap fixed: owner dashboard showed only a pending-invite count. It now lists
    who is invited (stats returns pendingInvites). 22/22 tests still pass.
  * Differences worth knowing: the table is `users` (plural). Express also
    serves the built JS/CSS and /covers, since index.html can't work without
    them. Extra routes beyond the proposal: /api/account, /api/downloads,
    /api/launcher, /api/launch-requests.
  * Open question from the proposal (launcher support) is still open: Play on
    only creates a visible launch request until the launcher polls
    /api/launcher/pending.
- 2026-12-16 (stage 6): multer upgraded 1.x -> 2.5 (1.x was flagged deprecated
  with known vulnerabilities; same API). 22/22 tests pass. npm audit still flags
  vite/esbuild (dev server only, not in the Docker image) and react-router 6
  (high). Fixing those means vite 8 and react-router 7, a bigger change; left
  alone until after the walkthrough.
- 2026-12-16 (stage 7): Marshall's Mac already had something on port 5432, so
  `npm run db` failed. dev-db.js now reads DEV_DB_PORT (and loads web/.env).
  His web/.env sets DEV_DB_PORT=5433 and DATABASE_URL on 5433 (gitignored).
  Tested on Linux: dev db starts on 5433, migrate finds it via .env.
  Delete web/.env before the Docker run (or it is just overwritten by cp .env.example .env).
- 2026-12-16 (stage 8): BUG found by Marshall on first run: sign in and sign up
  both showed "Requests from other sites are not allowed." Cause: in dev, the
  Vite proxy (5173 -> 4000) changed Host, so the same-origin check failed. Never
  seen in my tests because they ran against the built app on one port. Fix:
  vite.config.js adds x-forwarded-host from the browser's Host in the proxy.
  Verified on Linux through the real Vite proxy: own origin passes, another site
  still 403. The one-port production run (npm run build, npm start / Docker) was
  never affected.
- 2026-12-16 (stage 8): added `npm run import-library -- <username> [folder]
  [library name]` (server/scripts/import-library.js). Builds a library from
  library/roms, titles only. Tested on his 5 games; safe to run twice.
- 2026-12-16 (stage 9, PLAN SAVED, building): Marshall says the web app must work
  exactly like Plex: each account hosts its own shelf from its own computer,
  invites people, shelf is online while that computer is. Not just a list. Plan
  and design are in CLAUDE.md decision 15. A new session can resume from
  docs/HANDOFF_PROMPT.md. Status checklist (update as done):
  [x] migration 002  [x] server host routes + download  [x] host agent
  [x] host tests (5 pass, incl. 3.5 MB in 4 chunks byte-exact)  [x] client panel/pill/download button  [x] shelf wording (visible text + server messages)
  [ ] README section  [x] Docker copies host-agent  [x] Downloads page lists the host program  [ ] walkthrough
- 2026-12-16 (stage 9, code done): host agent + relay + client built. 27/27 server
  tests pass (5 new in server/test/host.test.js: byte-exact multi-chunk download,
  member/owner/stranger rules, offline after stop, hostile names, vanished file).
  Still to do: browser pass of the host flow, README section, final walkthrough.
- 2026-12-17 (stage 9, DONE): shelf hosting finished.
  * Browser test (headless Chrome, /home/claude/e2e-host.mjs): host makes a shelf,
    gets the command from Manage, runs the real host program with it, shelf shows
    Online, guest accepts invite, download locked until checkout, then a 70 MB
    file (3 chunks) downloads byte for byte with the right file name, and the
    shelf goes offline when the host program stops. 14 checks pass.
  * Also tested through the Vite dev proxy (port 5173): 40 MB in 16 MB chunks, identical.
  * 27/27 server tests pass.
  * Found and fixed: the server now applies pending migrations at start, so a
    database made before migration 002 does not break shelf creation.
  * README has a "Host your own shelf" section. Dockerfile copies host-agent.
  * NOT TESTED: the host program on Windows, through a real Cloudflare Tunnel
    (100 MB request cap is why chunks are 32 MB), on a second real computer, and
    Docker. No resume for interrupted downloads. Direct (Tailscale) downloads are
    not built; the relay stands in for them.
- 2026-12-17 (stage 10, DONE): hosting without the terminal, and a demo shelf that is always on.
  * Host kit: Manage has "Download for Mac / Windows". POST /api/libraries/:id/host-kit (owner only) makes
    a zip on the fly (server/src/zip.js, server/src/hostkit.js): the host program, retroshelf-host.json
    (site address, shelf, a fresh device token), a start file, README, and empty Games/<console> folders.
    Migration 003 adds devices.kit_library_id; a new kit deletes the old kit's device, so its token stops.
  * Start files in host-agent/: start-mac.command (executable in the zip), start-windows.bat (CRLF) plus
    get-node.ps1. If Node 18+ is missing they download the official Node v22.12.0 from nodejs.org into the
    kit folder and check its SHA-256. The host program reads retroshelf-host.json next to itself, rescans
    every minute, handles a closed window (SIGHUP), and quits when its token is switched off.
  * Help pages /host-kit/mac and /host-kit/windows (public): the "I promise this isn't malware" note, the
    Gatekeeper (Open Anyway in Privacy & Security) and SmartScreen (More info, Run anyway) steps, fixes.
  * Demo host: server/scripts/demo-host.js, `npm run demo-host`, docker compose profile "demo". Keeps
    demo_host's Homebrew Shelf online from web/demo-games (homebrew only, gitignored).
  * Sync now matches files to hand-added games ignoring case and punctuation ("Super Tilt Bro." works).
  * 30/30 server tests (3 new in hostkit.test.js, one runs the unzipped kit as a real process).
    Browser pass, 15 checks: demo member downloads from the demo shelf, new account downloads the Mac kit,
    help pages and tabs, the unzipped kit puts the shelf online with no typing.
  * NOT TESTED: the start files on a real Mac and real Windows (Gatekeeper, SmartScreen, the Node
    download itself; nodejs.org is blocked in the build sandbox), Docker, the Cloudflare tunnel.
- 2026-12-17 (stage 11, DONE): one RetroShelf app per computer that plays and hosts. Replaces stage 10's
  per-shelf host kit (its files are in retroShelf/_to_delete: 003_host_kit.sql, hostkit.js,
  hostkit.test.js, HostKitHelp.jsx; delete that folder when you like).
  * Migration 003_app.sql: devices.has_app, app_info, app_seen_at; launch_requests 'downloading',
    progress, message; one shelf per host computer (unique index).
  * Devices "Add this computer" downloads the app kit (POST /api/devices/kit); "Download again"
    (POST /api/devices/:id/kit) rotates the key. Devices shows Connected, emulators found, hosted shelf.
  * Manage "Host from" picks one of your app computers (PATCH hostDeviceId). The app hosts its
    "My shelf" folder for it. Older terminal hosts can't take over an app-hosted shelf.
  * Play: the app polls /api/launcher/pending every 3 s, downloads through the relay into
    Downloaded/<console> (or uses My shelf for the owner's own hosted shelf), finds Dolphin or
    RetroArch + core, opens the game, reports downloading %, started, done or failed with a reason.
    Play time starts when the game opens; a failed launch counts 0 s. The game page follows along
    every 2 s and warns before Play if the emulator or core is missing.
  * Setup pages /setup/mac and /setup/windows (old /host-kit links redirect) with the not-malware note
    and an emulator step. Downloads page now points at Devices instead of the Python launcher.
  * Fixed on the way: Manage and the shelf page did not refresh while waiting for the host; Manage
    polling no longer overwrites the name field while typing.
  * 32/32 server tests (app.test.js runs two real app instances, a stand-in RetroArch, a byte-exact
    download). Browser pass, 15 checks, with two accounts and two running apps.
  * NOT TESTED: real Dolphin and RetroArch launching (paths and arguments come from launcher/emulators.py),
    the start files on a real Mac and Windows, Docker, the tunnel.
  * Dec 18: first Docker run on the Linux box. Fixed: build step skipped Rollup's Linux binary (npm ci -w client);
    demo-host borrowed the app health check (disabled); a host program that could not reach the server at
    start crashed on an unhandled rejection (finished now resolves to the error). 33/33 tests.
  * Dec 18: live on the Linux desktop (Docker, compose profile demo) behind Tailscale Funnel. web/deploy.sh
    pushes changes from the Mac. Rules for changing the live site: CLAUDE.md decision 18.
- 2026-12-18 (stage 12, DONE, not deployed yet): Marshall's change list.
  * Welcome: migration 005 adds users.welcome_done (default false). Any way out of the welcome (Create shelf,
    Go to my home page, Open <shelf>, Skip) sets it; after that /welcome redirects home unless opened with
    ?tour=1 from "Take the tour again" (Home's Getting started panel and Account).
  * Emulators: new page /emulators (Mac and Windows tabs): where to download Dolphin and RetroArch, where to
    put them, the exact Core Downloader names (Mesen, Snes9x - Current, mGBA), where RetroShelf looks, how
    to check on Devices. Linked from Setup, Downloads, Devices and the game page. The app rechecks emulators
    every 15 s (was 60), finds Steam RetroArch on Windows, and logs when what it finds changes. Devices shows
    which consoles each computer can play and refreshes every 10 s.
  * Hosting: the app watches My shelf (fs.watch, recursive) and shares a new game a few seconds after it
    stops changing (SETTLE_MS 4 s, so half-copied files are never offered); the 60 s rescan stays as a
    safety net. Manage can download the app already set to host the shelf (POST /api/devices/kit with
    hostShelf); the app opens its My shelf folder when hosting starts empty. Library and Manage refresh
    every 10 s.
  * Manage: Edit opens the form under that game instead of scrolling to the top.
  * Phones: below 820 px a slim top bar with a Menu button replaces the sidebar; below 640 px tables
    become one card per row (Layout copies header text to data-label), no page scrolls sideways, smaller
    cover on the game page; phones count as "other" (not Mac); Devices tells phone users to use the computer.
  * 38/38 server tests (new: welcome flag, folder watch + settle, kit with hostShelf). Browser pass 17
    checks desktop + iPhone size.
  * Apps people already downloaded need "Download again" to get folder watching and the faster emulator check.
  * Dec 18 late: the RetroShelf card on Downloads and the "Set up on" links only opened instructions and never
    downloaded anything. New components/GetApp.jsx is the one download control (sign in first, name the
    computer, Download RetroShelf for Mac/Windows): on Downloads, at the top of /setup/mac and /setup/windows,
    on Devices, and on Manage (with hostShelf). Browser-checked signed out and signed in.
  * Dec 18 late: repo made ready to push. .gitignore now covers **/node_modules/ (Vite cache) and _to_delete/.
    New web/RUN_LOCALLY.md (no service when grading, so run it yourself; npm or Docker), linked from the new
    root README.md and web/README.md. Checked on a clean copy of exactly the git-tracked files: install, db,
    migrate, build, start and 38/38 tests.
