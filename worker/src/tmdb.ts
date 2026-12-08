import { classifyKind, type ShowKind } from './classify'

const TMDB_API = 'https://api.themoviedb.org/3'
const POSTER_BASE = 'https://image.tmdb.org/t/p/w342'
const TMDB_ANIMATION_GENRE_ID = 16

/** How TMDB's TV series are named in `show_external_ids.provider`. TMDB movie ids are a separate list, so the name says "tv". */
export const TMDB_TV_PROVIDER = 'tmdb_tv'

/** Thrown when TMDB can't be reached or answers with an error. The routes turn it into a 502. */
export class UpstreamError extends Error {}

export type AirStatus = 'upcoming' | 'airing' | 'finished' | 'cancelled'

/** Which results a search returns: one half of the database, or both. */
export type SearchKind = ShowKind | 'all'

// What we send to the website for each search result.
export interface SearchResult {
  tmdbId: number
  /** Which half of the database it belongs to (Rule #1, decided in classify.ts). */
  kind: ShowKind
  title: string
  originalTitle: string | null
  year: number | null
  overview: string
  posterUrl: string | null
}

// Everything we keep about a series when someone adds it (see the `shows` table).
export interface ShowDetails {
  kind: ShowKind
  title: string
  originalTitle: string | null
  synopsis: string | null
  posterUrl: string | null
  /** 'YYYY-MM-DD' */
  firstAirDate: string | null
  airStatus: AirStatus | null
  totalEpisodes: number | null
  episodeRuntimeMin: number | null
}

// The parts of TMDB's search result item that we read.
interface TmdbSearchItem {
  id: number
  name: string
  original_name?: string
  overview?: string
  first_air_date?: string
  poster_path?: string | null
  origin_country?: string[]
  genre_ids?: number[]
}

// The parts of TMDB's "TV series details" answer that we read.
interface TmdbTvDetails {
  name?: string
  original_name?: string
  overview?: string
  first_air_date?: string
  poster_path?: string | null
  origin_country?: string[]
  genres?: { id: number }[]
  status?: string
  number_of_episodes?: number
  episode_run_time?: number[]
  last_episode_to_air?: { runtime?: number | null } | null
  seasons?: unknown
}

// TMDB's wording for a series' status -> ours (the `air_status` column).
const AIR_STATUSES = new Map<string, AirStatus>([
  ['Returning Series', 'airing'],
  ['Ended', 'finished'],
  ['Canceled', 'cancelled'],
  ['Planned', 'upcoming'],
  ['In Production', 'upcoming'],
  ['Pilot', 'upcoming'],
])

function isMinutes(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0
}

// TMDB's status wording -> ours, or null when it is missing or not one we know.
function parseAirStatus(status: unknown): AirStatus | null {
  return (typeof status === 'string' ? AIR_STATUSES.get(status) : undefined) ?? null
}

// How many episodes TMDB says the series has (specials are not included), or null when that is not a sensible number.
function parseTotalEpisodes(value: unknown): number | null {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : null
}

function posterUrl(path: string | null | undefined): string | null {
  return path ? `${POSTER_BASE}${path}` : null
}

// Calls TMDB. A network failure becomes an UpstreamError; what to do about an HTTP status is up to the caller.
async function tmdbGet(env: Env, path: string, params: Record<string, string>): Promise<Response> {
  const url = new URL(`${TMDB_API}${path}`)
  for (const [name, value] of Object.entries(params)) {
    url.searchParams.set(name, value)
  }
  try {
    return await fetch(url, {
      headers: { Authorization: `Bearer ${env.TMDB_TOKEN}`, Accept: 'application/json' },
    })
  } catch (err) {
    throw new UpstreamError(`TMDB request failed: ${err instanceof Error ? err.message : String(err)}`)
  }
}

async function readJson<T>(response: Response): Promise<T> {
  try {
    return (await response.json()) as T
  } catch {
    throw new UpstreamError('TMDB returned a response that is not valid JSON')
  }
}

// Which half a search result belongs to. The same rule is applied again to the full details when
// somebody adds the series, and that second answer is the one that counts.
function kindOfSearchItem(item: TmdbSearchItem): ShowKind {
  return classifyKind({
    isAnimation: (item.genre_ids ?? []).includes(TMDB_ANIMATION_GENRE_ID),
    originCountries: item.origin_country ?? [],
  })
}

