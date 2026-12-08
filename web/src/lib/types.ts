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

// The parts of your profile you can change. Send either one or both.
export interface ProfilePatch {
  username?: string
  bio?: string
}

// One search result from GET /api/search (same shape as the Worker's SearchResult).
export interface SearchResult {
  tmdbId: number
  /** Which half of the database it belongs to (and so which library it will be added to). */
  kind: ShowKind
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

// Which half of the database the Stats tab looks at.
export type StatsKind = ShowKind | 'all'

// The numbers for the Stats tab, from GET /api/stats (same shape as the Worker's Stats).
export interface Stats {
  scope: { kind: StatsKind; year: number | null }
  /** Years in which you finished something, newest first. */
  years: number[]
  totals: {
    series: number
    completed: number
    episodes: number
    minutes: number
    /** Series with watched episodes but no known episode length (left out of `minutes`). */
    unknownRuntime: number
    rated: number
    averageScore: number | null
  }
  /** How many series got each score; index 0 is score 1, index 9 is score 10. */
  scores: number[]
  /** Series finished per year (all time) or per month (one year). Months are '01' to '12'. */
  finished: { by: 'year' | 'month'; rows: { key: string; count: number }[] }
  /** Null when one year is chosen: a status has no date. */
  statuses: Record<WatchStatus, number> | null
  /** Completed series with no finish date, so they are in no year. */
  completedWithoutDate: number
}

export const KIND_INFO: Record<ShowKind, { title: string; description: string }> = {
  anime: { title: 'Anime', description: 'Animation made in Japan.' },
  tv: { title: 'TV Shows', description: 'Every series that is not anime.' },
}

// One season of a series, from GET /api/series. Season 0 is TMDB's "Specials".
export interface SeasonInfo {
  seasonNumber: number
  name: string | null
  /** 'YYYY-MM-DD' */
  airDate: string | null
  episodeCount: number
  /** The episode numbers you have watched in this season, ascending. */
  watched: number[]
}

// Everything the page of one series needs, from GET /api/series.
export interface SeriesData {
  entry: LibraryEntry
  synopsis: string | null
  seasons: SeasonInfo[]
}

// One change to your ticks, as the series page makes it: tick or untick some episodes of one season, or the whole season.
export interface WatchOp {
  season: number
  /** The episode numbers to change, or 'all' for every episode of the season. */
  episodes: number[] | 'all'
  /** true = mark as watched, false = mark as not watched. */
  watched: boolean
}

// What the Worker answers after a change to your ticks: your entry and the seasons, as GET /api/series shows them.
export interface WatchedResponse {
  entry: LibraryEntry
  seasons: SeasonInfo[]
}

// One episode of a season, from GET /api/series/episodes.
export interface EpisodeInfo {
  episodeNumber: number
  name: string | null
  /** 'YYYY-MM-DD' */
  airDate: string | null
  runtimeMin: number | null
}
