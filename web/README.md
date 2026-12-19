# RetroShelf web app

A Plex-style library for retro games, as a web app. People sign up, host a library of games they own, invite others by username, and the others check a game out and send it to their own computer to play. The app manages the library and the people in it. It never stores or sends game files.

Stack: React (Vite, React Router) on top of an Express JSON API on top of PostgreSQL (`pg`). Cover art uploads use multer. This is the CS 2610 final project. The Python launcher in `../launcher` is a separate program and is not part of this app.

## Run it

You need Node 18 or newer and a Postgres server.

```
npm install
npm run migrate        # creates the database if needed, applies migrations, adds demo data
npm run server-dev     # API on http://localhost:4000
npm run client-dev     # app on http://localhost:5173  (open this one)
```

Run `server-dev` and `client-dev` in two terminals.

**No Postgres installed?** Run `npm run db` in its own terminal first. It starts a throwaway Postgres on localhost:5432 (user `postgres`, password `postgres`, data in `server/.dev-db`), which is what the app uses by default. Then run the three commands above in other terminals.

**Different Postgres settings?** Copy `.env.example` to `.env` and set `DATABASE_URL=postgres://user:password@host:5432/dbname`. The database is created for you if the server is reachable and the name is new.

**One port instead of two:** `npm run build` then `npm start`. Express serves the built app and the API together on http://localhost:4000.

### Demo accounts

`npm run migrate` adds two accounts, both with the password `retroshelf-demo`:

| Account | What it has |
|---|---|
| `demo_host` | Hosts "Homebrew Shelf" (homebrew games, one copy of Anguna checked out, play history). Has an invite waiting from demo_member. |
| `demo_member` | Member of Homebrew Shelf, hosts "Weekend Co-op", is playing Anguna. |

Sign in as `demo_host`, open Anguna, and join the waitlist to see the copy rules. Or create your own account and host your own library. Set `SEED_DEMO=false` to skip the demo data.

## First sign-in and invite links (like Plex)

**Invite someone who has no account yet.** On a shelf's **People** page, type their email instead of a username. Plex ties an invite to an email address and waits for an account with that email, and so does RetroShelf. RetroShelf doesn't send email, so you get a link (`/join/...`) to send them yourself, the same as the link on the last screen of Plex's share dialog. The People page lists these as "Invite link sent", with **Copy link** and **Cancel invite**.

What the person sees when they open the link:

1. A page saying who shared which shelf with them, with **Create an account** and **I already have an account**.
2. The sign-up form, with their email already filled in.
3. Back on the invite, signed in: **Accept and open the shelf** or **Decline**.

The invite also finds them without the link: signing up with that email, or adding it on the Account page later, puts it in their Invites. One difference from Plex on purpose: the link works for whoever opens it, even if they signed up with a different email. That mismatch is the most common Plex invite complaint. Once someone uses a link, nobody else can.

**The welcome.** A new account sees a short welcome once, like Plex's first-run screens, before anything else. It has four steps, and every one can be skipped:

1. What shelves, sharing and playing are.
2. Shelves shared with you. Pending invites can be accepted right there.
3. How playing works: copies, checkout and the waitlist, Download vs Play, which emulator each console needs. It links the Mac or Windows setup page that matches the computer. On a phone it says playing happens on a computer.
4. Host your own shelf (optional), with the create form.

It ends on the first shared shelf, or Home if there isn't one. After that, Home shows a **Getting started** list (accept a shelf, check out a game, add your computer, host a shelf, invite someone) that ticks itself off as you go and can be hidden. **Show the welcome again** is on Account and on that list. `demo_host` skips the welcome. `demo_member` sees it on its first sign-in.

## For grading

**If the live link doesn't load:** it runs on a server at my house, and I won't have service when this is probably
being graded, so I can't fix it if it goes down. [RUN_LOCALLY.md](RUN_LOCALLY.md) runs the same app on your own
computer in about five minutes.

The hosted link is the Tailscale Funnel address (`https://<computer>.<tailnet>.ts.net`). There are two ways in:

- **The invite link** Marshall sends. It makes an account and adds the always-online "Homebrew Shelf", which has real homebrew files to download.
- **`demo_member`**, password `retroshelf-demo`, which already belongs to Homebrew Shelf and hosts "Weekend Co-op".

After the welcome, the Getting started list on Home walks the proposal's features: sharing and invites, checkout and the waitlist (Anguna has one copy, already out), devices and Play, hosting a shelf with cover art, and inviting people. The owner dashboard is on any shelf you host.

Beyond the proposal: shelf hosting with the download relay, the RetroShelf app that opens games in Dolphin or RetroArch, invite links and the welcome. The users table is called `users` because `user` is a reserved word in Postgres.

## The RetroShelf app: play and host (like Plex)

Each computer you use runs the RetroShelf app. It does two things while its window is open: when you press **Play** on a game and pick that computer, it downloads the game (if it is not there yet) and opens it in the right emulator; and if you picked that computer on a shelf's Manage page, it hosts that shelf, sharing the games in its **My shelf** folder. Games stay on the host's computer.