function toSearchResult(item: TmdbSearchItem): SearchResult {
  const yearMatch = /^(\d{4})/.exec(item.first_air_date ?? '')
  const originalTitle = item.original_name && item.original_name !== item.name ? item.original_name : null
  return {
    tmdbId: item.id,
    kind: kindOfSearchItem(item),
    title: item.name,
    originalTitle,
    year: yearMatch ? Number(yearMatch[1]) : null,
    overview: item.overview ?? '',
    posterUrl: posterUrl(item.poster_path),
  }
}

// Searches TMDB's TV endpoint. It only ever returns TV series, never movies.
// `kind` keeps only one half of the database ('anime' or 'tv'); 'all' keeps both.
export async function searchTv(env: Env, query: string, kind: SearchKind = 'all'): Promise<SearchResult[]> {
  const response = await tmdbGet(env, '/search/tv', {
    query,
    include_adult: 'false',
    language: 'en-US',
    page: '1',
  })
  if (!response.ok) {
    throw new UpstreamError(`TMDB search failed with status ${response.status}`)
  }
  const body = await readJson<{ results?: TmdbSearchItem[] }>(response)
  const results = (body.results ?? []).map(toSearchResult)
  return kind === 'all' ? results : results.filter((result) => result.kind === kind)
}

// Fetches one series by its TMDB id and decides which half of the database it belongs to.
// Returns null when TMDB has no TV series with that id. (A movie id can never come back as a series.)
// `tmdbId` must already be checked to be plain digits.
export async function getTvDetails(env: Env, tmdbId: string): Promise<ShowDetails | null> {
  const response = await tmdbGet(env, `/tv/${encodeURIComponent(tmdbId)}`, { language: 'en-US' })
  if (response.status === 404) return null
  if (!response.ok) {
    throw new UpstreamError(`TMDB details failed with status ${response.status}`)
  }

  const body = await readJson<TmdbTvDetails>(response)
  if (!body || typeof body.name !== 'string' || body.name === '') {
    throw new UpstreamError('TMDB returned a series without a name')
  }

  const kind = classifyKind({
    isAnimation: (body.genres ?? []).some((genre) => genre.id === TMDB_ANIMATION_GENRE_ID),
    originCountries: body.origin_country ?? [],
  })
  // TMDB leaves episode_run_time empty for many newer shows. Then the length of the latest episode is the best guess.
  const lastEpisodeRuntime = body.last_episode_to_air?.runtime
  const runtime = (body.episode_run_time ?? []).find(isMinutes) ?? (isMinutes(lastEpisodeRuntime) ? lastEpisodeRuntime : null)

  return {
    kind,
    title: body.name,
    originalTitle: body.original_name && body.original_name !== body.name ? body.original_name : null,
    synopsis: body.overview ? body.overview : null,
    posterUrl: posterUrl(body.poster_path),
    firstAirDate: body.first_air_date && /^\d{4}-\d{2}-\d{2}$/.test(body.first_air_date) ? body.first_air_date : null,
    airStatus: parseAirStatus(body.status),
    totalEpisodes: parseTotalEpisodes(body.number_of_episodes),
    episodeRuntimeMin: runtime ?? null,
  }
}

// ---------- seasons and episodes ----------

// Limits that keep a strange answer from TMDB from filling the database or the page.
const MAX_SEASONS = 200
const MAX_SEASON_NUMBER = 1000
const MAX_EPISODES_PER_SEASON = 10000

/** One season of a series. Season 0 is TMDB's "Specials". Seasons without any episode are left out. */
export interface SeasonInfo {
  seasonNumber: number
  name: string | null
  /** 'YYYY-MM-DD' */
  airDate: string | null
  episodeCount: number
}

/** What TMDB currently says about a series' seasons, plus the two numbers that change as a series airs. */
export interface SeriesSnapshot {
  seasons: SeasonInfo[]
  totalEpisodes: number | null
  airStatus: AirStatus | null
}

/** One episode of one season. */
export interface EpisodeInfo {
  episodeNumber: number
  name: string | null
  /** 'YYYY-MM-DD' */
  airDate: string | null
  runtimeMin: number | null
}

function isWholeNumber(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max
}

