import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext'
import PageHeader from '../components/PageHeader'
import { describeSearchError, searchShows } from '../lib/api'
import type { SearchResult } from '../lib/types'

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

function ResultItem({ result }: { result: SearchResult }) {
  const meta = [result.year, result.originalTitle].filter((part) => part !== null).join(' · ')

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
        {meta && <p className="result-meta">{meta}</p>}
        <p className="result-overview">{result.overview || 'No description available.'}</p>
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

  return (
    <>
      <form className="form-row" role="search" onSubmit={onSubmit}>
        <input
          type="search"
          value={text}
          onChange={(event) => setText(event.target.value)}
          placeholder="Search for a TV series…"
          aria-label="Search for a TV series"
          maxLength={MAX_QUERY_LENGTH}
          autoComplete="off"
        />
        <button type="submit" className="btn" disabled={!canSearch}>
          {search.status === 'loading' ? 'Searching…' : 'Search'}
        </button>
      </form>
      <p className="hint">
        TV series only. Movies are never added. Japanese anime has its own database, and its search comes in a later
        step.
      </p>

      <div aria-live="polite">
        {search.status === 'error' && <p className="error-text">{search.message}</p>}

        {search.status === 'done' &&
          (search.results.length === 0 ? (
            <p className="muted search-note">No TV series found for “{search.query}”.</p>
          ) : (
            <ul className="result-list">
              {search.results.map((result) => (
                <ResultItem key={result.tmdbId} result={result} />
              ))}
            </ul>
          ))}
      </div>
    </>
  )
}

export default function SearchImportPage() {
  const { state } = useAuth()

  let searchContent: ReactNode
  if (state.status === 'signed-in') {
    searchContent = <SearchBox />
  } else if (state.status === 'loading') {
    searchContent = <p className="muted">Checking your sign-in…</p>
  } else if (state.status === 'error') {
    searchContent = <p className="muted">Couldn't check your sign-in. Open the Profile tab to try again.</p>
  } else {
    searchContent = (
      <p className="muted">
        <Link to="/profile">Sign in</Link> to search for series and add them to your library.
      </p>
    )
  }

  return (
    <>
      <PageHeader title="Search & Import" subtitle="Find a series to add, or bring in a list from another site." />

      <section className="card">
        <h2>Search</h2>
        {searchContent}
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