import PageHeader from '../components/PageHeader'

// Placeholder list. The real list of import sources is decided in the import step.
const IMPORT_SOURCES = [
  { id: 'mal', name: 'MyAnimeList', note: 'Anime list export' },
  { id: 'anilist', name: 'AniList', note: 'Anime list export' },
  { id: 'trakt', name: 'Trakt', note: 'TV show history' },
]

export default function SearchImportPage() {
  return (
    <>
      <PageHeader title="Search & Import" subtitle="Find a series to add, or bring in a list from another site." />

      <section className="card">
        <h2>Search</h2>
        <div className="form-row">
          <input type="search" placeholder="Search for a series…" disabled aria-label="Search for a series" />
          <select disabled aria-label="Kind">
            <option>Anime and TV Shows</option>
            <option>Anime only</option>
            <option>TV Shows only</option>
          </select>
        </div>
        <p className="hint">Series only. Movies are never added to the database.</p>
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