// A real calendar date written 'YYYY-MM-DD', or null.
function parseDate(value: unknown): string | null {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null
  const date = new Date(`${value}T00:00:00Z`)
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value ? value : null
}

// Text with the ends trimmed and a length limit, or null when there is nothing in it.
function parseText(value: unknown, maxLength: number): string | null {
  if (typeof value !== 'string') return null
  const text = value.trim()
  return text === '' ? null : text.slice(0, maxLength)
}

// The "seasons" list of TMDB's series details -> ours: sorted by season number, one entry per number,
// and only seasons that have at least one episode.
function parseSeasons(raw: unknown[]): SeasonInfo[] {
  const bySeason = new Map<number, SeasonInfo>()
  for (const item of raw) {
    if (typeof item !== 'object' || item === null) continue
    const season = item as Record<string, unknown>
    const seasonNumber = season.season_number
    const episodeCount = season.episode_count
    if (!isWholeNumber(seasonNumber, 0, MAX_SEASON_NUMBER)) continue
    if (!isWholeNumber(episodeCount, 1, MAX_EPISODES_PER_SEASON)) continue
    if (bySeason.has(seasonNumber)) continue
    bySeason.set(seasonNumber, {
      seasonNumber,
      name: parseText(season.name, 200),
      airDate: parseDate(season.air_date),
      episodeCount,
    })
    if (bySeason.size >= MAX_SEASONS) break
  }
  return [...bySeason.values()].sort((a, b) => a.seasonNumber - b.seasonNumber)
}

// Fetches a series by its TMDB id and reads only its season list, episode total and air status.
// Returns null when TMDB has no TV series with that id. `tmdbId` must already be checked to be plain digits.
export async function getTvSeasons(env: Env, tmdbId: string): Promise<SeriesSnapshot | null> {
  const response = await tmdbGet(env, `/tv/${encodeURIComponent(tmdbId)}`, { language: 'en-US' })
  if (response.status === 404) return null
  if (!response.ok) {
    throw new UpstreamError(`TMDB details failed with status ${response.status}`)
  }

  const body = await readJson<TmdbTvDetails | null>(response)
  if (!body || typeof body.name !== 'string' || body.name === '') {
    throw new UpstreamError('TMDB returned a series without a name')
  }
  // A real series always has a (possibly empty) list. A missing one means the answer is not what we expect,
  // and the seasons we already have must not be thrown away because of it.
  if (!Array.isArray(body.seasons)) {
    throw new UpstreamError('TMDB returned a series without a season list')
  }

  return {
    seasons: parseSeasons(body.seasons),
    totalEpisodes: parseTotalEpisodes(body.number_of_episodes),
    airStatus: parseAirStatus(body.status),
  }
}

// Fetches the episodes of one season. Returns null when TMDB has no such season.
// `tmdbId` must already be checked to be plain digits, and `seasonNumber` to be a whole number.
export async function getSeasonEpisodes(env: Env, tmdbId: string, seasonNumber: number): Promise<EpisodeInfo[] | null> {
  const response = await tmdbGet(env, `/tv/${encodeURIComponent(tmdbId)}/season/${seasonNumber}`, { language: 'en-US' })
  if (response.status === 404) return null
  if (!response.ok) {
    throw new UpstreamError(`TMDB season failed with status ${response.status}`)
  }

  const body = await readJson<{ episodes?: unknown } | null>(response)
  if (!body || !Array.isArray(body.episodes)) {
    throw new UpstreamError('TMDB returned a season without an episode list')
  }

  const byNumber = new Map<number, EpisodeInfo>()
  for (const item of body.episodes) {
    if (typeof item !== 'object' || item === null) continue
    const episode = item as Record<string, unknown>
    const episodeNumber = episode.episode_number
    if (!isWholeNumber(episodeNumber, 1, MAX_EPISODES_PER_SEASON)) continue
    if (byNumber.has(episodeNumber)) continue
    byNumber.set(episodeNumber, {
      episodeNumber,
      name: parseText(episode.name, 300),
      airDate: parseDate(episode.air_date),
      runtimeMin: isMinutes(episode.runtime) ? episode.runtime : null,
    })
  }
  return [...byNumber.values()].sort((a, b) => a.episodeNumber - b.episodeNumber)
}
