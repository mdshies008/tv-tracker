import { getSessionUser } from '../auth/session'
import { json } from '../http'
import { getEntry } from '../library'
import { getSeasonEpisodes, getTvSeasons, UpstreamError, type SeasonInfo } from '../tmdb'
import {
  applyOp,
  bumpEpisodesWatched,
  effectiveWatched,
  formatWatched,
  getSeriesContext,
  getWatchedState,
  listSeasons,
  MAX_WATCHED_TEXT,
  needsSync,
  nextUnwatched,
  regularCount,
  saveSnapshot,
  saveWatched,
  seasonViews,
  type WatchOp,
  type WatchedMap,
} from '../series'

function unauthorized(): Response {
  return json({ error: 'unauthorized' }, { status: 401 })
}

function badRequest(error: string, message: string): Response {
  return json({ error, message }, { status: 400 })
}

function notInLibrary(): Response {
  return json({ error: 'not_in_library', message: 'That series is not in your library.' }, { status: 404 })
}

function upstreamError(err: UpstreamError): Response {
  console.error(JSON.stringify({ message: 'series upstream error', error: err.message }))
  return json({ error: 'upstream_error' }, { status: 502 })
}

// One of our own show ids: a positive whole number.
function parseShowId(value: string | null): number | null {
  if (value === null || !/^[1-9]\d{0,14}$/.test(value)) return null
  const id = Number(value)
  return Number.isSafeInteger(id) ? id : null
}

// A season number: 0 (Specials) or a positive whole number, in the range the database accepts.
function parseSeasonNumber(value: string | null): number | null {
  if (value === null || !/^(0|[1-9]\d{0,3})$/.test(value)) return null
  const number = Number(value)
  return number <= 1000 ? number : null
}

// GET /api/series?showId=12
// Everything the page of one series needs: the library entry, the synopsis, and the seasons with the episode
// numbers watched in each. Only for a series in the signed-in user's own library.
//
// The seasons come from our own database. They are fetched from TMDB the first time the page is opened, and again
// once a day while the series is still airing. If TMDB cannot be reached, the seasons we already have are shown;
// only a series whose seasons were never fetched answers 502.
export async function getSeries(request: Request, env: Env): Promise<Response> {
  const user = await getSessionUser(request, env)
  if (!user) return unauthorized()

  const showId = parseShowId(new URL(request.url).searchParams.get('showId'))
  if (showId === null) return badRequest('invalid_show_id', 'showId must be a positive whole number.')

  const context = await getSeriesContext(env, user.id, showId)
  if (!context) return notInLibrary()

  if (context.tmdbId !== null && needsSync(context)) {
    try {
      await saveSnapshot(env, showId, await getTvSeasons(env, context.tmdbId))
    } catch (err) {
      if (!(err instanceof UpstreamError)) throw err
      if (context.seasonsSyncedAt === null) return upstreamError(err)
      // Otherwise carry on with the seasons we already have.
      console.error(JSON.stringify({ message: 'seasons refresh failed, showing the saved ones', error: err.message }))
    }
  }

  // Read after the refresh: it may have changed the episode total and the air status.
  const entry = await getEntry(env, user.id, showId)
  if (!entry) return notInLibrary()
  const seasons = await listSeasons(env, showId)
  const watched = effectiveWatched(seasons, context.watched, entry.episodesWatched)
  return json({ entry, synopsis: context.synopsis, seasons: seasonViews(seasons, watched) })
}

// GET /api/series/episodes?showId=12&season=1
// The episodes of one season (number, title, air date, length), straight from TMDB, for the page to show when
// somebody opens that season. Only for a season we know the series has, and only for a series in the user's library.
export async function getSeriesEpisodes(request: Request, env: Env): Promise<Response> {
  const user = await getSessionUser(request, env)
  if (!user) return unauthorized()

  const params = new URL(request.url).searchParams
  const showId = parseShowId(params.get('showId'))
  if (showId === null) return badRequest('invalid_show_id', 'showId must be a positive whole number.')
  const seasonNumber = parseSeasonNumber(params.get('season'))
  if (seasonNumber === null) return badRequest('invalid_season', 'season must be a whole number, 0 or more.')

  const context = await getSeriesContext(env, user.id, showId)
  if (!context) return notInLibrary()

  const seasons = await listSeasons(env, showId)
  if (context.tmdbId === null || !seasons.some((season) => season.seasonNumber === seasonNumber)) {
    return json({ error: 'season_not_found', message: 'This series has no such season.' }, { status: 404 })
  }

  try {
    const episodes = await getSeasonEpisodes(env, context.tmdbId, seasonNumber)
    return json({ seasonNumber, episodes: episodes ?? [] })
  } catch (err) {
    if (err instanceof UpstreamError) return upstreamError(err)
    throw err
  }
}

// The JSON object the browser sent, or null if it is missing, broken, or not an object.
async function readBody(request: Request): Promise<Record<string, unknown> | null> {
  try {
    const body: unknown = await request.json()
    return typeof body === 'object' && body !== null && !Array.isArray(body) ? (body as Record<string, unknown>) : null
  } catch {
    return null
  }
}

/** The most changes one request may carry. The website sends a handful at a time. */
const MAX_OPS = 200
/** How often a change is tried again when somebody else changed the same entry at the same moment. */
const MAX_ATTEMPTS = 5

function isWhole(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max
}

