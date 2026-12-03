# TV Tracker

A public website where anyone can sign in with Google and track the TV series they watch.
The database has two halves:

- **Anime**: animation made in Japan
- **TV Shows**: everything else

Series only. Movies never go into the database.

**Status: step 1 of the build, the basic structure.** The five tabs, the Worker and the database
schema exist, but nothing is functional yet (no sign-in, no search, no data).

## Requirements

- Node.js **22.12 or newer** (Wrangler needs it). Check with `node -v`.
- A free Cloudflare account and a GitHub account (only needed when you deploy, not for local work).

## Run it locally

From the project root:

```bash
npm run install:all        # installs web/ and worker/ dependencies
npm run db:migrate:local   # creates the local D1 database (once, and after each new migration)
npm run dev:worker         # terminal 1: API on http://localhost:8787
npm run dev:web            # terminal 2: site on http://localhost:5173
```

In VS Code you can start both with **Terminal > Run Task > dev: both**, and run both builds with
**Terminal > Run Build Task** (`build: all`).

When it works, the site's footer says **API connected** (green dot). That means the browser reached
the Worker and the Worker reached D1.

## Checking a build

```bash
npm run build          # web: type-check + vite build   |   worker: type-check + wrangler dry run
```

If you change `worker/wrangler.jsonc` (bindings or vars), re-run `npm --prefix worker run types` so
`worker/worker-configuration.d.ts` stays in sync. Don't edit that file by hand.

## Project layout

```
tv-tracker/
├── package.json              root scripts that call into web/ and worker/
├── .vscode/                  editor settings and tasks
├── web/                      the website (React + Vite + TypeScript) -> GitHub Pages
│   ├── .env.development      VITE_API_URL for `npm run dev`
│   ├── .env.production       VITE_API_URL for `npm run build` (placeholder until you deploy)
│   └── src/
│       ├── main.tsx          entry point, wraps the app in HashRouter
│       ├── App.tsx           the route table
│       ├── components/
│       │   ├── Layout.tsx    header + the 5 tabs + footer   (edit the tab list here)
│       │   ├── LibraryView.tsx   shared by the Anime and TV Shows tabs
│       │   ├── ApiStatus.tsx     footer "API connected" indicator
│       │   └── PageHeader.tsx
│       ├── pages/            one file per tab: Profile, SearchImport, Anime, TvShows, Stats
│       └── lib/
│           ├── api.ts        fetch helper for talking to the Worker
│           ├── config.ts     reads VITE_API_URL
│           └── types.ts      ShowKind, WatchStatus
└── worker/                   the backend (Cloudflare Worker + D1)
    ├── wrangler.jsonc        Worker config, D1 binding, allowed origins (CORS)
    ├── migrations/
    │   └── 0001_init.sql     draft schema: users, shows, show_external_ids, library_entries
    └── src/
        ├── index.ts          router, CORS, error handling
        ├── http.ts           json() and CORS helpers
        ├── classify.ts       the anime-vs-tv rule (animation AND made in Japan)
        └── routes/
            ├── health.ts     GET /api/health (implemented)
            └── planned.ts    the rest of the API, answering 501 until built
```

## Decisions I made (change any of them)

- **React + Vite + TypeScript** for the site. You didn't name a framework; this is the most common choice
  for a static site on GitHub Pages.
- **HashRouter**, so URLs look like `/#/anime`. GitHub Pages can't redirect unknown paths to `index.html`,
  so normal URLs would break on refresh.
- **No framework in the Worker.** A small route table in `src/index.ts` is enough for now.
- **Two separate installs** (`web/` and `worker/` each have their own `node_modules`), no npm workspaces.
- **Bearer tokens, not cookies, for login** (planned for step 2). The site (`github.io`) and the API
  (`workers.dev`) are different sites, and browsers increasingly block cookies between them. The Worker
  already allows the `Authorization` header in CORS for this.
- **The schema is a draft.** Library entries only store an `episodes_watched` count per show. Per-season
  and per-episode tracking would need extra tables, so decide that before we build the library step.

## Rules the code must keep

1. **No movies.** There's no way to store one in the database, and the code that adds shows (step 3) must
   reject movies before inserting. All inserts into `shows` go through that one place.
2. **Anime = animation AND made in Japan.** `worker/src/classify.ts` is the only place this is decided.
3. **Tracking data is per user.** Every query on `library_entries` filters by the signed-in user's id, taken
   from the verified session, never from a request parameter.

## Before you deploy (not needed yet)

1. `npx wrangler d1 create tv-tracker-db` inside `worker/`, then paste the printed id into `database_id`
   in `wrangler.jsonc`.
2. Put your GitHub username in `ALLOWED_ORIGINS` in `wrangler.jsonc`.
3. `npm --prefix worker run db:migrate:remote`, then `npm --prefix worker run deploy`.
4. Put the printed Worker URL in `web/.env.production`.

## Planned steps

1. **Basic structure** (this)
2. Google sign-in, sessions, user profile
3. Search and add shows (data source, movie filter, anime/tv classification)
4. Library tabs (Anime, TV Shows): list, edit status/score/progress
5. Import from MyAnimeList and similar sites
6. Stats (all-time and yearly)
7. Deploy to GitHub Pages + Cloudflare
