# TV Tracker

A public website where anyone can sign in with Google and track the TV **series** they watch.
The database has two halves:

- **Anime**: animation made in Japan
- **TV Shows**: everything else

Series only. Movies never go into the database.

- Site: https://mdshies008.github.io/tv-tracker/
- API: https://tv-tracker-api.mdshies008.workers.dev (try `/api/health`)

## What it does

The site has five tabs:

| Tab | What you can do |
| --- | --- |
| **Profile** | Sign in with Google, pick a username, write a short bio, sign out, or delete your account. |
| **Search & Import** | Search TMDB and add a series with one click. It lands in the Anime or TV Shows library automatically. The Import card is a placeholder (see "Ideas for later"). |
| **Anime** | Your anime library: status, episodes watched, score (1 to 10), start and finish dates. Click a title to open the series page. |
| **TV Shows** | The same, for everything that isn't anime. |
| **Stats** | Totals, hours watched, score spread and series finished per year or month, for all time or one year, for both halves or one. |

Watch statuses: Watching, Completed, On hold, Dropped, Plan to watch.

**Series page** (`/#/series/<id>`, opened by clicking a title in your library): the poster, synopsis and your
progress, then the series' seasons. Each season opens into its episodes (title, air date, length) and shows how many
you have watched. Every episode has a tick box, and each opened season has a "Mark season watched / unwatched"
button (it leaves out episodes that have not aired yet). Ticks show at once and are saved together about a second
later ("Saving…" is shown meanwhile), so tapping through a season is one request, not one per tap. TMDB's "Specials"
(season 0) can be ticked too, but are listed separately and are not part of your episode count or your stats.

How ticks and the episode count fit together:

- Your episode count is the number of ticked episodes in seasons 1 and up. The library's number and the Stats
  tab use it, so they always agree with the series page.
- The **+1** button in the library ticks the next episode you have not watched (season 1 and up, in order). It never
  undoes ticks you made further on, and it does nothing once everything is watched.
- A **number you type** in the library means "the first N episodes, in order": it replaces your ticks with exactly
  those (specials stay as they were).
- Ticking does not change a series' status. Set Completed (which also fills in the episode total) yourself.
- A series you added before this existed keeps its old count, which the page reads as "the first N episodes";
  the first tick turns it into real ticks.

Privacy and terms pages live in `web/public/` (`privacy.html`, `terms.html`) and are linked from the footer.

## How it is built

- **Website**: React 19, Vite, TypeScript, `react-router-dom` with `HashRouter`, hosted on GitHub Pages.
- **API**: one Cloudflare Worker (TypeScript, no framework) with a **D1** (SQLite) database. Everything runs on
  the free tiers.
