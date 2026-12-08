import type { AirStatus, SeasonInfo, SeriesSnapshot } from './tmdb'
import { TMDB_TV_PROVIDER } from './tmdb'

// Database helpers for the season list of a series (`show_seasons`, shared by everyone like the rest of the catalogue).
// The seasons of a series are fetched from TMDB the first time somebody opens its page, and again once a day while
// the series is still airing, because new episodes and seasons keep appearing. Finished and cancelled series are
// fetched once and never again.

/** How long the season list of a series that is still airing is trusted. */
const RESYNC_AFTER_MS = 24 * 60 * 60 * 1000

/** What the series page needs to know about a series in the user's library, beyond the library entry itself. */
export interface SeriesContext {
  synopsis: string | null
  /** SQLite's 'YYYY-MM-DD HH:MM:SS' (UTC), or null when the seasons were never fetched. */
  seasonsSyncedAt: string | null
  airStatus: AirStatus | null
  /** The series' id on TMDB, or null if we somehow have none. */
  tmdbId: string | null
}

interface ContextRow {
  synopsis: string | null
  seasons_synced_at: string | null
  air_status: AirStatus | null
  tmdb_id: string | null
}

/** The series, but only if it is in this user's library. Null otherwise (so nobody can look at what others track). */
export async function getSeriesContext(env: Env, userId: string, showId: number): Promise<SeriesContext | null> {
  const row = await env.DB.prepare(
    `SELECT s.synopsis, s.seasons_synced_at, s.air_status, e.external_id AS tmdb_id
     FROM library_entries l
     JOIN shows s ON s.id = l.show_id
     LEFT JOIN show_external_ids e ON e.show_id = s.id AND e.provider = ?
     WHERE l.user_id = ? AND l.show_id = ?`,
  )
    .bind(TMDB_TV_PROVIDER, userId, showId)
    .first<ContextRow>()
  if (!row) return null
  return {
    synopsis: row.synopsis,
    seasonsSyncedAt: row.seasons_synced_at,
    airStatus: row.air_status,
    tmdbId: row.tmdb_id,
  }
}

/** Never fetched, or still airing and not fetched for a day. */
export function needsSync(context: SeriesContext, now: number = Date.now()): boolean {
  if (context.seasonsSyncedAt === null) return true
  if (context.airStatus === 'finished' || context.airStatus === 'cancelled') return false
  const syncedAt = Date.parse(`${context.seasonsSyncedAt.replace(' ', 'T')}Z`)
  return Number.isNaN(syncedAt) || now - syncedAt >= RESYNC_AFTER_MS
}

interface SeasonRow {
  season_number: number
  name: string | null
  air_date: string | null
  episode_count: number
}

/** The seasons we have for a series, Specials (season 0) first. */
export async function listSeasons(env: Env, showId: number): Promise<SeasonInfo[]> {
  const { results } = await env.DB.prepare(
    'SELECT season_number, name, air_date, episode_count FROM show_seasons WHERE show_id = ? ORDER BY season_number',
  )
    .bind(showId)
    .all<SeasonRow>()
  return results.map((row) => ({
    seasonNumber: row.season_number,
    name: row.name,
    airDate: row.air_date,
    episodeCount: row.episode_count,
  }))
}

/**
 * Stores what TMDB says about a series' seasons, replacing the old list. Also refreshes the episode total and
 * the air status from the same answer, so the library shows the same numbers as the series page.
 * A null snapshot means TMDB no longer has the series: nothing changes, but we do not ask again until tomorrow.
 */
export async function saveSnapshot(env: Env, showId: number, snapshot: SeriesSnapshot | null): Promise<void> {
  if (snapshot === null) {
    await env.DB.prepare("UPDATE shows SET seasons_synced_at = datetime('now') WHERE id = ?").bind(showId).run()
    return
  }

  // One batch = one transaction: the old list is never gone without the new one being in place.
  // The seasons travel as one JSON text, so the number of seasons does not matter to D1's limit on bound values.
  await env.DB.batch([
    env.DB.prepare('DELETE FROM show_seasons WHERE show_id = ?').bind(showId),
    env.DB.prepare(
      `INSERT INTO show_seasons (show_id, season_number, name, air_date, episode_count)
       SELECT ?, json_extract(value, '$.seasonNumber'), json_extract(value, '$.name'),
              json_extract(value, '$.airDate'), json_extract(value, '$.episodeCount')
       FROM json_each(?)`,
    ).bind(showId, JSON.stringify(snapshot.seasons)),
    env.DB.prepare(
      `UPDATE shows
       SET seasons_synced_at = datetime('now'),
           total_episodes = COALESCE(?, total_episodes),
           air_status = COALESCE(?, air_status)
       WHERE id = ?`,
    ).bind(snapshot.totalEpisodes, snapshot.airStatus, showId),
  ])
}

/** A season as the series page gets it: the season itself plus the episode numbers the user has watched. */
export interface SeasonView extends SeasonInfo {
  /** Episode numbers, ascending. */
  watched: number[]
}

/**
 * Turns the single "episodes watched" count into per-season progress: the first N episodes, season by season,
 * in order. Specials (season 0) are not part of the count, so they are never marked.
 */
export function seasonViews(seasons: SeasonInfo[], episodesWatched: number): SeasonView[] {
  let remaining = episodesWatched
  return seasons.map((season) => {
    let watchedCount = 0
    if (season.seasonNumber > 0) {
      watchedCount = Math.min(remaining, season.episodeCount)
      remaining -= watchedCount
    }
    return { ...season, watched: Array.from({ length: watchedCount }, (_, index) => index + 1) }
  })
}
