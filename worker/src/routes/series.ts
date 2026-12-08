import { getSessionUser } from '../auth/session'
import { json } from '../http'
import { getEntry } from '../library'
import { getSeasonEpisodes, getTvSeasons, UpstreamError } from '../tmdb'
import { getSeriesContext, listSeasons, needsSync, saveSnapshot, seasonViews } from '../series'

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
  return json({ entry, synopsis: context.synopsis, seasons: seasonViews(seasons, entry.episodesWatched) })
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
