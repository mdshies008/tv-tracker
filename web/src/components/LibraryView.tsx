import { useState } from 'react'
import { Link } from 'react-router-dom'
import PageHeader from './PageHeader'
import { KIND_INFO, WATCH_STATUSES, type ShowKind, type WatchStatus } from '../lib/types'

type Filter = WatchStatus | 'all'

interface LibraryViewProps {
  kind: ShowKind
}

// Shared by the Anime and TV Shows tabs. Both libraries look the same for now;
// if they diverge later, split this into two components.
export default function LibraryView({ kind }: LibraryViewProps) {
  const [filter, setFilter] = useState<Filter>('all')
  const info = KIND_INFO[kind]

  return (
    <>
      <PageHeader title={info.title} subtitle={`Your library. ${info.description}`} />

      <div className="chips" role="group" aria-label="Filter by status">
        <button
          type="button"
          className="chip"
          aria-pressed={filter === 'all'}
          onClick={() => setFilter('all')}
        >
          All
        </button>
        {WATCH_STATUSES.map((s) => (
          <button
            key={s.value}
            type="button"
            className="chip"
            aria-pressed={filter === s.value}
            onClick={() => setFilter(s.value)}
          >
            {s.label}
          </button>
        ))}
      </div>

      <section className="card empty">
        <h2>Nothing here yet</h2>
        <p className="muted">
          Your {info.title.toLowerCase()} will show up here once you add some.
        </p>
        <Link className="btn" to="/search">
          Search &amp; Import
        </Link>
      </section>
    </>
  )
}
