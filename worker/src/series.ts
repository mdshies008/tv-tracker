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
  /** The user's ticked episodes as stored (see formatWatched), or null if they never ticked one individually. */
  watched: string | null
}

interface ContextRow {
  synopsis: string | null
  seasons_synced_at: string | null
  air_status: AirStatus | null
  tmdb_id: string | null
  watched: string | null
}

/** The series, but only if it is in this user's library. Null otherwise (so nobody can look at what others track). */
export async function getSeriesContext(env: Env, userId: string, showId: number): Promise<SeriesContext | null> {
  const row = await env.DB.prepare(
    `SELECT s.synopsis, s.seasons_synced_at, s.air_status, e.external_id AS tmdb_id, l.watched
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
    watched: row.watched,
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

// ---------- watched episodes ----------
//
// What a user has watched is kept as ranges per season in one text (library_entries.watched), for example
// '1:1-12,14;2:1-3;0:2'. See migration 0004 for why. The functions below turn that text into sets of episode numbers
// and back, apply changes to the sets, and are the only place that knows the format.

/** Season number -> the episode numbers watched in that season. Season 0 is the Specials. */
export type WatchedMap = Map<number, Set<number>>

/** A longer text than this is refused, so one entry can never grow without limit. */
export const MAX_WATCHED_TEXT = 100_000

/**
 * Reads the stored text. Anything that does not belong to this series (an unknown season, an episode beyond the
 * season's episode count, broken pieces) is skipped, so a season that shrank on TMDB can never break the page.
 */
export function parseWatched(text: string, seasons: SeasonInfo[]): WatchedMap {
  const counts = new Map(seasons.map((season) => [season.seasonNumber, season.episodeCount]))
  const watched: WatchedMap = new Map()
  for (const part of text.split(';')) {
    const colon = part.indexOf(':')
    if (colon < 0) continue
    const seasonText = part.slice(0, colon)
    if (!/^\d{1,4}$/.test(seasonText)) continue
    const season = Number(seasonText)
    const count = counts.get(season)
    if (count === undefined) continue

    const episodes = watched.get(season) ?? new Set<number>()
    for (const range of part.slice(colon + 1).split(',')) {
      const match = /^(\d{1,5})(?:-(\d{1,5}))?$/.exec(range)
      if (!match) continue
      const from = Number(match[1])
      const to = match[2] === undefined ? from : Number(match[2])
      if (from < 1 || to < from) continue
      for (let number = from; number <= Math.min(to, count); number++) episodes.add(number)
    }
    if (episodes.size > 0) watched.set(season, episodes)
  }
  return watched
}

/** The text to store: seasons ascending, episodes folded into ranges. An empty map is ''. */
export function formatWatched(watched: WatchedMap): string {
  const parts: string[] = []
  for (const season of [...watched.keys()].sort((a, b) => a - b)) {
    const numbers = [...(watched.get(season) ?? [])].sort((a, b) => a - b)
    if (numbers.length === 0) continue
    const ranges: string[] = []
    let start = -1
    let previous = -1
    for (const number of numbers) {
      if (start === -1) {
        start = number
        previous = number
      } else if (number === previous + 1) {
        previous = number
      } else {
        ranges.push(start === previous ? String(start) : `${start}-${previous}`)
        start = number
        previous = number
      }
    }
    ranges.push(start === previous ? String(start) : `${start}-${previous}`)
    parts.push(`${season}:${ranges.join(',')}`)
  }
  return parts.join(';')
}

/** The first `count` episodes of the regular seasons (1 and up), season by season. The Specials are never included. */
export function firstEpisodes(seasons: SeasonInfo[], count: number): WatchedMap {
  const watched: WatchedMap = new Map()
  let remaining = count
  for (const season of seasons) {
    if (season.seasonNumber === 0 || remaining <= 0) continue
    const take = Math.min(remaining, season.episodeCount)
    watched.set(season.seasonNumber, new Set(Array.from({ length: take }, (_, index) => index + 1)))
    remaining -= take
  }
  return watched
}

/**
 * What the user has watched right now. With no stored text (never ticked individually) the single episode count is
 * read as "the first N episodes, in order".
 */
export function effectiveWatched(seasons: SeasonInfo[], stored: string | null, episodesWatched: number): WatchedMap {
  return stored === null ? firstEpisodes(seasons, episodesWatched) : parseWatched(stored, seasons)
}

/**
 * The result of typing a number in the library: the first N episodes in order. Ticks on the Specials are kept,
 * because the number never included them.
 */
export function withFirstEpisodes(seasons: SeasonInfo[], stored: string | null, count: number): WatchedMap {
  const watched = firstEpisodes(seasons, count)
  if (stored !== null) {
    const specials = parseWatched(stored, seasons).get(0)
    if (specials) watched.set(0, specials)
  }
  return watched
}

/** How many regular (season 1 and up) episodes are in the map. This is the number stored as `episodes_watched`. */
export function regularCount(watched: WatchedMap): number {
  let total = 0
  for (const [season, episodes] of watched) {
    if (season > 0) total += episodes.size
  }
  return total
}

/** One change to the ticks: these episodes of one season, or the whole season, watched or not. */
export interface WatchOp {
  season: number
  watched: boolean
  episodes: number[] | 'all'
}

/** Applies one change to the map. The caller has already checked the season and the episode numbers. */
export function applyOp(seasons: SeasonInfo[], watched: WatchedMap, op: WatchOp): void {
  const info = seasons.find((season) => season.seasonNumber === op.season)
  if (!info) return
  const episodes = watched.get(op.season) ?? new Set<number>()
  const numbers = op.episodes === 'all' ? Array.from({ length: info.episodeCount }, (_, index) => index + 1) : op.episodes
  for (const number of numbers) {
    if (op.watched) episodes.add(number)
    else episodes.delete(number)
  }
  if (episodes.size > 0) watched.set(op.season, episodes)
  else watched.delete(op.season)
}

/** The first regular episode that is not watched yet, or null when they all are. */
export function nextUnwatched(seasons: SeasonInfo[], watched: WatchedMap): { season: number; episode: number } | null {
  for (const season of seasons) {
    if (season.seasonNumber === 0) continue
    const episodes = watched.get(season.seasonNumber)
    for (let episode = 1; episode <= season.episodeCount; episode++) {
      if (!episodes || !episodes.has(episode)) return { season: season.seasonNumber, episode }
    }
  }
  return null
}

/** A season as the series page gets it: the season itself plus the episode numbers the user has watched. */
export interface SeasonView extends SeasonInfo {
  /** Episode numbers, ascending. */
  watched: number[]
}

export function seasonViews(seasons: SeasonInfo[], watched: WatchedMap): SeasonView[] {
  return seasons.map((season) => ({
    ...season,
    watched: [...(watched.get(season.seasonNumber) ?? [])].sort((a, b) => a - b),
  }))
}

// ---------- storing the ticks ----------

/** What a library entry holds about ticks right now. */
export interface WatchedState {
  watched: string | null
  episodesWatched: number
}

export async function getWatchedState(env: Env, userId: string, showId: number): Promise<WatchedState | null> {
  const row = await env.DB.prepare(
    'SELECT watched, episodes_watched FROM library_entries WHERE user_id = ? AND show_id = ?',
  )
    .bind(userId, showId)
    .first<{ watched: string | null; episodes_watched: number }>()
  return row ? { watched: row.watched, episodesWatched: row.episodes_watched } : null
}

/**
 * Stores new ticks and the matching count, but only if the entry still holds what the caller started from
 * (`expected`). Returns false when somebody else changed it in between, so the caller can start over from the new
 * state instead of overwriting the other change.
 */
export async function saveWatched(
  env: Env,
  userId: string,
  showId: number,
  next: { text: string; count: number },
  expected: WatchedState,
): Promise<boolean> {
  const result = await env.DB.prepare(
    `UPDATE library_entries
     SET watched = ?, episodes_watched = ?, updated_at = datetime('now')
     WHERE user_id = ? AND show_id = ? AND watched IS ? AND episodes_watched = ?`,
  )
    .bind(next.text, next.count, userId, showId, expected.watched, expected.episodesWatched)
    .run()
  return result.meta.changes > 0
}

/** "+1" for a series whose seasons are not known yet: just count one more, as before seasons existed. */
export async function bumpEpisodesWatched(env: Env, userId: string, showId: number): Promise<void> {
  await env.DB.prepare(
    `UPDATE library_entries
     SET episodes_watched = episodes_watched + 1, updated_at = datetime('now')
     WHERE user_id = ? AND show_id = ? AND watched IS NULL AND episodes_watched < 100000`,
  )
    .bind(userId, showId)
    .run()
}
