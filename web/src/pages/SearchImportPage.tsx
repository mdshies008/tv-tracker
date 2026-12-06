import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useAuth } from '../auth/AuthContext'
import PageHeader from '../components/PageHeader'
import SignInNotice from '../components/SignInNotice'
import { addToLibrary, describeLibraryError, describeSearchError, searchShows } from '../lib/api'
import { KIND_INFO, type SearchResult, type ShowKind } from '../lib/types'

const MIN_QUERY_LENGTH = 2
const MAX_QUERY_LENGTH = 100

// Placeholder list. The real list of import sources is decided in the import step.
const IMPORT_SOURCES = [
  { id: 'mal', name: 'MyAnimeList', note: 'Anime list export' },
  { id: 'anilist', name: 'AniList', note: 'Anime list export' },
  { id: 'trakt', name: 'Trakt', note: 'TV show history' },
]

type SearchState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'done'; query: string; results: SearchResult[] }
  | { status: 'error'; message: string }

function ResultItem({ result, onAdded }: { result: SearchResult; onAdded: (tmdbId: number, kind: ShowKind) => void }) {
  const [adding, setAdding] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const meta = [result.year, result.originalTitle].filter((part) => part !== null).join(' · ')
  const kindTitle = KIND_INFO[result.kind].title

  async function add() {
    setAdding(true)
    setError(null)
    try {
      const { entry } = await addToLibrary(result.tmdbId)
      // The Worker has the final say on which half it belongs to, so show the half it was really saved in.
      onAdded(result.tmdbId, entry.kind)
    } catch (err: unknown) {
      setError(describeLibraryError(err))
    } finally {
      setAdding(false)
    }
  }

  return (
    <li className="result">
      {result.posterUrl ? (
        <img className="poster" src={result.posterUrl} alt="" width={68} height={102} loading="lazy" />
      ) : (
        <div className="poster poster-empty" aria-hidden="true">
          No poster
        </div>
      )}
      <div className="result-body">
        <h3 className="result-title">{result.title}</h3>
        <p className="result-meta">
          <span className="badge badge-kind">{kindTitle}</span>
          {meta && ` ${meta}`}
        </p>
        <p className="result-overview">{result.overview || 'No description available.'}</p>
        <div className="result-actions">
          {result.inLibrary ? (
            <span className="badge badge-ok">In your library</span>
          ) : (
            <button type="button" className="btn btn-small" disabled={adding} onClick={() => void add()}>
              {adding ? 'Adding…' : `Add to ${kindTitle}`}
            </button>
          )}
          {error && <p className="error-text">{error}</p>}
        </div>
      </div>
    </li>
  )
}

function SearchBox() {
  const [text, setText] = useState('')
  const [search, setSearch] = useState<SearchState>({ status: 'idle' })
  const controllerRef = useRef<AbortController | null>(null)

  // Cancel a request that is still running when you leave this page.
  useEffect(() => () => controllerRef.current?.abort(), [])

  const query = text.trim()
  const canSearch = query.length >= MIN_QUERY_LENGTH && search.status !== 'loading'

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!canSearch) return

    const controller = new AbortController()
    controllerRef.current = controller
    setSearch({ status: 'loading' })

    searchShows(query, controller.signal)
      .then((results) => {
        if (!controller.signal.aborted) setSearch({ status: 'done', query, results })
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted) setSearch({ status: 'error', message: describeSearchError(err) })
      })
  }

  // After a successful add: flip that result to "In your library" without searching again.
  function markAdded(tmdbId: number, kind: ShowKind) {
    setSearch((current) =>
      current.status === 'done'
        ? {
            ...current,
            results: current.results.map((result) =>
              result.tmdbId === tmdbId ? { ...result, kind, inLibrary: true } : result,
            ),
          }
        : current,
    )
  }

  return (
    <>
      <form className="form-row" role="search" onSubmit={onSubmit}>
        <input
          type="search"
          value={text}
          onChange={(event) => setText(event.target.value)}
          placeholder="Search for a series or anime…"
          aria-label="Search for a series or anime"
          maxLength={MAX_QUERY_LENGTH}
          autoComplete="off"
        />
        <button type="submit" className="btn" disabled={!canSearch}>
          {search.status === 'loading' ? 'Searching…' : 'Search'}
        </button>
      </form>
      <p className="hint">
        TV series and anime only. Movies are never added. Japanese animation goes to your Anime library, everything
        else to TV Shows.
      </p>

      <div aria-live="polite">
        {search.status === 'error' && <p className="error-text">{search.message}</p>}

        {search.status === 'done' &&
          (search.results.length === 0 ? (
            <p className="muted search-note">No series found for “{search.query}”.</p>
          ) : (
            <ul className="result-list">
              {search.results.map((result) => (
                <ResultItem key={result.tmdbId} result={result} onAdded={markAdded} />
              ))}
            </ul>
          ))}
      </div>
    </>
  )
}

export default function SearchImportPage() {
  const { state } = useAuth()

  return (
    <>
      <PageHeader title="Search & Import" subtitle="Find a series to add, or bring in a list from another site." />

      <section className="card">
        <h2>Search</h2>
        {state.status === 'signed-in' ? (
          <SearchBox />
        ) : (
          <SignInNotice action="search for series and add them to your library" />
        )}
      </section>

      <section className="card">
        <h2>Import</h2>
        <ul className="source-list">
          {IMPORT_SOURCES.map((source) => (
            <li key={source.id}>
              <div>
                <strong>{source.name}</strong>
                <div className="muted">{source.note}</div>
              </div>
              <span className="badge">Planned</span>
            </li>
          ))}
        </ul>
      </section>
    </>
  )
}
