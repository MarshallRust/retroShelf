# If the live link isn't working: run RetroShelf on your own computer

The live link runs on a server at my house. I won't have phone or internet service around the time
this is probably being graded, so if that server or its connection goes down, I won't be able to fix
it. Everything below runs the exact same app on your computer instead. It takes about five minutes and
needs nothing from my server.

## What you need

- **Node.js 18 or newer** (22 LTS is what I used): https://nodejs.org. Check with `node -v`.
- **The code:** `git clone https://github.com/MarshallRust/retroShelf.git`, or on the GitHub page
  click **Code**, then **Download ZIP**, and unzip it.
- **No database to install.** `npm run db` starts a throwaway PostgreSQL that npm downloads for you
  (Mac, Windows and Linux). If you would rather use Docker, see Option B.

## Option A: npm (no Docker)

These are the four commands from my proposal, plus `npm run db` for the database. Use three
terminal windows, all in the `web` folder.

**Terminal 1, the database.** Leave it running.
```
cd retroShelf/web
npm install
npm run db
```
You should see `Postgres is running on localhost:5432`.

**Terminal 2, the API.** Leave it running.
```
cd retroShelf/web
npm run migrate
npm run server-dev
```
`migrate` should print `Added demo accounts and a demo library`, and the server
`RetroShelf API on http://localhost:4000`.

**Terminal 3, the page.**
```
cd retroShelf/web
npm run client-dev
```
Open **http://localhost:5173**.

**Already running PostgreSQL on port 5432?** Then `npm run db` can't use that port. Make a file called
`.env` in the `web` folder with these two lines, and start again from Terminal 1:
```
DEV_DB_PORT=5433
DATABASE_URL=postgres://postgres:postgres@localhost:5433/retroshelf
```

**One window instead of two for the app:** after Terminal 1, run `npm run migrate`, then
`npm run build`, then `npm start`, and open **http://localhost:4000**.

## Option B: Docker

If you have Docker Desktop (or Docker on Linux):
```
cd retroShelf/web
cp .env.example .env          (on Windows: copy .env.example .env)
docker compose up -d --build
```
Wait about a minute, then open **http://localhost:4000**. `docker compose down` stops it.

## Signing in

| Username | Password | What it has |
|---|---|---|
| `demo_member` | `retroshelf-demo` | Member of "Homebrew Shelf", has play history and a copy of Anguna checked out, hosts "Weekend Co-op". Sees the first-sign-in welcome once. |
| `demo_host` | `retroshelf-demo` | Owns "Homebrew Shelf": Manage, People and the owner dashboard. |

You can also create as many accounts as you like from the sign-in page, which is the easiest way to try
invites, accepting, removing members and the waitlist between two people. (The account I made for you
exists only on my live server, not in a copy on your computer.)

## What works on your computer

Everything in my proposal: accounts, shelves, games with cover art, invites, checkout and the waitlist,
devices and Play requests, play history and the owner dashboard.

Downloading game files and having Play open a game need the RetroShelf app and actual game files. The
repo has no game files on purpose (they're large and usually copyrighted). Those parts are optional and
beyond the proposal, but if you want to try them: on **Devices**, download RetroShelf for your
computer, start it, pick it under **Host from** on a shelf's Manage page, and drop a free homebrew game
into `RetroShelf/My shelf/<console>` (for example `gba`).

## Tests

With `npm run db` running in another window:
```
cd retroShelf/web
npm test
```
It makes its own `retroshelf_test` database and should end with `# pass 38` and `# fail 0`. If you
moved the database to port 5433 above, run
`DATABASE_URL=postgres://postgres:postgres@localhost:5433/retroshelf_test npm test` instead.

## If something goes wrong

- **`npm run db` fails:** use Option B (Docker), or point `DATABASE_URL` in `.env` at any PostgreSQL you
  have, as a user that can create databases. `npm run migrate` creates the `retroshelf` database itself.
- **The page says it can't reach the server:** Terminal 2 (`npm run server-dev`) isn't running, or
  stopped with an error. Its window says why.
- **Port 4000 or 5173 is already in use:** close whatever is using it, then start that terminal again.
