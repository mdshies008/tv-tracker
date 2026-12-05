import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext'
import BarChart, { type BarRow } from '../components/BarChart'
import PageHeader from '../components/PageHeader'
import SignInNotice from '../components/SignInNotice'
import { describeStatsError, getStats } from '../lib/api'
import { formatCount, formatHours, formatScore, periodLabel, seriesCount } from '../lib/statsFormat'
import { KIND_INFO, WATCH_STATUSES, type Stats, type StatsKind } from '../lib/types'

const KIND_CHOICES: { value: StatsKind; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'tv', label: KIND_INFO.tv.title },
  { value: 'anime', label: KIND_INFO.anime.title },
]

function Tile({ value, label, note }: { value: string; label: string; note?: string }) {
  return (
    <div className="card stat">
      <span className="stat-value">{value}</span>
      <span className="muted">{label}</span>
      {note && <span className="stat-note">{note}</span>}
    </div>
  )
}

function StatsBody({ data, stale }: { data: Stats; stale: boolean }) {
  const { totals, scope, finished, statuses } = data
  const year = scope.year

  // What the rest of this block says, written out so the numbers are not a mystery.
  const notes: string[] = []
  notes.push(
    year === null
      ? 'Episodes and hours count everything you have logged, including shows you are still watching.'
      : `Series marked Completed with a finish date in ${year}.`,
  )
  if (totals.unknownRuntime > 0) {
    notes.push(`Hours leave out ${seriesCount(totals.unknownRuntime)} whose episode length is not known.`)
  }
  if (data.completedWithoutDate > 0) {
    const n = data.completedWithoutDate
    notes.push(
      `${seriesCount(n)} marked Completed ${n === 1 ? 'has' : 'have'} no finish date, so ${n === 1 ? 'it is' : 'they are'} in no year. Add the dates in your library.`,
    )
  }

  const heading = (year === null ? 'All time' : `Finished in ${year}`) + (scope.kind === 'all' ? '' : ` · ${KIND_INFO[scope.kind].title}`)

  if (totals.series === 0) {
    return (
      <div className={stale ? 'stats-body is-stale' : 'stats-body'} aria-busy={stale}>
        <section className="card empty">
          <h2>{year === null ? 'Nothing to count yet' : `Nothing finished in ${year}`}</h2>
          <p className="muted">
            {year === null
              ? 'Add some series and your numbers will show up here.'
              : 'Mark a series Completed with a finish date in that year and it will be counted.'}
          </p>
          {year === null && scope.kind === 'anime' && <p className="hint">Anime search and adding come in a later step.</p>}
          {year === null && (
            <Link className="btn" to="/search">
              Search &amp; Import
            </Link>
          )}
          {notes.slice(1).map((note) => (
            <p className="hint" key={note}>
              {note}
            </p>
          ))}
        </section>
      </div>
    )
  }

  const finishedRows: BarRow[] = finished.rows.map((row) => {
    const label = periodLabel(finished.by, row.key)
    return { key: row.key, label, value: row.count, title: `${label}: ${seriesCount(row.count)}` }
  })

  // Best score first, like a rating histogram.
  const scoreRows: BarRow[] = data.scores
    .map((count, index) => ({ key: String(index + 1), label: String(index + 1), value: count, title: `Score ${index + 1}: ${seriesCount(count)}` }))
    .reverse()

  const statusRows: BarRow[] | null = statuses
    ? WATCH_STATUSES.map((status) => ({
        key: status.value,
        label: status.label,
        value: statuses[status.value],
        title: `${status.label}: ${seriesCount(statuses[status.value])}`,
      }))
    : null

  return (
    <div className={stale ? 'stats-body is-stale' : 'stats-body'} aria-busy={stale}>
      <section>
        <h2>{heading}</h2>
        <div className="grid">
          <Tile value={formatCount(totals.completed)} label="Series completed" />
          <Tile value={formatCount(totals.episodes)} label="Episodes watched" />
          <Tile value={formatHours(totals.minutes)} label="Hours watched" />
          <Tile
            value={formatScore(totals.averageScore)}
            label="Average score"
            note={totals.rated > 0 ? `from ${formatCount(totals.rated)} rated` : 'nothing rated yet'}
          />
        </div>
        {notes.map((note) => (
          <p className="hint" key={note}>
            {note}
          </p>
        ))}
      </section>

      <section className="card">
        <h2>{finished.by === 'month' ? 'Series finished per month' : 'Series finished per year'}</h2>
        {finishedRows.every((row) => row.value === 0) ? (
          <p className="muted">
            {year === null
              ? 'Nothing finished yet. Set a finish date on a completed series and it shows up here.'
              : `Nothing finished in ${year}.`}
          </p>
        ) : (
          <BarChart label={finished.by === 'month' ? `Series finished per month in ${year}` : 'Series finished per year'} rows={finishedRows} />
        )}
      </section>

      <section className="card">
        <h2>Scores</h2>
        {totals.rated === 0 ? (
          <p className="muted">No scores yet. Rate a series in your library and it shows up here.</p>
        ) : (
          <BarChart label="Series per score" rows={scoreRows} />
        )}
      </section>

      {statusRows && (
        <section className="card">
          <h2>Library by status</h2>
          <BarChart label="Series per status" rows={statusRows} />
        </section>
      )}
    </div>
  )
}

