import type { ShowKind } from './classify'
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
  /** ISO 8601 timestamp (UTC). */
  addedAt: string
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
  added_at: string
}

const ENTRY_SELECT = `
  SELECT s.id AS show_id, s.kind, s.title, s.original_title, s.poster_url, s.first_air_date,
         s.air_status, s.total_episodes, l.status, l.created_at AS added_at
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

/** Changes the watch status. Returns false if the user has no such entry. */
export async function setStatus(env: Env, userId: string, showId: number, status: WatchStatus): Promise<boolean> {
  const result = await env.DB.prepare(
    `UPDATE library_entries SET status = ?, updated_at = datetime('now') WHERE user_id = ? AND show_id = ?`,
  )
    .bind(status, userId, showId)
    .run()
  return result.meta.changes > 0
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