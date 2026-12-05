import type { ShowKind } from './classify'
import { WATCH_STATUSES, type WatchStatus } from './library'

// The numbers on the Stats tab. Everything here reads only the signed-in user's own library_entries.

export type StatsKind = ShowKind | 'all'

export interface StatsQuery {
  kind: StatsKind
  /** A calendar year (1900 to 2100), or null for all time. */
  year: number | null
}

export interface Stats {
  scope: { kind: StatsKind; year: number | null }
  /** Years in which the user finished (completed, with a finish date) something, newest first. Any kind. */
  years: number[]
  totals: {
    /** Series in this scope. */
    series: number
    /** How many of them are marked Completed. */
    completed: number
    episodes: number
    /** Minutes watched: episodes watched times the series' episode length. Series without a known length add nothing. */
    minutes: number
    /** Series with watched episodes but no known episode length (so they are missing from `minutes`). */
    unknownRuntime: number
    rated: number
    /** Plain average of the scores, or null when nothing is rated. */
    averageScore: number | null
  }
  /** How many series got each score; index 0 is score 1, index 9 is score 10. */
  scores: number[]
  /** Series finished per year (all time) or per month (one year). */
  finished: { by: 'year' | 'month'; rows: { key: string; count: number }[] }
  /** The library by status. Only for all time, because a status has no date. Null for a single year. */
  statuses: Record<WatchStatus, number> | null
  /** Completed series that have no finish date: they cannot appear in any year. */
  completedWithoutDate: number
}

interface Filter {
  sql: string
  values: (string | number)[]
}

// "WHERE ..." for the user's own entries, of one kind (or all), and, for a year, only the series
// marked Completed with a finish date in that year. Only fixed text goes into the SQL; every value is bound.
function entryFilter(userId: string, kind: StatsKind, year: number | null): Filter {
  const parts = ['l.user_id = ?']
  const values: (string | number)[] = [userId]
  if (kind !== 'all') {
    parts.push('s.kind = ?')
    values.push(kind)
  }
  if (year !== null) {
    // Dates are 'YYYY-MM-DD' text, so comparing them as text is comparing them as dates.
    parts.push("l.status = 'completed'", 'l.finished_at >= ?', 'l.finished_at < ?')
    values.push(`${year}-01-01`, `${year + 1}-01-01`)
  }
  return { sql: `WHERE ${parts.join(' AND ')}`, values }
}

const FROM = 'FROM library_entries l JOIN shows s ON s.id = l.show_id'

interface TotalsRow {
  series: number
  completed: number | null
  episodes: number | null
  minutes: number | null
  unknown_runtime: number | null
  rated: number
  avg_score: number | null
}

// A chart of years with a gap year in the middle should show that year as 0, as long as that stays a short list.
const MAX_FILLED_YEARS = 60

function yearRows(counts: Map<string, number>): { key: string; count: number }[] {
  const years = [...counts.keys()].map(Number).filter((y) => Number.isInteger(y))
  if (years.length === 0) return []
  const first = Math.min(...years)
  const last = Math.max(...years)
  const list = last - first + 1 <= MAX_FILLED_YEARS ? Array.from({ length: last - first + 1 }, (_, i) => first + i) : years.sort((a, b) => a - b)
  return list.map((y) => ({ key: String(y), count: counts.get(String(y)) ?? 0 }))
}

function monthRows(counts: Map<string, number>): { key: string; count: number }[] {
  return Array.from({ length: 12 }, (_, i) => {
    const key = String(i + 1).padStart(2, '0')
    return { key, count: counts.get(key) ?? 0 }
  })
}