1. **Devices**, "Add this computer": type a name, click **Download for Mac** or **Download for Windows**. You get `RetroShelf (Mac).zip` or `(Windows).zip`, and the site opens `/setup/mac` or `/setup/windows`, which walks through unzipping, the first-run warning (the start files are not signed) and getting the emulators.
2. Unzip it and double-click **Start RetroShelf**. The first time, it downloads Node from nodejs.org into its own folder (no installer, no admin). Leave the window open. Devices shows the computer as **Connected** and lists the emulators it found.
3. To play: on a game's page pick "Play on <computer>" and press **Play**. The page follows along (sending, downloading with a percent, playing). Close the emulator when you are done; the play time is saved by itself.
4. To host: on the shelf's **Manage** page, set **Host from** to that computer, and put games in `RetroShelf/My shelf/<console>` on it (`wii`, `ngc`, `nes`, `snes`, `gb`, `gbc`, `gba`). They show up within a minute. One computer hosts one shelf. Invite people from **People**.

The kit holds the program, `retroshelf.json` (this site's address, the computer and its key), a start file (`.command` for Mac, `.bat` plus `get-node.ps1` for Windows), a README, and the folders `Downloaded`, `My shelf` and `Emulators`. **Download again** on Devices gives a fresh copy and switches the old key off.

Emulators: the app looks for Dolphin and RetroArch where they normally install (Applications on a Mac; `C:\RetroArch-Win64`, Program Files, or the kit's `Emulators` folder on Windows) and for the Mesen, Snes9x and mGBA cores in RetroArch's cores folder. If one is missing, the game page says what to install before you press Play. It does not install emulators itself, and controls are whatever Dolphin and RetroArch already have.

Without the app (Linux): open "Host from a terminal instead" on the Manage panel, download `host-agent/retroshelf-host.mjs`, and paste the command it gives you.

How a download works: the member checks out a copy (the owner needs none). The web server asks the host's app for the file and passes it along in chunks of up to 32 MB, to the member's RetroShelf app (Play) or browser (Download button). Nothing is stored on the server. Cloudflare limits one request to 100 MB, which is why the file is sent in chunks. There is no resume, and at most 3 downloads run per shelf at once.

This relay is what stands in for Tailscale until that can be tested. The accepted proposal says the web app never stores or sends game files. The relay sends them through but stores nothing, so keep any shared demo to homebrew and freely distributable games. Opening games on a computer is the proposal's stretch goal ("launch requests actually start games"), done by this small app instead of the Python launcher.

To list games you already have without running the app, `npm run import-library -- yourusername ../library/roms` makes a shelf from a folder (titles only).

### The always-online demo shelf (for grading)

`demo_host`'s "Homebrew Shelf" can stay online without anyone's laptop: `npm run demo-host` (next to `npm run server-dev`) or the `demo` profile in Docker runs the host program against `web/demo-games`. Put free homebrew files there first (see `demo-games/README.txt`). Nothing in that folder goes into git.

## Put it on the internet (Docker and Cloudflare Tunnel)

This is how the hosted link works. It needs Docker Desktop and nothing else. No router changes.

```
cp .env.example .env          # then set DB_PASSWORD
docker compose --profile quick --profile demo up -d --build
docker compose logs tunnel-quick | grep trycloudflare
```

The last command prints a link like `https://something-random.trycloudflare.com`. That link is the app. Hand it out. It changes every time the tunnel container restarts, so for a fixed link make a named tunnel in the Cloudflare dashboard (Zero Trust, Networks, Tunnels), point its public hostname at `http://app:4000`, put its token in `.env` as `TUNNEL_TOKEN`, and start it with `docker compose --profile named up -d --build`.

Without Docker: run `npm run build`, `npm start`, and in another terminal `cloudflared tunnel --url http://localhost:4000` (`brew install cloudflared` on a Mac). Keep the Mac awake while people use it (`caffeinate -i`).

Things to know:
- Anyone with the link can create an account. Sign-ups are limited to 20 per hour per address, and 10 wrong passwords lock that username and address out for 10 minutes.
- Sign-in cookies are marked Secure automatically when the page is loaded over https.
- Uploaded covers live in the `uploads` volume. The database lives in the `dbdata` volume. Back both up if you care about them.
- Update: `git pull`, then `docker compose up -d --build`. Migrations run on start.

## How it works

**Accounts** (modelled on plex.tv). Sign up with a username and password, and an optional email. Sign in with either. The app opens on the sign-in page when you are signed out. The Account page changes your username, email and password, lists every browser you are signed in on (sign any of them out, or all the others), and deletes the account. Changing your password signs out your other browsers.

**Libraries and sharing.** Anyone can host a library. The owner invites people by username or email. The invited person sees the invite on their home page and in the sidebar, and accepts or declines. Until they accept they cannot see anything in the library. The owner can remove people or cancel invites. Members can leave. Asking for a library you are not in returns 404, so the app never confirms it exists.

**Copies and checkout.** The owner says how many copies of each game they own. Checking out takes one. When all copies are out you join a waitlist, and when a copy comes back (returned, or after 24 hours) the first person in line gets it automatically. Two people asking for the last copy at the same moment are handled by locking the game's row inside a transaction, so only one wins. `server/test/checkout.test.js` does this with 10 people and 3 copies.

**Devices and play.** Add the computers you play on. On a game's page, pick one and press Play. That checks a copy out to you, creates a launch request for that computer, and starts a play session. The RetroShelf launcher on that computer can pick the request up with the device token (`GET /api/launcher/pending`, `POST /api/launcher/requests/:id`). Until the launcher connects, the request just waits, and you press "I'm done" to stop the clock.

**History.** "Continue playing", hours per game, and who is playing now. Owners also get a dashboard: people, pending invites, who is playing what, copies out, most played, waitlists.

**Downloads.** A public page (no account needed) linking the RetroShelf launcher and each emulator's own download page: Dolphin, RetroArch, Mesen, and the ones planned. No emulators, games or BIOS files are hosted here.

## Tests

```
npm run db        # in another terminal, if you have no Postgres
npm test          # 35 tests against a separate database called retroshelf_test
```

They cover sign-up and sign-in, throttling, other-site request blocking, password and session handling, sharing and every permission check, browsing, cover uploads, the checkout race, waitlist and expiry, play and history, the launcher API, hosting and the relay (a real host program, byte-exact downloads), the RetroShelf app (the kit and its key, Host from rules, and a full Play: download from the hosting computer, open a stand-in emulator with the right core, report done), and the first sign-in (the welcome shows once, email invites wait for the right account, invite links accept, decline, cancel and can't be reused).

## Settings (environment variables)

| Name | Default | What it does |
|---|---|---|
| `DATABASE_URL` | `postgres://postgres:postgres@localhost:5432/retroshelf` | Postgres connection |
| `PORT` | `4000` | API port |
| `SEED_DEMO` | `true` | Add demo accounts when the database has no users |
| `UPLOAD_DIR` | `./uploads` | Where cover art is stored |
| `LOAN_HOURS` | `24` | How long a checked-out copy lasts |
| `MAX_SESSION_HOURS` | `4` | A play session nobody stopped counts as 0 seconds after this |
| `SESSION_DAYS` | `30` | How long a sign-in lasts without use |
| `TRUST_PROXY` | `1` | Proxies in front of the app (Cloudflare, nginx). Set `0` with none. |
| `SIGNUPS_PER_HOUR` | `20` | New accounts per address per hour |
| `LAUNCHER_URL` | the GitHub repo | Target of "Get RetroShelf" on the Downloads page |
| `PUBLIC_URL` | the address the browser used | The site's public address (for example the ts.net link). Used in app kits and invite links, so they work even when made from `http://localhost:4000`. |

## API

All JSON. Signed-in routes use the `rs_sid` cookie.

- Auth: `POST /api/auth/signup`, `/login`, `/logout`, `GET /api/auth/me`
- Account: `PATCH /api/account`, `POST /api/account/password`, `GET /api/account/sessions`, `DELETE /api/account/sessions/:id`, `POST /api/account/sessions/sign-out-others`, `DELETE /api/account`
- Libraries: `GET/POST /api/libraries`, `GET/PATCH/DELETE /api/libraries/:id`, `PATCH /api/libraries/:id` takes `hostDeviceId`, `GET /api/libraries/:id/stats`, `GET /api/libraries/:id/members`
- Games: `GET/POST /api/libraries/:id/games`, `GET/PATCH/DELETE /api/games/:id`
- Invites: `POST /api/libraries/:id/invites` (a username, or an email with no account: returns `link`), `GET /api/invites`, `PATCH /api/invites/:id`, `DELETE /api/libraries/:id/members/:userId`, `DELETE /api/libraries/:id/email-invites/:inviteId`
- Invite links: `GET /api/join/:token` (public), `POST /api/join/:token` with `action` accept or decline
- Welcome: `GET /api/welcome` (what the account has done so far), `POST /api/welcome/done`
- Checkout: `POST /api/games/:id/checkout`, `POST /api/loans/:id/return`, `POST/DELETE /api/games/:id/waitlist`
- Play: `GET/POST /api/devices`, `POST /api/devices/kit` and `/api/devices/:id/kit` (the app zip), `PATCH/DELETE /api/devices/:id`, `POST /api/games/:id/play`, `GET /api/launch-requests`, `POST /api/launch-requests/:id/stop`, `GET /api/history`
- The app (Bearer device token): `POST /api/launcher/hello`, `GET /api/launcher/pending`, `POST /api/launcher/requests/:id`, `GET /api/launcher/requests/:id/file`; hosting: `/api/host/*`
- Public: `GET /api/downloads`, `GET /api/consoles`, `GET /api/health`

## Layout

```
server/src/        app.js, auth.js, access.js (permission checks), loans.js (checkout and waitlist), routes/
server/migrations/ SQL, applied in order
server/scripts/    migrate.js, seed.js, dev-db.js
server/test/       node:test suites
client/src/        React app: pages/, components/, api.js, auth.jsx
```

Tables: `users`, `auth_sessions`, `consoles`, `libraries`, `memberships`, `email_invites`, `games`, `loans`, `waitlist`, `devices`, `launch_requests`, `play_sessions`.
