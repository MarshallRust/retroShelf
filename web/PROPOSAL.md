

Page
1
of 3
# RetroShelf: Final Project Proposal
**CS 2610 · Marshall Rust · Solo · Hosted (zip file as backup)**
## Project Overview
My Wii U is close to dying, and I want the games I paid for to stay playable. On my
own time I've been building RetroShelf, a Plex-style library for the retro games I
own (Wii, Wii U, GameCube, NES, SNES, and others). A desktop launcher I wrote in
Python downloads a game to whatever computer you're on and opens it in the right
emulator.
What's missing is the part everyone sees first: accounts, the library itself, and
sharing it with family and friends. This project builds that part as a web app. The
emulators, downloads, and controller support stay in my separate launcher and are
not part of this project. The web app never stores or sends game files. It only
manages the library, the people in it, and who is playing what.
## Features
**Core**
- Accounts: anyone can sign up, and the app opens to the login page
- Libraries: any user can create one and add games (title, console, region, year,
cover art)
- Sharing: invite people by username, and they accept or decline. Owners can remove
members
- Browse: search, filter by console, and sort every library you belong to, with a
page for each game
- Copies and checkout: the owner sets how many copies of a game they own. Playing
checks a copy out to you, and when every copy is out you join a waitlist
- Devices: register your computers, then pick "Play on (computer)" to send a launch
request to that computer
- Play history: a "continue playing" row and hours played per game
- Owner dashboard: who's playing what, most played games, and pending invites
**Stretch**
- Connect my Python launcher to this API so launch requests actually start games
- Save file sync so your progress follows you between computers
- Automatic cover art and game info from an online game database
- Ratings and personal collections
**Scope:** Everything risky about RetroShelf (emulators, large downloads, Wiimotes)
stays out of this project. What's left is accounts, sharing with permissions,
checkout logic, and history, which is a good size for one person and leans heavily
on the database.
## Target Audience
People who own a collection of retro games and want to share it with family and
friends, and the people they invite. Hosts use it to manage their library and see
who's playing. Members use it to find a game and play it on their own computer. My
own library will be the first one.
## Team
Solo: Marshall Rust. I'm doing the design, front end, back end, database, and
hosting.
## Technical Requirements
**Stack:** A React SPA (Vite and React Router, no full page reloads) that calls an
Express API returning only JSON, backed by PostgreSQL through `pg`. Express serves
the built `index.html` and nothing else. Cover art is uploaded with multer. No
substitutions. I'm building on the polling app's structure: migrations, models,
controllers, and protected routes.
**Views:** Login/Sign Up, Home, Library (browse and search), Game Detail (copies,
checkout, waitlist, play), Manage Library, Members and Invites, Devices, History,
Owner Dashboard.
**Endpoints:**
- `POST /api/auth/signup`, `/login`, `/logout`, `GET /api/auth/me`
- `GET/POST /api/libraries`, `GET/PATCH /api/libraries/:id`, `GET
/api/libraries/:id/stats`
- `GET/POST /api/libraries/:id/games`, `GET/PATCH/DELETE /api/games/:id`
- `POST /api/libraries/:id/invites`, `GET /api/invites`, `PATCH /api/invites/:id`,
`DELETE /api/libraries/:id/members/:userId`
- `POST /api/games/:id/checkout`, `POST /api/loans/:id/return`, `POST/DELETE
/api/games/:id/waitlist`
- `GET/POST /api/devices`, `POST /api/games/:id/play`, `GET /api/history`
**Tables:** A `user` owns `libraries` and joins others through `memberships`
(invited or accepted). A library has many `games`, and each game belongs to a
`console`. A game has many `loans` and `waitlist` entries. A user has many
`devices`. `launch_requests` link a game to a device, and `play_sessions` record
who played what, on which device, and for how long.
**Why the database matters:** Every page is a permission check that joins through
memberships, so you only see libraries you've accepted. Checkout has to count open
loans inside a transaction so two people can't grab the last copy at the same time.
Waitlist order, "continue playing," hours played, and the owner dashboard are all
joins and aggregates.
## AI Use
I'll use Claude Code, which I'm already using on the launcher. I'll hand it setup,
migrations, endpoints, React components, styling, and deployment config. I'll write
the permission and checkout rules in plain English myself and have Claude Code
implement them, with tests.
To check its work, I'll read every diff, hit each endpoint with curl (including as
a non-member and as a member trying owner actions), try checking out the last copy
from two accounts at once, and run the queries in `psql` myself. I'll commit after
each working feature.
**What I need to learn:** SQL joins and `GROUP BY` (I know basic queries, but not
joins), transactions and row locking in Postgres, session auth in Express, and
deploying with Docker.
**Risks and open questions:**
- Game files and copyright. The web app never touches game files, and the demo data
only uses homebrew and freely distributable games.
- The fun parts of RetroShelf live in the launcher, so I'll have to keep myself
from working on it before the web app is done.
- Without the launcher, "Play on (computer)" can only create a launch request that
you can see. Is that enough for grading, or should launcher support move to core?
## Submission
Hosted: I'll run it in Docker on my home server and expose it with Cloudflare
Tunnel, so you get a public HTTPS link plus a link to the GitHub repo. If hosting
isn't working by the deadline, I'll submit a zip file instead. It runs with `npm
install`, `npm run migrate`, `npm run client-dev`, and `npm run server-dev`. Either
way, the migration seeds a host account and a member account with a library of
homebrew games and some play history.