export async function getStats(env: Env, userId: string, query: StatsQuery): Promise<Stats> {
  const { kind, year } = query
  const picked = entryFilter(userId, kind, year)
  const anyYear = entryFilter(userId, kind, null)

  const byMonth = year !== null
  // For one year, `picked` already means "completed in that year". For all time, ask for completed with a date.
  const finishedFilter: Filter = byMonth
    ? picked
    : { sql: `${anyYear.sql} AND l.status = 'completed' AND l.finished_at IS NOT NULL`, values: anyYear.values }
  const period = byMonth ? 'substr(l.finished_at, 6, 2)' : 'substr(l.finished_at, 1, 4)'

  // One batch = one consistent snapshot of the database for all six questions.
  const [totalsRes, scoresRes, finishedRes, statusRes, undatedRes, yearsRes] = await env.DB.batch([
    env.DB.prepare(
      `SELECT COUNT(*) AS series,
              SUM(CASE WHEN l.status = 'completed' THEN 1 ELSE 0 END) AS completed,
              SUM(l.episodes_watched) AS episodes,
              SUM(CASE WHEN s.episode_runtime_min IS NOT NULL THEN l.episodes_watched * s.episode_runtime_min END) AS minutes,
              SUM(CASE WHEN s.episode_runtime_min IS NULL AND l.episodes_watched > 0 THEN 1 ELSE 0 END) AS unknown_runtime,
              COUNT(l.score) AS rated,
              AVG(l.score) AS avg_score
       ${FROM} ${picked.sql}`,
    ).bind(...picked.values),
    env.DB.prepare(`SELECT l.score AS score, COUNT(*) AS n ${FROM} ${picked.sql} AND l.score IS NOT NULL GROUP BY l.score`).bind(
      ...picked.values,
    ),
    env.DB.prepare(`SELECT ${period} AS period, COUNT(*) AS n ${FROM} ${finishedFilter.sql} GROUP BY period`).bind(
      ...finishedFilter.values,
    ),
    env.DB.prepare(`SELECT l.status AS status, COUNT(*) AS n ${FROM} ${anyYear.sql} GROUP BY l.status`).bind(...anyYear.values),
    env.DB.prepare(
      `SELECT COUNT(*) AS n ${FROM} ${anyYear.sql} AND l.status = 'completed' AND l.finished_at IS NULL`,
    ).bind(...anyYear.values),
    env.DB.prepare(
      `SELECT DISTINCT substr(finished_at, 1, 4) AS y FROM library_entries
       WHERE user_id = ? AND status = 'completed' AND finished_at IS NOT NULL ORDER BY y DESC`,
    ).bind(userId),
  ])

  // An aggregate query always returns exactly one row; SUM() of nothing is NULL, which means 0 here.
  const totalsRow = (totalsRes.results as TotalsRow[])[0]
  const totals = {
    series: totalsRow?.series ?? 0,
    completed: totalsRow?.completed ?? 0,
    episodes: totalsRow?.episodes ?? 0,
    minutes: totalsRow?.minutes ?? 0,
    unknownRuntime: totalsRow?.unknown_runtime ?? 0,
    rated: totalsRow?.rated ?? 0,
    averageScore: totalsRow?.avg_score ?? null,
  }

  const scores: number[] = Array.from({ length: 10 }, () => 0)
  for (const row of scoresRes.results as { score: number; n: number }[]) {
    if (Number.isInteger(row.score) && row.score >= 1 && row.score <= 10) scores[row.score - 1] = row.n
  }

  const periodCounts = new Map<string, number>()
  for (const row of finishedRes.results as { period: string; n: number }[]) periodCounts.set(row.period, row.n)

  const statuses = Object.fromEntries(WATCH_STATUSES.map((status) => [status, 0])) as Record<WatchStatus, number>
  for (const row of statusRes.results as { status: WatchStatus; n: number }[]) {
    if (row.status in statuses) statuses[row.status] = row.n
  }

  const years = (yearsRes.results as { y: string }[]).map((row) => Number(row.y)).filter((y) => Number.isInteger(y))

  return {
    scope: { kind, year },
    years,
    totals,
    scores,
    finished: byMonth ? { by: 'month', rows: monthRows(periodCounts) } : { by: 'year', rows: yearRows(periodCounts) },
    statuses: byMonth ? null : statuses,
    completedWithoutDate: (undatedRes.results as { n: number }[])[0]?.n ?? 0,
  }
}