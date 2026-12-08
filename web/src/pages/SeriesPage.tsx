import { useEffect, useRef, useState, type SyntheticEvent } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext'
import SignInNotice from '../components/SignInNotice'
import { describeSeriesError, getSeasonEpisodes, getSeries, setWatchedEpisodes } from '../lib/api'
import { localToday } from '../lib/progress'
import {
  applyWatchOp,
  describeEntry,
  episodeCountText,
  formatDate,
  isUnaired,
  regularWatchedCount,
  seasonTitle,
  splitSeasons,
} from '../lib/series'
import {
  KIND_INFO,
  WATCH_STATUSES,
  type EpisodeInfo,
  type LibraryEntry,
  type SeasonInfo,
  type SeriesData,
  type WatchOp,
} from '../lib/types'
import { WatchedSaver } from '../lib/watchedSaver'

type SeriesLoad =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; data: SeriesData }

type EpisodesLoad =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; episodes: EpisodeInfo[] }

interface SeasonProps {
  showId: number
  season: SeasonInfo
  today: string
  /** Called for every tick; the page shows it at once and saves it a moment later. */
  onChange: (op: WatchOp) => void
}

// One season: a closed box with the numbers on its title line. The first time it is opened, the episode titles
// and air dates are fetched. The numbered list shows straight away, so a slow or failed fetch costs only the titles.
// Each episode has a tick box, and the box has a button that ticks (or unticks) the whole season.
function Season({ showId, season, today, onChange }: SeasonProps) {
  const [opened, setOpened] = useState(false)
  const [load, setLoad] = useState<EpisodesLoad>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    if (!opened) return
    const controller = new AbortController()
    getSeasonEpisodes(showId, season.seasonNumber, controller.signal)
      .then((episodes) => {
        if (!controller.signal.aborted) setLoad({ status: 'ready', episodes })
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted) setLoad({ status: 'error', message: describeSeriesError(err) })
      })
    return () => controller.abort()
  }, [opened, attempt, showId, season.seasonNumber])

  function onToggle(event: SyntheticEvent<HTMLDetailsElement>) {
    if (event.currentTarget.open) setOpened(true)
  }

  function retry() {
    setLoad({ status: 'loading' })
    setAttempt((n) => n + 1)
  }

  const title = seasonTitle(season)
  const year = season.airDate ? season.airDate.slice(0, 4) : null
  const watched = new Set(season.watched)
  const details = load.status === 'ready' ? new Map(load.episodes.map((episode) => [episode.episodeNumber, episode])) : null
  const numbers = Array.from({ length: season.episodeCount }, (_, index) => index + 1)

  // "Mark season watched" ticks the episodes that have aired. Which ones have is only known once the titles are
  // loaded (if they cannot be loaded, every episode counts).
  const target = details ? numbers.filter((number) => !isUnaired(details.get(number)?.airDate, today)) : numbers
  const allDone = target.length > 0 && target.every((number) => watched.has(number))

  function markSeason() {
    if (allDone) onChange({ season: season.seasonNumber, episodes: 'all', watched: false })
    else if (target.length === numbers.length) onChange({ season: season.seasonNumber, episodes: 'all', watched: true })
    else onChange({ season: season.seasonNumber, episodes: target, watched: true })
  }

  return (
    <details className="season" onToggle={onToggle}>
      <summary>
        <span className="season-name">{title}</span>
        <span className="season-count">
          {episodeCountText(season.episodeCount)}
          {year ? ` · ${year}` : ''}
        </span>
        <span className="season-meter">
          <progress value={season.watched.length} max={season.episodeCount} aria-label={`Watched in ${title}`} />
          <span>
            {season.watched.length} / {season.episodeCount}
          </span>
        </span>
      </summary>

      {load.status === 'loading' && <p className="hint">Loading episode titles…</p>}
      {load.status === 'error' && (
        <p className="error-text">
          {load.message}{' '}
          <button type="button" className="btn btn-secondary btn-small" onClick={retry}>
            Try again
          </button>
        </p>
      )}

      <div className="season-actions">
        <button
          type="button"
          className="btn btn-secondary btn-small"
          disabled={load.status === 'loading' || target.length === 0}
          onClick={markSeason}
        >
          {allDone ? 'Mark season unwatched' : 'Mark season watched'}
        </button>
      </div>

      <ol className="episode-list">
        {numbers.map((number) => {
          const info = details?.get(number)
          const airDate = formatDate(info?.airDate ?? null)
          const unaired = isUnaired(info?.airDate, today)
          const meta = [
            airDate ? (unaired ? `Airs ${airDate}` : airDate) : null,
            info?.runtimeMin ? `${info.runtimeMin} min` : null,
          ]
            .filter(Boolean)
            .join(' · ')
          return (
            <li key={number} className={unaired ? 'episode is-unaired' : 'episode'}>
              <label className="episode-check">
                <input
                  type="checkbox"
                  checked={watched.has(number)}
                  onChange={(event) => onChange({ season: season.seasonNumber, episodes: [number], watched: event.target.checked })}
                  aria-label={`Mark episode ${number} of ${title} as watched`}
                />
              </label>
              <span className="episode-number">{number}</span>
              <span className="episode-title">{info ? (info.name ?? `Episode ${number}`) : ''}</span>
              {meta && <span className="episode-meta">{meta}</span>}
            </li>
          )
        })}
      </ol>
    </details>
  )
}

