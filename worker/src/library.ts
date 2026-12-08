import type { ShowKind } from './classify'
import { formatWatched, listSeasons, withFirstEpisodes } from './series'
import type { AirStatus, ShowDetails } from './tmdb'

// Database helpers for the shared catalogue (`shows`) and each user's library (`library_entries`).
// Every query on library_entries filters by the signed-in user's id. Never skip that.

export const WATCH_STATUSES = ['watching', 'completed', 'on_hold', 'dropped', 'plan_to_watch'] as const
export type WatchStatus = (typeof WATCH_STATUSES)[number]

/** What a newly added series starts as. */
export const DEFAULT_STATUS: WatchStatus = 'plan_to_watch'

export function isWatchStatus(value: unknown): value is WatchStatus {
  return typeof value === 'string' && (WATCH_STATUSES as readonly string[]).includes(value)
}

// One series in someone's library, as the API shows it.
export interface LibraryEntry {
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

// The things a user may change on one of their entries. A missing key means "leave it alone";
// null (for score and the dates) means "clear it".
export interface EntryPatch {
  status?: WatchStatus
  episodesWatched?: number
  score?: number | null
  startedAt?: string | null
  finishedAt?: string | null
}

interface EntryRow {
  show_id: number
  kind: ShowKind
  title: string
  original_title: string | null
  poster_url: string | null
  first_air_date: string | null
  air_status: AirStatus | null
  total_episodes: number | null
  status: WatchStatus
  episodes_watched: number
  score: number | null
  started_at: string | null
  finished_at: string | null
  added_at: string
}

const ENTRY_SELECT = `
  SELECT s.id AS show_id, s.kind, s.title, s.original_title, s.poster_url, s.first_air_date,
         s.air_status, s.total_episodes, l.status, l.episodes_watched, l.score, l.started_at, l.finished_at,
         l.created_at AS added_at
  FROM library_entries l
  JOIN shows s ON s.id = l.show_id`

function toEntry(row: EntryRow): LibraryEntry {
  return {
    showId: row.show_id,
    kind: row.kind,
    title: row.title,
    originalTitle: row.original_title,
    year: row.first_air_date ? Number(row.first_air_date.slice(0, 4)) : null,
    posterUrl: row.poster_url,
    airStatus: row.air_status,
    totalEpisodes: row.total_episodes,
    status: row.status,
    episodesWatched: row.episodes_watched,
    score: row.score,
    startedAt: row.started_at,
    finishedAt: row.finished_at,
    // SQLite stores 'YYYY-MM-DD HH:MM:SS' in UTC; turn it into a proper ISO timestamp.
    addedAt: `${row.added_at.replace(' ', 'T')}Z`,
  }
}

/** The user's library, newest first. Pass a kind to get only one half. */
export async function listEntries(env: Env, userId: string, kind?: ShowKind): Promise<LibraryEntry[]> {
  const where = kind ? 'WHERE l.user_id = ? AND s.kind = ?' : 'WHERE l.user_id = ?'
  const values = kind ? [userId, kind] : [userId]
  const { results } = await env.DB.prepare(
    `${ENTRY_SELECT} ${where} ORDER BY l.created_at DESC, s.title COLLATE NOCASE`,
  )
    .bind(...values)
    .all<EntryRow>()
  return results.map(toEntry)
}

export async function getEntry(env: Env, userId: string, showId: number): Promise<LibraryEntry | null> {
  const row = await env.DB.prepare(`${ENTRY_SELECT} WHERE l.user_id = ? AND l.show_id = ?`)
    .bind(userId, showId)
    .first<EntryRow>()
  return row ? toEntry(row) : null
}

/** The most series one account can hold (both halves together), so no account can grow without limit. */
export const MAX_LIBRARY_ENTRIES = 3000

/** How many series the user has in total. Cheaper than countEntries, because it does not need the catalogue. */
export async function totalEntries(env: Env, userId: string): Promise<number> {
  const row = await env.DB.prepare('SELECT COUNT(*) AS total FROM library_entries WHERE user_id = ?')
    .bind(userId)
    .first<{ total: number }>()
  return row ? row.total : 0
}

/** How many series the user has in each half. */
export async function countEntries(env: Env, userId: string): Promise<Record<ShowKind, number>> {
  const { results } = await env.DB.prepare(
    `SELECT s.kind, COUNT(*) AS total
     FROM library_entries l
     JOIN shows s ON s.id = l.show_id
     WHERE l.user_id = ?
     GROUP BY s.kind`,
  )
    .bind(userId)
    .all<{ kind: ShowKind; total: number }>()

  const counts: Record<ShowKind, number> = { anime: 0, tv: 0 }
  for (const row of results) counts[row.kind] = row.total
  return counts
}

/** The catalogue id of a series we already know, found by its id on another site. */
export async function findShowId(env: Env, provider: string, externalId: string): Promise<number | null> {
  const row = await env.DB.prepare('SELECT show_id FROM show_external_ids WHERE provider = ? AND external_id = ?')
    .bind(provider, externalId)
    .first<{ show_id: number }>()
  return row ? row.show_id : null
}

/** Adds a series to the shared catalogue and returns its catalogue id. */
export async function insertShow(env: Env, provider: string, externalId: string, show: ShowDetails): Promise<number> {
  try {
    // One batch = one transaction: the series and its outside id are saved together or not at all.
    const [inserted] = await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO shows (kind, title, original_title, synopsis, poster_url, first_air_date, air_status,
                            total_episodes, episode_runtime_min)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).bind(
        show.kind,
        show.title,
        show.originalTitle,
        show.synopsis,
        show.posterUrl,
        show.firstAirDate,
        show.airStatus,
        show.totalEpisodes,
        show.episodeRuntimeMin,
      ),
      env.DB.prepare(
        'INSERT INTO show_external_ids (provider, external_id, show_id) VALUES (?, ?, last_insert_rowid())',
      ).bind(provider, externalId),
    ])
    const id = inserted.meta.last_row_id
    if (Number.isInteger(id) && id > 0) return id
  } catch (err) {
    // If two people add the same new series at the same moment, the second batch is rejected
    // (the outside id must be unique) and rolled back. The series exists now, so just use it.
    const existing = await findShowId(env, provider, externalId)
    if (existing === null) throw err
    return existing
  }

  const id = await findShowId(env, provider, externalId)
  if (id === null) throw new Error('series was saved but cannot be found')
  return id
}

