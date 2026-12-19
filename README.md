# RetroShelf

A private, Plex-style library for retro games you own. Each person hosts their own "shelf" from their
own computer, invites friends by username, and friends check a game out and play it on their computer.

## CS 2610 final project

The graded part is the web app in [`web/`](web/): React (Vite, React Router), an Express JSON API, and
PostgreSQL through `pg`. The accepted proposal is [`web/PROPOSAL.md`](web/PROPOSAL.md).

- **Live link:** https://marshallrust.tail6de386.ts.net/
- **If the live link doesn't work:** it runs on a server at my house, and I won't have phone or internet
  service when this is probably being graded, so I won't be able to fix it if it goes down.
  [`web/RUN_LOCALLY.md`](web/RUN_LOCALLY.md) has step-by-step instructions for running the same app on
  your own computer, with or without Docker.
- **Demo sign-in:** `demo_member`, password `retroshelf-demo`. You can also create as many accounts as you
  want to try invites between them.
- **More detail:** [`web/README.md`](web/README.md) covers how it works, the API, settings and tests
  (`npm test`, 38 tests).

## The rest of this repo

| Folder | What it is |
|---|---|
| `web/` | The web app (graded). |
| `launcher/` | The Python desktop launcher, the original version of RetroShelf I started before this project. Not part of the graded project. |
| `docs/` | Design notes and the build log (`docs/WEB_APP_PROGRESS.md`). |
| `server/`, `installer/` | Older experiments, kept for reference. |

Game files are never in this repo, and RetroShelf never includes or downloads BIOS files.