- **Data source**: [TMDB](https://www.themoviedb.org/) for search and series details. The footer carries the
  attribution TMDB requires.
- **Sign-in**: Google Identity Services in the browser. The Worker checks Google's ID token, then issues its
  own session token.

### Sign-in and sessions

- The Worker verifies the Google ID token (it must have been issued for this site's Google client id).
- It then creates a random 64-character session token. Only the **SHA-256 hash** is stored (in `sessions`),
  and a session lasts 30 days.
- The browser keeps the token in `localStorage` (`tv-tracker.session`) and sends it as
  `Authorization: Bearer <token>`. Bearer tokens are used instead of cookies because the site (`github.io`)
  and the API (`workers.dev`) are different sites, and browsers increasingly block cookies between them.
- **Email addresses are not stored.** Profile data (`users`) and tracking data (`library_entries`) are in
  separate tables.

### Rules the code must keep

1. **No movies.** TMDB is queried through its TV endpoints only, and every insert into `shows` goes through
   one place (`worker/src/library.ts`).
2. **Anime = animation AND made in Japan.** `worker/src/classify.ts` is the only place this is decided:
   TMDB genre 16 (Animation) and Japan (`JP`) among the origin countries. It is decided from the TMDB detail
   fetch when a series is added.
3. **Tracking data is per user.** Every query on `library_entries` filters by the signed-in user's id, taken
   from the verified session, never from a request parameter.

## Requirements

- Node.js **22.12 or newer** (Wrangler needs it). Check with `node -v`.
- A free TMDB account for an API Read Access Token.
- For deploying: a free Cloudflare account, a GitHub account, and a Google Cloud OAuth client (Web).

## Run it locally

From the project root:

```bash
npm run install:all        # installs web/ and worker/ dependencies
```

Create `worker/.dev.vars` (git-ignored) from the example and paste your TMDB token into it:

```
TMDB_TOKEN=your-tmdb-api-read-access-token
```

Then:

```bash
npm run db:migrate:local   # creates the local D1 database (once, and after each new migration)
npm run dev:worker         # terminal 1: API on http://localhost:8787
npm run dev:web            # terminal 2: site on http://localhost:5173
```

In VS Code you can start both with **Terminal > Run Task > dev: both**, and run both builds with
**Terminal > Run Build Task** (`build: all`).

Notes:

- Local D1 data is stored per `database_id`. If you change the id in `worker/wrangler.jsonc`, you get a fresh,
  empty local database: run `npm run db:migrate:local` again (otherwise `/api/me` answers 500).
- `db:migrate:local` only touches the local database. The live one is changed only by `db:migrate:remote`.
- When everything works, the site's footer says **API connected** (green dot): the browser reached the Worker
  and the Worker reached D1.
- `web/.env.development` points the site at `http://localhost:8787` and holds the (public) Google client id.
  For Google sign-in to work locally, `http://localhost:5173` must be an authorized JavaScript origin on the
  Google OAuth client.

## Checking a build

```bash
npm run build          # web: type-check + vite build   |   worker: type-check + wrangler dry run
```

Run it before every push. If you change `worker/wrangler.jsonc` (bindings or vars), re-run
`npm --prefix worker run types` so `worker/worker-configuration.d.ts` stays in sync. Don't edit that file by hand.

## Deploying

The Worker is deployed by hand from your computer; the website is deployed by GitHub on every push.

### Worker + database (once, then after Worker changes)

Run these inside `worker/`, after `npx wrangler login`:

1. `npx wrangler d1 create tv-tracker-db`, then paste the printed id into `database_id` in `wrangler.jsonc`.
2. In `wrangler.jsonc`, set `ALLOWED_ORIGINS` to `http://localhost:5173` plus your site's origin
   (`https://<your-github-username>.github.io`: scheme and host only, no path, no trailing slash), and check
   `GOOGLE_CLIENT_ID`.
3. Store the TMDB token on Cloudflare: `npx wrangler secret put TMDB_TOKEN` (paste it when asked). If the very
   first deploy complains that the secret is missing, run `npx wrangler deploy --secrets-file .dev.vars` once.
4. `npm run db:migrate:remote`
5. `npm run deploy`. The printed `*.workers.dev` address is your API.

After a change that adds a migration file, run `db:migrate:remote` **before** `deploy`.
To see what the live database has applied: `npx wrangler d1 migrations list tv-tracker-db --remote`.

### Website (every push to `main`)

1. Put the Worker address in `web/.env.production` as `VITE_API_URL`.
2. In the repo's **Settings > Pages**, set the source to **GitHub Actions**.
3. Push to `main`. `.github/workflows/deploy-web.yml` builds `web/` and publishes `web/dist`. Check the
   **Actions** tab for a green run.
4. In Google Cloud (OAuth client), add your site's origin (`https://<your-github-username>.github.io`) to the
   authorized JavaScript origins.

## API

All routes are under the Worker's address. "Signed in" means an `Authorization: Bearer <token>` header.

| Route | Signed in | What it does |
| --- | --- | --- |
| `GET /api/health` | no | API and database reachable? |
| `POST /api/auth/google` | no | Exchange a Google ID token for a session token. |
| `POST /api/auth/logout` | yes | End the current session. |
| `GET /api/me` | yes | Your profile. |
| `PATCH /api/me` | yes | Change `username` (3 to 20 characters) and/or `bio` (up to 280 characters, 6 lines). |
| `DELETE /api/me` | yes | Delete your account. Body `{ "confirmUsername": "<your username>" }`. |
| `GET /api/search?q=&kind=all\|anime\|tv` | yes | Search TMDB; each result says which half it belongs to and whether it is already in your library. |
| `GET /api/library[?kind=anime\|tv]` | yes | Your library. |
| `GET /api/library/counts` | yes | How many series you have in each half. |
| `POST /api/library` | yes | Add a series as "Plan to watch". Body `{ "provider": "tmdb_tv", "externalId": "1396" }`; the Worker fetches it from TMDB itself and picks the half. |
| `PATCH /api/library` | yes | Change status, episodes watched, score or dates on an entry. |
| `DELETE /api/library` | yes | Remove an entry. |
| `GET /api/series?showId=` | yes | The page of one series in your library: entry, synopsis, seasons with the episodes watched in each. The first visit (and, while a series is airing, once a day) fetches the seasons from TMDB. |
| `GET /api/series/episodes?showId=&season=` | yes | The episodes of one season (number, title, air date, length), straight from TMDB. |
| `PATCH /api/series/watched` | yes | Tick or untick episodes. Body `{ "showId": 7, "ops": [ { "season": 1, "episodes": [3, 4], "watched": true }, { "season": 2, "all": true, "watched": false } ] }` (1 to 200 changes, all applied or none), or `{ "showId": 7, "next": true }` to tick the next unwatched episode. Answers with your entry and the seasons. |
| `GET /api/stats?year=&kind=all\|anime\|tv` | yes | The numbers for the Stats tab. |
| `POST /api/import` | n/a | Planned. Answers `501 not_implemented`. |

Errors are JSON: `{ "error": "<code>", "message": "..." }`.

### Deleting an account

`DELETE /api/me` removes, in one database batch, your library entries, your sessions and your profile.
The shared catalogue of series (`shows`) stays, because other people's libraries use it.

### Speed limits and size cap

To stop one person or one runaway script from using up the free daily allowance, the Worker has speed limits
(Cloudflare's Workers Rate Limiting binding, set in `wrangler.jsonc` under `ratelimits`, logic in
`worker/src/rateLimit.ts`):

| Limit | Allowed per minute | Counted per |
| --- | --- | --- |
| Any request (except CORS preflight) | 240 | visitor address |
| Sign-in (`POST /api/auth/google`) | 10 | visitor address |
| Changing data (profile, library, ticking episodes, delete account) | 30 | session |
| Search, and opening a season's episodes (each one calls TMDB) | 20 (shared) | session |

A blocked request gets `429 rate_limited` with a `Retry-After: 60` header, and the site shows a "please wait
a minute" message. These limits are **approximate and permissive**: Cloudflare counts per location and only
approximately, so they stop rapid bursts and runaway loops, not a patient abuser. If the limiter itself
fails, requests are let through, so the site doesn't go down because of its own safety net.

A library holds at most **3000 series** (`409 library_full` beyond that).

### Free-tier ceilings worth knowing

- Cloudflare Workers: 100,000 requests per day (refused requests count too).
- D1: 100,000 rows written and 5 million rows read per day.
- D1 point-in-time backup (Time Travel) keeps 7 days on the free plan.

If real traffic gets near these, the options are a paid Workers plan or stricter limits (see below).

## Project layout

```
tv-tracker/
├── package.json              root scripts that call into web/ and worker/
├── .github/workflows/
│   └── deploy-web.yml        builds web/ and publishes it to GitHub Pages on push to main
├── .vscode/                  editor settings and tasks
├── web/                      the website (React + Vite + TypeScript) -> GitHub Pages
│   ├── .env.development      VITE_API_URL and VITE_GOOGLE_CLIENT_ID for `npm run dev`
│   ├── .env.production       the same, for `npm run build`
│   ├── public/               favicon, privacy.html, terms.html
│   └── src/
│       ├── main.tsx          entry point, wraps the app in HashRouter
│       ├── App.tsx           the route table
│       ├── styles.css        all styling (colours and sizes are CSS variables at the top)
│       ├── auth/             AuthContext + AuthProvider: who is signed in
│       ├── components/       Layout (header, tabs, footer), LibraryView, LibraryEntryRow,
│       │                     DeleteAccount, GoogleSignInButton, BarChart, ...
│       ├── pages/            one file per tab (Profile, SearchImport, Anime, TvShows, Stats), SeriesPage, NotFound
│       └── lib/              api.ts (talks to the Worker), session.ts (token storage), types.ts,
│                             watchedSaver.ts (collects ticks and saves them together), ...
└── worker/                   the backend (Cloudflare Worker + D1)
    ├── wrangler.jsonc        Worker config: D1 binding, vars, required secret, speed limits
    ├── .dev.vars.example     template for the local secrets file (.dev.vars is git-ignored)
    ├── migrations/
    │   ├── 0001_init.sql     users, shows, show_external_ids, library_entries
    │   ├── 0002_sessions.sql sessions
    │   ├── 0003_seasons.sql  show_seasons, shows.seasons_synced_at
    │   └── 0004_watched_episodes.sql  library_entries.watched (your ticks)
    └── src/
        ├── index.ts          router (one Map keyed "METHOD /path"), CORS, rate limits, error handling
        ├── http.ts           json() and CORS helpers
        ├── classify.ts       the anime-vs-tv rule
        ├── tmdb.ts           TMDB search and detail calls
        ├── library.ts        the shared catalogue and each user's library
        ├── profile.ts        username/bio rules, delete account
        ├── stats.ts          the Stats numbers
        ├── series.ts         the season list of a series (fetched from TMDB, kept in D1) and your ticks
        ├── rateLimit.ts      speed limits
        ├── auth/             Google token check, sessions, user lookup
        └── routes/           one file per group of routes
```

Database changes: once a migration has been applied to the live database, add a new numbered file in
`worker/migrations/` instead of editing an old one.

## Design decisions

- **React + Vite + TypeScript** for the site, the usual choice for a static site on GitHub Pages.
- **HashRouter**, so URLs look like `/#/anime`. GitHub Pages can't redirect unknown paths to `index.html`,
  so normal URLs would break on refresh.
- **No framework in the Worker.** A small route table in `src/index.ts` is enough.
- **Two separate installs** (`web/` and `worker/` each have their own `node_modules`), no npm workspaces.
- **Google sign-in only, open to everyone.** There are no passwords to store.
- **Ticked episodes are one short text per library entry**, as ranges per season (`1:1-12,14;2:1-3;0:2`, season 0
  being the specials), not one database row per episode. Marking a 1,000-episode series costs one write on the free
  D1 quota. The episode count stays a plain number next to it (ticked episodes of seasons 1 and up), so the library
  list and the Stats stay simple sums. Saves check that nothing changed in between (so two devices ticking at once
  both keep their ticks); after 5 clashes the Worker answers `409 conflict`.
- **Ticks are batched in the browser** (about a second after the last tap), because the Worker allows only 30 changes
  per minute per session. The library and Stats pages wait for ticks that are still on their way, so they never
  show numbers from before your last tap.

## Ideas for later

- Offer to set the status when ticking changes the picture (first tick -> Watching, last episode -> Completed).
  Ticking never changes the status today.
- Import from MyAnimeList. The Import card on Search & Import lists MyAnimeList and AniList as placeholders and
  `POST /api/import` is a stub; check each site's terms for API use before wiring one up.
- Refresh the rest of a series' details (title, poster, synopsis) from TMDB. Today only the season list, episode
  total and air status are refreshed, when you open the series page of a series that is still airing.
- Exact limits instead of approximate ones (a daily quota per account kept in D1, plus a switch to ban an
  account), if abuse ever shows up.

## Credits

This product uses the TMDB API but is not endorsed or certified by TMDB.