/** Puts a series in the user's library. Returns false if it was already there. */
export async function addEntry(env: Env, userId: string, showId: number): Promise<boolean> {
  const result = await env.DB.prepare(
    `INSERT INTO library_entries (user_id, show_id, status) VALUES (?, ?, ?)
     ON CONFLICT (user_id, show_id) DO NOTHING`,
  )
    .bind(userId, showId, DEFAULT_STATUS)
    .run()
  return result.meta.changes > 0
}

export type UpdateResult = 'updated' | 'not_found' | 'dates_out_of_order'

/** Changes the fields in `patch` on the user's own entry. Everything else stays as it was. */
export async function updateEntry(env: Env, userId: string, showId: number, patch: EntryPatch): Promise<UpdateResult> {
  const current = await env.DB.prepare(
    'SELECT started_at, finished_at, watched FROM library_entries WHERE user_id = ? AND show_id = ?',
  )
    .bind(userId, showId)
    .first<{ started_at: string | null; finished_at: string | null; watched: string | null }>()
  if (!current) return 'not_found'

  // A series can't be finished before it was started. ('YYYY-MM-DD' sorts correctly as plain text.)
  const startedAt = patch.startedAt !== undefined ? patch.startedAt : current.started_at
  const finishedAt = patch.finishedAt !== undefined ? patch.finishedAt : current.finished_at
  if (startedAt !== null && finishedAt !== null && finishedAt < startedAt) return 'dates_out_of_order'

  // Column names come from this fixed list, never from the request.
  const sets: string[] = []
  const values: (string | number | null)[] = []
  if (patch.status !== undefined) {
    sets.push('status = ?')
    values.push(patch.status)
  }
  if (patch.episodesWatched !== undefined) {
    sets.push('episodes_watched = ?')
    values.push(patch.episodesWatched)
    // A number typed here means "the first N episodes, in order". When the seasons are known, the ticked episodes
    // follow it, so the count and the episode list on the series page can never disagree.
    // (A series whose page was never opened has no seasons yet and keeps just the count.)
    const seasons = await listSeasons(env, showId)
    if (seasons.length > 0) {
      sets.push('watched = ?')
      values.push(formatWatched(withFirstEpisodes(seasons, current.watched, patch.episodesWatched)))
    }
  }
  if (patch.score !== undefined) {
    sets.push('score = ?')
    values.push(patch.score)
  }
  if (patch.startedAt !== undefined) {
    sets.push('started_at = ?')
    values.push(patch.startedAt)
  }
  if (patch.finishedAt !== undefined) {
    sets.push('finished_at = ?')
    values.push(patch.finishedAt)
  }
  sets.push("updated_at = datetime('now')")

  await env.DB.prepare(`UPDATE library_entries SET ${sets.join(', ')} WHERE user_id = ? AND show_id = ?`)
    .bind(...values, userId, showId)
    .run()
  return 'updated'
}

/** Takes a series out of the user's library. The shared catalogue keeps it for everyone else. */
export async function removeEntry(env: Env, userId: string, showId: number): Promise<void> {
  await env.DB.prepare('DELETE FROM library_entries WHERE user_id = ? AND show_id = ?').bind(userId, showId).run()
}

/** Which of these outside ids (for example TMDB ids) are already in the user's library. */
export async function findOwnedExternalIds(
  env: Env,
  userId: string,
  provider: string,
  externalIds: string[],
): Promise<Set<string>> {
  if (externalIds.length === 0) return new Set()
  const placeholders = externalIds.map(() => '?').join(', ')
  const { results } = await env.DB.prepare(
    `SELECT e.external_id
     FROM show_external_ids e
     JOIN library_entries l ON l.show_id = e.show_id
     WHERE l.user_id = ? AND e.provider = ? AND e.external_id IN (${placeholders})`,
  )
    .bind(userId, provider, ...externalIds)
    .all<{ external_id: string }>()
  return new Set(results.map((row) => row.external_id))
}
