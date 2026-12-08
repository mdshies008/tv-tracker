import { API_URL } from './config'
import { getToken } from './session'
import { waitForTickSaves } from './watchedSaver'
import type {
  EntryPatch,
  EpisodeInfo,
  LibraryEntry,
  ProfilePatch,
  SearchResult,
  SeriesData,
  ShowKind,
  Stats,
  StatsKind,
  User,
  WatchedResponse,
  WatchOp,
} from './types'

export class ApiError extends Error {
  status: number
  /** The Worker's short error code (like "show_not_found"), when it sent one. */
  code: string | null

  constructor(status: number, message: string, code: string | null = null) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
  }
}

// The Worker explains its errors as { "error": "some_code" }. Reads that code, if there is one.
async function readErrorCode(res: Response): Promise<string | null> {
  try {
    const body: unknown = await res.json()
    if (typeof body === 'object' && body !== null && 'error' in body && typeof body.error === 'string') {
      return body.error
    }
  } catch {
    // not JSON
  }
  return null
}

// Calls the Worker. Adds the session token automatically when you are signed in.
export async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  if (!API_URL) {
    throw new Error('VITE_API_URL is not set (see web/.env.development)')
  }
  const headers = new Headers(init.headers)
  const token = getToken()
  if (token) headers.set('Authorization', `Bearer ${token}`)
  if (init.body !== undefined && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json')
  }

  const res = await fetch(`${API_URL}${path}`, { ...init, headers })
  if (!res.ok) {
    throw new ApiError(res.status, `API error ${res.status} on ${path}`, await readErrorCode(res))
  }
  return (await res.json()) as T
}

// A short message that is fine to show to the user.
export function describeApiError(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.status === 429) return 'Too many requests. Please wait a minute and try again.'
    return err.status === 401
      ? 'Google sign-in was rejected. Please try again.'
      : `The server returned an error (${err.status}). Please try again.`
  }
  if (err instanceof TypeError) {
    return "Couldn't reach the server. Is the API running?"
  }
  return err instanceof Error ? err.message : String(err)
}

export interface HealthResponse {
  ok: boolean
  service: string
  time: string
  db: boolean
}

export function getHealth(signal?: AbortSignal): Promise<HealthResponse> {
  return apiFetch<HealthResponse>('/api/health', { signal })
}

export interface LoginResponse {
  token: string
  user: User
}

export function loginWithGoogle(credential: string): Promise<LoginResponse> {
  return apiFetch<LoginResponse>('/api/auth/google', {
    method: 'POST',
    body: JSON.stringify({ credential }),
  })
}

export async function getMe(signal?: AbortSignal): Promise<User> {
  const { user } = await apiFetch<{ user: User }>('/api/me', { signal })
  return user
}

// Saves a new username and/or bio for the signed-in user. Returns the saved profile.
export async function updateProfile(patch: ProfilePatch): Promise<User> {
  const { user } = await apiFetch<{ user: User }>('/api/me', { method: 'PATCH', body: JSON.stringify(patch) })
  return user
}

// Like describeApiError, but with messages that make sense when saving your profile.
export function describeProfileError(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.code === 'username_taken') return 'That username is taken. Try another one.'
    if (err.status === 401) return 'Your session has expired. Sign out and sign in again on this tab.'
    if (err.code === 'invalid_username') return 'That username is not allowed.'
    if (err.code === 'invalid_bio') return 'That bio is not allowed.'
  }
  return describeApiError(err)
}

// Permanently deletes the signed-in account, its whole library and every sign-in session.
// The username has to be sent as a safety check; the server refuses (and deletes nothing) if it does not match.
export async function deleteAccountRequest(confirmUsername: string): Promise<void> {
  await apiFetch<{ deleted: boolean }>('/api/me', { method: 'DELETE', body: JSON.stringify({ confirmUsername }) })
}

// Like describeApiError, but with messages that make sense when deleting your account.
export function describeDeleteError(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.code === 'confirmation_mismatch') return 'The username you typed does not match yours.'
    if (err.status === 401) return 'Your session has expired, so nothing was deleted. Sign in again to delete your account.'
  }
  return describeApiError(err)
}

export function logoutRequest(): Promise<{ ok: boolean }> {
  return apiFetch<{ ok: boolean }>('/api/auth/logout', { method: 'POST' })
}

// Searches TV series, anime included (never movies). Each result says which half it belongs to.
// Signed-in users only.
export async function searchShows(query: string, signal?: AbortSignal): Promise<SearchResult[]> {
  const params = new URLSearchParams({ q: query, kind: 'all' })
  const { results } = await apiFetch<{ results: SearchResult[] }>(`/api/search?${params.toString()}`, { signal })
  return results
}

// Like describeApiError, but with messages that make sense for a search.
export function describeSearchError(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.status === 401) return 'Your session has expired. Sign out and sign in again on the Profile tab.'
    if (err.status === 502) return 'The show database (TMDB) is not responding right now. Please try again in a moment.'
    if (err.status === 400) return 'Search for 2 to 100 characters.'
  }
  return describeApiError(err)
}

// The signed-in user's library for one half of the database.
export async function getLibrary(kind: ShowKind, signal?: AbortSignal): Promise<LibraryEntry[]> {
  // Episodes you ticked a moment ago may still be on their way to the server: wait for them, so the list is up to date.
  await waitForTickSaves()
  const { entries } = await apiFetch<{ entries: LibraryEntry[] }>(`/api/library?kind=${kind}`, { signal })
  return entries
}