type Result = {
  year: number | null
  kind: StatsKind
  outcome: { ok: true; data: Stats } | { ok: false; message: string }
}

function StatsView() {
  const thisYear = new Date().getFullYear()
  const [year, setYear] = useState<number | null>(null)
  const [kind, setKind] = useState<StatsKind>('all')
  const [result, setResult] = useState<Result | null>(null)
  const [knownYears, setKnownYears] = useState<number[]>([])
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    getStats(year, kind, controller.signal)
      .then((data) => {
        if (controller.signal.aborted) return
        setResult({ year, kind, outcome: { ok: true, data } })
        setKnownYears(data.years)
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted) setResult({ year, kind, outcome: { ok: false, message: describeStatsError(err) } })
      })
    return () => controller.abort()
  }, [year, kind, attempt])

  function retry() {
    setResult(null)
    setAttempt((n) => n + 1)
  }

  // The years you have finished something in, plus this year, plus whatever is selected right now.
  const yearOptions = [...new Set([...knownYears, thisYear, ...(year === null ? [] : [year])])].sort((a, b) => b - a)

  // The answer on screen is either for the current choices, or the previous one (dimmed) while the new one loads.
  const isCurrent = result !== null && result.year === year && result.kind === kind

  let content
  if (result === null || (!result.outcome.ok && !isCurrent)) {
    content = (
      <section className="card">
        <p className="muted">Loading your stats…</p>
      </section>
    )
  } else if (!result.outcome.ok) {
    content = (
      <section className="card">
        <h2>Couldn't load your stats</h2>
        <p className="error-text">{result.outcome.message}</p>
        <button type="button" className="btn" onClick={retry}>
          Try again
        </button>
      </section>
    )
  } else {
    content = <StatsBody data={result.outcome.data} stale={!isCurrent} />
  }

  return (
    <>
      <div className="filters">
        <label className="field">
          <span className="muted">Period</span>
          <select value={year === null ? 'all' : String(year)} onChange={(event) => setYear(event.target.value === 'all' ? null : Number(event.target.value))}>
            <option value="all">All time</option>
            {yearOptions.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
        </label>
        <div className="chips" role="group" aria-label="Show type">
          {KIND_CHOICES.map((choice) => (
            <button key={choice.value} type="button" className="chip" aria-pressed={kind === choice.value} onClick={() => setKind(choice.value)}>
              {choice.label}
            </button>
          ))}
        </div>
      </div>
      {content}
    </>
  )
}

export default function StatsPage() {
  const { state } = useAuth()

  return (
    <>
      <PageHeader title="Stats" subtitle="Your all-time and yearly numbers." />
      {state.status === 'signed-in' ? (
        <StatsView />
      ) : (
        <section className="card">
          <SignInNotice action="see your stats" />
        </section>
      )}
    </>
  )
}