// Checks the list of changes. Returns it ready to apply, or the answer to send back. Nothing is applied here,
// so a list with one bad change changes nothing at all.
function parseOps(value: unknown, seasons: SeasonInfo[]): WatchOp[] | Response {
  if (!Array.isArray(value) || value.length < 1 || value.length > MAX_OPS) {
    return badRequest('invalid_ops', `ops must be a list of 1 to ${MAX_OPS} changes.`)
  }
  const ops: WatchOp[] = []
  for (const item of value as unknown[]) {
    if (typeof item !== 'object' || item === null || Array.isArray(item)) {
      return badRequest('invalid_ops', 'Every change must be an object.')
    }
    const op = item as Record<string, unknown>
    if (!isWhole(op.season, 0, 1000)) return badRequest('invalid_season', 'season must be a whole number, 0 or more.')
    const season = seasons.find((candidate) => candidate.seasonNumber === op.season)
    if (!season) return json({ error: 'season_not_found', message: 'This series has no such season.' }, { status: 404 })
    if (typeof op.watched !== 'boolean') return badRequest('invalid_watched', 'watched must be true or false.')

    if (Object.hasOwn(op, 'all')) {
      if (op.all !== true || Object.hasOwn(op, 'episodes')) {
        return badRequest('invalid_episodes', 'Send either all: true or a list of episodes, not both.')
      }
      ops.push({ season: op.season, watched: op.watched, episodes: 'all' })
      continue
    }

    const episodes = op.episodes
    if (!Array.isArray(episodes) || episodes.length > season.episodeCount) {
      return badRequest('invalid_episodes', 'episodes must be a list of episode numbers of that season.')
    }
    for (const number of episodes as unknown[]) {
      if (!isWhole(number, 1, season.episodeCount)) {
        return badRequest('invalid_episodes', `Episode numbers in this season go from 1 to ${season.episodeCount}.`)
      }
    }
    ops.push({ season: op.season, watched: op.watched, episodes: episodes as number[] })
  }
  return ops
}

// PATCH /api/series/watched
//   body: { "showId": 12, "ops": [ { "season": 2, "episodes": [3, 4], "watched": true },
//                                  { "season": 1, "all": true, "watched": false } ] }
//   or:   { "showId": 12, "next": true }     marks the first regular episode that is not watched yet
// Changes which episodes of a series in the signed-in user's library are watched, and answers with the entry and the
// seasons as GET /api/series does. The changes are applied in order, all or nothing.
// The "episodes watched" number of the entry follows: it is always the number of regular episodes ticked
// (the Specials, season 0, are kept apart and never counted).
export async function patchWatched(request: Request, env: Env): Promise<Response> {
  const user = await getSessionUser(request, env)
  if (!user) return unauthorized()

  const body = await readBody(request)
  if (!body) return badRequest('invalid_body', 'Send a JSON object.')
  const showId = parseShowId(typeof body.showId === 'number' ? String(body.showId) : typeof body.showId === 'string' ? body.showId : null)
  if (showId === null) return badRequest('invalid_show_id', 'showId must be a positive whole number.')

  const hasOps = Object.hasOwn(body, 'ops')
  const hasNext = Object.hasOwn(body, 'next')
  if (hasOps === hasNext || (hasNext && body.next !== true)) {
    return badRequest('invalid_body', 'Send either ops (a list of changes) or next: true.')
  }

  const context = await getSeriesContext(env, user.id, showId)
  if (!context) return notInLibrary()
  const seasons = await listSeasons(env, showId)

  let ops: WatchOp[] = []
  if (hasOps) {
    const parsed = parseOps(body.ops, seasons)
    if (parsed instanceof Response) return parsed
    ops = parsed
  }

  // "+1" on a series whose seasons we have not fetched yet (its page was never opened): count one more, as before.
  if (hasNext && seasons.length === 0) {
    await bumpEpisodesWatched(env, user.id, showId)
    const entry = await getEntry(env, user.id, showId)
    if (!entry) return notInLibrary()
    return json({ entry, seasons: [] })
  }

  let watched: WatchedMap = new Map()
  let saved = false
  for (let attempt = 0; attempt < MAX_ATTEMPTS && !saved; attempt++) {
    const state = await getWatchedState(env, user.id, showId)
    if (!state) return notInLibrary()

    watched = effectiveWatched(seasons, state.watched, state.episodesWatched)
    if (hasNext) {
      const next = nextUnwatched(seasons, watched)
      if (next === null) {
        saved = true // everything is watched already: nothing to do
        break
      }
      applyOp(seasons, watched, { season: next.season, watched: true, episodes: [next.episode] })
    } else {
      for (const op of ops) applyOp(seasons, watched, op)
    }

    const text = formatWatched(watched)
    if (text.length > MAX_WATCHED_TEXT) {
      return badRequest('watched_too_large', 'Too many separate ticks on this series. Mark whole seasons instead.')
    }
    const count = regularCount(watched)
    if (state.watched === text && state.episodesWatched === count) {
      saved = true // nothing actually changed: no need to write
    } else {
      // Fails when somebody else (another tab, another device) changed this entry a moment ago: then start over.
      saved = await saveWatched(env, user.id, showId, { text, count }, state)
    }
  }
  if (!saved) {
    return json(
      { error: 'conflict', message: 'This series was changed somewhere else at the same moment. Please try again.' },
      { status: 409 },
    )
  }

  const entry = await getEntry(env, user.id, showId)
  if (!entry) return notInLibrary()
  return json({ entry, seasons: seasonViews(seasons, watched) })
}
