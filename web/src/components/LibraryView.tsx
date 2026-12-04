import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext'
import { describeLibraryError, getLibrary } from '../lib/api'
import { KIND_INFO, WATCH_STATUSES, type LibraryEntry, type ShowKind, type WatchStatus } from '../lib/types'
import LibraryEntryRow from './LibraryEntryRow'
import PageHeader from './PageHeader'
import SignInNotice from './SignInNotice'

type Filter = WatchStatus | 'all'

type LoadState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; entries: LibraryEntry[] }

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
              <LibraryEntryRow key={entry.showId} entry={entry} onChanged={replaceEntry} onRemoved={dropEntry} />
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