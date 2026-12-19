STATUS (Dec 17): decisions 15 and 16 are built and tested (32 server tests, browser passes). If you are resuming, read docs/WEB_APP_PROGRESS.md: what is left is the real-device checks (the app opening real Dolphin and RetroArch, start files on a real Mac and Windows, Docker, tunnel).

# Handoff prompt (paste this into a new Claude session)

Read CLAUDE.md first (decisions 14 and 15), then web/README.md and
docs/WEB_APP_PROGRESS.md (read the last entries first).

Context: Marshall Rust's CS 2610 final project is the web app in web/ (React +
Express + Postgres), accepted proposal in web/PROPOSAL.md. His real goal is that
it works exactly like Plex: every account can host its own "shelf" from its own
computer (games stay there), invite people by username, and members can use it
over the internet while the host is online. Tailscale comes later; until then
the web server relays downloads. Decision 15 in CLAUDE.md is the design.

Rules: no questions (he is in a proctored test), never commit or push, no
deleting files, keep the Python launcher untouched, plain writing with no em
dashes, tell him exactly what to run and what he should see.

Do this:
1. Open docs/WEB_APP_PROGRESS.md and find the last entry that says what was
   finished. Compare with decision 15 and check which parts exist:
   web/server/migrations/002_*.sql, web/server/src/routes/host.js,
   web/host-agent/retroshelf-host.mjs, tests in web/server/test/host.test.js,
   the Manage page hosting panel, the Download button, the shelf wording.
2. Build what is missing, in that order: migration, server routes, agent,
   tests (a real agent against a real server in the test, with a file bigger
   than one chunk), then the client.
3. Run `npm test` (needs Postgres; `npm run db` starts one, port 5433 if 5432
   is busy, set in web/.env), `npm run build`, and a browser pass.
4. Log each finished piece in docs/WEB_APP_PROGRESS.md as you go.
5. Finish with a walkthrough for Marshall: start the app, host a shelf with the
   agent on his Mac, invite a second account in a private window, check out a
   game there, download it, stop the agent and see the shelf go offline.

Where the Mac copy is: /Users/marshallrust/Project_Files/retroShelf/web.
Dev run: `npm run db`, `npm run migrate`, `npm run server-dev`,
`npm run client-dev`, open http://localhost:5173.
