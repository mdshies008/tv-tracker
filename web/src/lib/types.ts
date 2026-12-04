// The two halves of the database.
//   anime = animation AND made in Japan
//   tv    = everything else
export type ShowKind = 'anime' | 'tv'

export type WatchStatus = 'watching' | 'completed' | 'on_hold' | 'dropped' | 'plan_to_watch'

export const WATCH_STATUSES: ReadonlyArray<{ value: WatchStatus; label: string }> = [
  { value: 'watching', label: 'Watching' },
  { value: 'completed', label: 'Completed' },
  { value: 'on_hold', label: 'On hold' },
  { value: 'dropped', label: 'Dropped' },
  { value: 'plan_to_watch', label: 'Plan to watch' },
]

// A signed-in user, as returned by the API.
export interface User {
  id: string
  username: string
  displayName: string
  avatarUrl: string | null
  bio: string
  /** ISO 8601 timestamp (UTC). */
  createdAt: string
}

// One search result from GET /api/search (same shape as the Worker's SearchResult).
export interface SearchResult {
  tmdbId: number
  title: string
  /** Only set when it differs from the title (for example a non-English original name). */
  originalTitle: string | null
  year: number | null
  overview: string
  posterUrl: string | null
  /** True when the signed-in user already has it in their library. */
  inLibrary: boolean
}

export type AirStatus = 'upcoming' | 'airing' | 'finished' | 'cancelled'

export const AIR_STATUS_LABELS: Record<AirStatus, string> = {
  upcoming: 'Upcoming',
  airing: 'Airing',
  finished: 'Ended',
  cancelled: 'Cancelled',
}

// One series in the signed-in user's library, from GET /api/library.
export interface LibraryEntry {
  /** Our own id for the series (not a TMDB id). */
  showId: number
  kind: ShowKind
  title: string
  originalTitle: string | null
  year: number | null
  posterUrl: string | null
  airStatus: AirStatus | null
  totalEpisodes: number | null
  status: WatchStatus
  episodesWatched: number
  /** 1 to 10, or null when not rated. */
  score: number | null
  /** 'YYYY-MM-DD' */
  startedAt: string | null
  /** 'YYYY-MM-DD'. The yearly stats will count by this. */
  finishedAt: string | null
  /** ISO 8601 timestamp (UTC). */
  addedAt: string
}

// The things you can change on a library entry. A missing key means "leave it alone";
// null (for score and the dates) means "clear it".
export interface EntryPatch {
  status?: WatchStatus
  episodesWatched?: number
  score?: number | null
  startedAt?: string | null
  finishedAt?: string | null
}

export const KIND_INFO: Record<ShowKind, { title: string; description: string }> = {
  anime: { title: 'Anime', description: 'Animation made in Japan.' },
  tv: { title: 'TV Shows', description: 'Every series that is not anime.' },
}