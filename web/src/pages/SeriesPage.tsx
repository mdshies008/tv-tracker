import { useEffect, useState, type SyntheticEvent } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext'
import SignInNotice from '../components/SignInNotice'
import { describeSeriesError, getSeasonEpisodes, getSeries } from '../lib/api'
import { localToday } from '../lib/progress'
import { describeEntry, episodeCountText, formatDate, seasonTitle, splitSeasons } from '../lib/series'
import {
  KIND_INFO,
  WATCH_STATUSES,
  type EpisodeInfo,
  type LibraryEntry,
  type SeasonInfo,
  type SeriesData,
} from '../lib/types'

type SeriesLoad =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; data: SeriesData }

type EpisodesLoad =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; episodes: EpisodeInfo[] }

// One season: a closed box with the numbers on its title line. The first time it is opened, the episode titles
// and air dates are fetched. The numbered list shows straight away, so a slow or failed fetch costs only the titles.
function Season({ showId, season, today }: { showId: number; season: SeasonInfo; today: string }) {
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

  const isSpecials = season.seasonNumber === 0
  const title = seasonTitle(season)
  const year = season.airDate ? season.airDate.slice(0, 4) : null
  const watched = new Set(season.watched)
  const details = load.status === 'ready' ? new Map(load.episodes.map((episode) => [episode.episodeNumber, episode])) : null
  const numbers = Array.from({ length: season.episodeCount }, (_, index) => index + 1)

  return (
    <details className="season" onToggle={onToggle}>
      <summary>
        <span className="season-name">{title}</span>
        <span className="season-count">
          {episodeCountText(season.episodeCount)}
          {year ? ` · ${year}` : ''}
        </span>
        {!isSpecials && (
          <span className="season-meter">
            <progress value={season.watched.length} max={season.episodeCount} aria-label={`Watched in ${title}`} />
            <span>
              {season.watched.length} / {season.episodeCount}
            </span>
          </span>
        )}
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

      <ol className="episode-list">
        {numbers.map((number) => {
          const info = details?.get(number)
          const airDate = formatDate(info?.airDate ?? null)
          const unaired = info?.airDate != null && info.airDate > today
          const meta = [
            airDate ? (unaired ? `Airs ${airDate}` : airDate) : null,
            info?.runtimeMin ? `${info.runtimeMin} min` : null,
          ]
            .filter(Boolean)
            .join(' · ')
          const isWatched = watched.has(number)
          return (
            <li key={number} className={unaired ? 'episode is-unaired' : 'episode'}>
              <span className="episode-mark">
                {isWatched ? (
                  <span role="img" aria-label="Watched">
                    ✓
                  </span>
                ) : null}
              </span>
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

  function retry() {
    setLoad({ status: 'loading' })
    setAttempt((n) => n + 1)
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
  const regularWatched = regular.reduce((sum, season) => sum + season.watched.length, 0)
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
          {regular.length > 0 && (
            <span className="muted">
              {regularWatched} / {regularTotal} episodes
            </span>
          )}
        </div>
        {regular.length === 0 ? (
          <p className="muted">TMDB has no season information for this series yet.</p>
        ) : (
          regular.map((season) => <Season key={season.seasonNumber} showId={showId} season={season} today={today} />)
        )}
      </section>

      {specials && (
        <section className="card">
          <div className="section-head">
            <h2>Specials</h2>
          </div>
          <p className="hint">Specials are not part of your episode count or your stats.</p>
          <Season showId={showId} season={specials} today={today} />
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