export function getLibraryCounts(signal?: AbortSignal): Promise<Record<ShowKind, number>> {
  return apiFetch<Record<ShowKind, number>>('/api/library/counts', { signal })
}

// Adds a TMDB series to the library as "plan to watch".
export function addToLibrary(tmdbId: number): Promise<{ entry: LibraryEntry; created: boolean }> {
  return apiFetch<{ entry: LibraryEntry; created: boolean }>('/api/library', {
    method: 'POST',
    body: JSON.stringify({ provider: 'tmdb_tv', externalId: String(tmdbId) }),
  })
}

// Changes the fields in `patch` on one of your entries. Returns the saved entry.
export async function updateEntry(showId: number, patch: EntryPatch): Promise<LibraryEntry> {
  const { entry } = await apiFetch<{ entry: LibraryEntry }>('/api/library', {
    method: 'PATCH',
    body: JSON.stringify({ showId, ...patch }),
  })
  return entry
}

export async function removeFromLibrary(showId: number): Promise<void> {
  await apiFetch<{ ok: boolean }>(`/api/library?showId=${showId}`, { method: 'DELETE' })
}

// The page of one series in your library: the entry, the synopsis and the seasons with what you have watched.
// The first visit may take a moment, because the Worker fetches the seasons from TMDB then.
export function getSeries(showId: number, signal?: AbortSignal): Promise<SeriesData> {
  return apiFetch<SeriesData>(`/api/series?showId=${showId}`, { signal })
}

// The episodes (number, title, air date, length) of one season of a series in your library.
export async function getSeasonEpisodes(showId: number, season: number, signal?: AbortSignal): Promise<EpisodeInfo[]> {
  const { episodes } = await apiFetch<{ seasonNumber: number; episodes: EpisodeInfo[] }>(
    `/api/series/episodes?showId=${showId}&season=${season}`,
    { signal },
  )
  return episodes
}

// Saves your ticks: each change ticks or unticks some episodes of one season (or a whole season). All of them are
// applied together, or none at all. Returns your entry and the seasons as the server now has them.
export function setWatchedEpisodes(showId: number, ops: WatchOp[]): Promise<WatchedResponse> {
  const changes = ops.map((op) =>
    op.episodes === 'all'
      ? { season: op.season, all: true, watched: op.watched }
      : { season: op.season, episodes: op.episodes, watched: op.watched },
  )
  return apiFetch<WatchedResponse>('/api/series/watched', {
    method: 'PATCH',
    body: JSON.stringify({ showId, ops: changes }),
  })
}

// Marks the first episode you have not watched yet (season 1 and up, in order) as watched. Does nothing when
// everything is watched.
export function markNextEpisode(showId: number): Promise<WatchedResponse> {
  return apiFetch<WatchedResponse>('/api/series/watched', {
    method: 'PATCH',
    body: JSON.stringify({ showId, next: true }),
  })
}

// Like describeApiError, but with messages that make sense for a series page.
export function describeSeriesError(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.status === 401) return 'Your session has expired. Sign out and sign in again on the Profile tab.'
    if (err.code === 'not_in_library') return 'That series is not in your library.'
    if (err.code === 'season_not_found') return 'This series has no such season.'
    if (err.code === 'invalid_show_id') return 'That is not a valid series address.'
    if (err.code === 'conflict') return 'Your episodes were changed somewhere else at the same moment.'
    if (err.code === 'watched_too_large') return 'That is too many separately ticked episodes for one series.'
    if (err.status === 502) return 'The show database (TMDB) is not responding right now. Please try again in a moment.'
  }
  return describeApiError(err)
}

// Your numbers for the Stats tab. A year means "series completed with a finish date in that year"; null is all time.
export async function getStats(year: number | null, kind: StatsKind, signal?: AbortSignal): Promise<Stats> {
  // The episode totals include what you ticked a moment ago, so wait until it has been saved.
  await waitForTickSaves()
  const params = new URLSearchParams()
  if (year !== null) params.set('year', String(year))
  if (kind !== 'all') params.set('kind', kind)
  const query = params.toString()
  return apiFetch<Stats>(`/api/stats${query ? `?${query}` : ''}`, { signal })
}

// Like describeApiError, but with messages that make sense for the stats.
export function describeStatsError(err: unknown): string {
  if (err instanceof ApiError && err.status === 401) {
    return 'Your session has expired. Sign out and sign in again on the Profile tab.'
  }
  return describeApiError(err)
}

// Like describeApiError, but with messages that make sense for the library.
export function describeLibraryError(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.status === 401) return 'Your session has expired. Sign out and sign in again on the Profile tab.'
    if (err.code === 'show_not_found') return 'TMDB no longer has this series.'
    if (err.code === 'library_full') return 'Your library is full. Remove some series to add new ones.'
    if (err.code === 'not_in_library') return 'That series is not in your library any more. Reload the page.'
    if (err.code === 'dates_out_of_order') return 'The finish date cannot be before the start date.'
    if (err.code === 'conflict') return 'That changed somewhere else at the same moment. Reload the page and try again.'
    if (err.code === 'invalid_episodes') return 'Episodes watched must be a whole number, 0 or more.'
    if (err.code?.startsWith('invalid_')) return 'That value is not allowed.'
    if (err.status === 502) return 'The show database (TMDB) is not responding right now. Please try again in a moment.'
  }
  return describeApiError(err)
}
