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
}

export const KIND_INFO: Record<ShowKind, { title: string; description: string }> = {
  anime: { title: 'Anime', description: 'Animation made in Japan.' },
  tv: { title: 'TV Shows', description: 'Every series that is not anime.' },
}
