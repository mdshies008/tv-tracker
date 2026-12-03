import PageHeader from '../components/PageHeader'

const ALL_TIME_STATS = ['Series', 'Episodes', 'Hours watched', 'Mean score']

export default function StatsPage() {
  const thisYear = new Date().getFullYear()

  return (
    <>
      <PageHeader title="Stats" subtitle="Your all-time and yearly numbers." />

      <section>
        <h2>All time</h2>
        <div className="grid">
          {ALL_TIME_STATS.map((label) => (
            <div className="card stat" key={label}>
              <span className="stat-value">—</span>
              <span className="muted">{label}</span>
            </div>
          ))}
        </div>
      </section>

      <section>
        <div className="section-head">
          <h2>By year</h2>
          <select disabled aria-label="Year">
            <option>{thisYear}</option>
          </select>
        </div>
        <div className="grid">
          {ALL_TIME_STATS.map((label) => (
            <div className="card stat" key={label}>
              <span className="stat-value">—</span>
              <span className="muted">{label}</span>
            </div>
          ))}
        </div>
      </section>
    </>
  )
}