// "Watching · 10 / 62 episodes · Score 8 · Started 20 Jan 2008 · Finished 3 Feb 2008"
function describeProgress(entry: LibraryEntry): string {
  const status = WATCH_STATUSES.find((s) => s.value === entry.status)?.label ?? entry.status
  const parts = [status]
  parts.push(entry.totalEpisodes ? `${entry.episodesWatched} / ${entry.totalEpisodes} episodes` : `${entry.episodesWatched} episodes`)
  if (entry.score !== null) parts.push(`Score ${entry.score}`)
  const started = formatDate(entry.startedAt)
  const finished = formatDate(entry.finishedAt)
  if (started) parts.push(`Started ${started}`)
  if (finished) parts.push(`Finished ${finished}`)
  return parts.join(' · ')
}

function Series({ showId }: { showId: number }) {
  const [load, setLoad] = useState<SeriesLoad>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)
  // True while ticks are waiting to be saved or on their way.
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  const saver = useRef<WatchedSaver | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    getSeries(showId, controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) setLoad({ status: 'ready', data })
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted) setLoad({ status: 'error', message: describeSeriesError(err) })
      })
    return () => controller.abort()
  }, [showId, attempt])

  // Ticks are shown at once and saved together a moment later (see lib/watchedSaver.ts).
  useEffect(() => {
    const controller = new AbortController()
    const active: WatchedSaver = new WatchedSaver({
      send: (ops) => setWatchedEpisodes(showId, ops),
      onBusy: setSaving,
      // Everything is saved: show the series exactly as the server has it now.
      onSaved: (response) => {
        setLoad((current) =>
          current.status === 'ready' ? { status: 'ready', data: { ...current.data, entry: response.entry, seasons: response.seasons } } : current,
        )
      },
      // A save failed: say so, and go back to what the server really has.
      onFailed: (err) => {
        setSaveError(`${describeSeriesError(err)} Your last changes may not have been saved.`)
        getSeries(showId, controller.signal).then(
          (data) => {
            // Only when nothing newer is on its way (otherwise that save brings the truth itself).
            if (!controller.signal.aborted && active.idle) setLoad({ status: 'ready', data })
          },
          () => {
            // The server cannot be reached at all: the message above says that the changes may be lost.
          },
        )
      },
    })
    saver.current = active

    // Leaving the page (or the tab going into the background) saves what is waiting without further delay.
    function saveNow() {
      if (document.visibilityState === 'hidden') active.flush()
    }
    function saveOnLeave() {
      active.flush()
    }
    document.addEventListener('visibilitychange', saveNow)
    window.addEventListener('pagehide', saveOnLeave)

    return () => {
      document.removeEventListener('visibilitychange', saveNow)
      window.removeEventListener('pagehide', saveOnLeave)
      active.flush()
      active.detach()
      controller.abort()
      saver.current = null
    }
  }, [showId])

  function retry() {
    setLoad({ status: 'loading' })
    setAttempt((n) => n + 1)
  }

  // One tick: shown at once, saved with the next batch.
  function change(op: WatchOp) {
    setSaveError(null)
    setLoad((current) => {
      if (current.status !== 'ready') return current
      const seasons = applyWatchOp(current.data.seasons, op)
      return {
        status: 'ready',
        data: { ...current.data, seasons, entry: { ...current.data.entry, episodesWatched: regularWatchedCount(seasons) } },
      }
    })
    saver.current?.add(op)
  }

  if (load.status === 'loading') {
    return (
      <section className="card">
        <p className="muted">Loading the series…</p>
      </section>
    )
  }

  if (load.status === 'error') {
    return (
      <section className="card">
        <h2>Couldn't load this series</h2>
        <p className="error-text">{load.message}</p>
        <button type="button" className="btn" onClick={retry}>
          Try again
        </button>{' '}
        <Link className="btn btn-secondary" to="/tv">
          TV Shows
        </Link>{' '}
        <Link className="btn btn-secondary" to="/anime">
          Anime
        </Link>
      </section>
    )
  }

  const { entry, synopsis, seasons } = load.data
  const kindInfo = KIND_INFO[entry.kind]
  const { regular, specials } = splitSeasons(seasons)
  const regularTotal = regular.reduce((sum, season) => sum + season.episodeCount, 0)
  const regularWatched = regularWatchedCount(regular)
  const today = localToday()
  const meta = describeEntry(entry)

  return (
    <>
      <p className="back-link">
        <Link to={`/${entry.kind}`}>← {kindInfo.title}</Link>
      </p>

      <section className="card series-head">
        {entry.posterUrl ? (
          <img className="poster poster-large" src={entry.posterUrl} alt="" width={100} height={150} />
        ) : (
          <div className="poster poster-large poster-empty" aria-hidden="true">
            No poster
          </div>
        )}
        <div className="series-info">
          <h1 className="series-title">{entry.title}</h1>
          {entry.originalTitle && <p className="result-meta">{entry.originalTitle}</p>}
          <p className="result-meta">
            <span className="badge badge-kind">{kindInfo.title}</span>
            {meta ? ` ${meta}` : ''}
          </p>
          {synopsis && <p className="series-synopsis">{synopsis}</p>}
          <p className="series-progress">{describeProgress(entry)}</p>
          <p className="hint">
            Change your status, score and dates in your <Link to={`/${entry.kind}`}>{kindInfo.title.toLowerCase()} library</Link>.
          </p>
        </div>
      </section>

      <section className="card">
        <div className="section-head">
          <h2>Seasons</h2>
          <span className="section-head-side">
            <span className="save-note" role="status">
              {saving ? 'Saving…' : ''}
            </span>
            {regular.length > 0 && (
              <span className="muted">
                {regularWatched} / {regularTotal} episodes
              </span>
            )}
          </span>
        </div>
        {saveError && (
          <p className="error-text" role="alert">
            {saveError}
          </p>
        )}
        {regular.length === 0 ? (
          <p className="muted">TMDB has no season information for this series yet.</p>
        ) : (
          <>
            <p className="hint">Open a season and tick the episodes you have watched.</p>
            {regular.map((season) => (
              <Season key={season.seasonNumber} showId={showId} season={season} today={today} onChange={change} />
            ))}
          </>
        )}
      </section>

      {specials && (
        <section className="card">
          <div className="section-head">
            <h2>Specials</h2>
            <span className="save-note">{saving ? 'Saving…' : ''}</span>
          </div>
          {saveError && <p className="error-text">{saveError}</p>}
          <p className="hint">Specials are not part of your episode count or your stats, but you can still tick the ones you have seen.</p>
          <Season showId={showId} season={specials} today={today} onChange={change} />
        </section>
      )}
    </>
  )
}

// The page of one series in your library: its seasons, each one opening into its episodes.
export default function SeriesPage() {
  const { state } = useAuth()
  const { showId: param } = useParams()
  const showId = param !== undefined && /^[1-9]\d{0,14}$/.test(param) ? Number(param) : null

  if (state.status !== 'signed-in') {
    return (
      <section className="card">
        <SignInNotice action="see this series" />
      </section>
    )
  }

  if (showId === null) {
    return (
      <section className="card">
        <h2>Series not found</h2>
        <p className="muted">That is not a valid series address.</p>
        <Link className="btn" to="/tv">
          TV Shows
        </Link>{' '}
        <Link className="btn btn-secondary" to="/anime">
          Anime
        </Link>
      </section>
    )
  }

  return <Series key={showId} showId={showId} />
}
