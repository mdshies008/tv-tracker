import { useEffect, useState, type ChangeEvent } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext'
import { describeLibraryError, getLibrary, removeFromLibrary, setEntryStatus } from '../lib/api'
import {
  AIR_STATUS_LABELS,
  KIND_INFO,
  WATCH_STATUSES,
  type LibraryEntry,
  type ShowKind,
  type WatchStatus,
} from '../lib/types'
import PageHeader from './PageHeader'
import SignInNotice from './SignInNotice'

type Filter = WatchStatus | 'all'

type LoadState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; entries: LibraryEntry[] }

// "2008 · Ended · 62 episodes"
function describeEntry(entry: LibraryEntry): string {
  const parts: string[] = []
  if (entry.year !== null) parts.push(String(entry.year))
  if (entry.airStatus) parts.push(AIR_STATUS_LABELS[entry.airStatus])
  if (entry.totalEpisodes) parts.push(`${entry.totalEpisodes} ${entry.totalEpisodes === 1 ? 'episode' : 'episodes'}`)
  return parts.join(' · ')
}

interface EntryRowProps {
  entry: LibraryEntry
  onChanged: (entry: LibraryEntry) => void
  onRemoved: (showId: number) => void
}

function EntryRow({ entry, onChanged, onRemoved }: EntryRowProps) {
  const [busy, setBusy] = useState(false)
  // The status you just picked, shown while it is being saved.
  const [pending, setPending] = useState<WatchStatus | null>(null)
  const [error, setError] = useState<string | null>(null)
  const meta = describeEntry(entry)

  async function changeStatus(event: ChangeEvent<HTMLSelectElement>) {
    const next = WATCH_STATUSES.find((status) => status.value === event.target.value)
    if (!next || next.value === entry.status) return

    setBusy(true)
    setPending(next.value)
    setError(null)
    try {
      onChanged(await setEntryStatus(entry.showId, next.value))
    } catch (err: unknown) {
      setError(describeLibraryError(err))
    } finally {
      setPending(null)
      setBusy(false)
    }
  }

  async function remove() {
    if (!window.confirm(`Remove “${entry.title}” from your library?`)) return

    setBusy(true)
    setError(null)
    try {
      await removeFromLibrary(entry.showId)
      onRemoved(entry.showId)
    } catch (err: unknown) {
      setError(describeLibraryError(err))
      setBusy(false)
    }
  }

  return (
    <li className="result">
      {entry.posterUrl ? (
        <img className="poster" src={entry.posterUrl} alt="" width={68} height={102} loading="lazy" />
      ) : (
        <div className="poster poster-empty" aria-hidden="true">
          No poster
        </div>
      )}
      <div className="result-body">
        <h3 className="result-title">{entry.title}</h3>
        {entry.originalTitle && <p className="result-meta">{entry.originalTitle}</p>}
        {meta && <p className="result-meta">{meta}</p>}
        <div className="result-actions">
          <select
            value={pending ?? entry.status}
            disabled={busy}
            onChange={(event) => void changeStatus(event)}
            aria-label={`Status of ${entry.title}`}
          >
            {WATCH_STATUSES.map((status) => (
              <option key={status.value} value={status.value}>
                {status.label}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="btn btn-secondary btn-small"
            disabled={busy}
            onClick={() => void remove()}
            aria-label={`Remove ${entry.title}`}
          >
            Remove
          </button>
          {error && <p className="error-text">{error}</p>}
        </div>
      </div>
    </li>
  )
}

function Library({ kind }: { kind: ShowKind }) {
  const [load, setLoad] = useState<LoadState>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)
  const [filter, setFilter] = useState<Filter>('all')
  const info = KIND_INFO[kind]

  useEffect(() => {
    const controller = new AbortController()
    getLibrary(kind, controller.signal)
      .then((entries) => {
        if (!controller.signal.aborted) setLoad({ status: 'ready', entries })
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted) setLoad({ status: 'error', message: describeLibraryError(err) })
      })
    return () => controller.abort()
  }, [kind, attempt])

  function retry() {
    setLoad({ status: 'loading' })
    setAttempt((n) => n + 1)
  }

  function replaceEntry(updated: LibraryEntry) {
    setLoad((current) =>
      current.status === 'ready'
        ? { ...current, entries: current.entries.map((e) => (e.showId === updated.showId ? updated : e)) }
        : current,
    )
  }

  function dropEntry(showId: number) {
    setLoad((current) =>
      current.status === 'ready' ? { ...current, entries: current.entries.filter((e) => e.showId !== showId) } : current,
    )
  }

  if (load.status === 'loading') {
    return (
      <section className="card">
        <p className="muted">Loading your library…</p>
      </section>
    )
  }

  if (load.status === 'error') {
    return (
      <section className="card">
        <h2>Couldn't load your library</h2>
        <p className="error-text">{load.message}</p>
        <button type="button" className="btn" onClick={retry}>
          Try again
        </button>
      </section>
    )
  }

  const { entries } = load

  if (entries.length === 0) {
    return (
      <section className="card empty">
        <h2>Nothing here yet</h2>
        <p className="muted">Your {info.title.toLowerCase()} will show up here once you add some.</p>
        {kind === 'anime' && <p className="hint">Anime search and adding come in a later step.</p>}
        <Link className="btn" to="/search">
          Search &amp; Import
        </Link>
      </section>
    )
  }

  const visible = filter === 'all' ? entries : entries.filter((entry) => entry.status === filter)

  return (
    <>
      <div className="chips" role="group" aria-label="Filter by status">
        <button type="button" className="chip" aria-pressed={filter === 'all'} onClick={() => setFilter('all')}>
          All ({entries.length})
        </button>
        {WATCH_STATUSES.map((status) => (
          <button
            key={status.value}
            type="button"
            className="chip"
            aria-pressed={filter === status.value}
            onClick={() => setFilter(status.value)}
          >
            {status.label} ({entries.filter((entry) => entry.status === status.value).length})
          </button>
        ))}
      </div>

      <section className="card">
        {visible.length === 0 ? (
          <p className="muted">Nothing with this status.</p>
        ) : (
          <ul className="result-list library-list">
            {visible.map((entry) => (
              <EntryRow key={entry.showId} entry={entry} onChanged={replaceEntry} onRemoved={dropEntry} />
            ))}
          </ul>
        )}
      </section>
    </>
  )
}

// Shared by the Anime and TV Shows tabs. Both libraries look the same for now;
// if they diverge later, split this into two components.
export default function LibraryView({ kind }: { kind: ShowKind }) {
  const { state } = useAuth()
  const info = KIND_INFO[kind]

  return (
    <>
      <PageHeader title={info.title} subtitle={`Your library. ${info.description}`} />

      {state.status === 'signed-in' ? (
        <Library key={kind} kind={kind} />
      ) : (
        <section className="card">
          <SignInNotice action="see your library" />
        </section>
      )}
    </>
  )
}