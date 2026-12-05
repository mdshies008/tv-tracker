import { formatCount } from '../lib/statsFormat'

export interface BarRow {
  key: string
  label: string
  value: number
  /** Shown when you hover the row. */
  title?: string
}

// A horizontal bar chart made from a real table, so every number is readable text (no hovering needed)
// and a screen reader reads it as rows. One colour, bars grow from the left edge, the count sits at the tip.
export default function BarChart({ label, rows }: { label: string; rows: BarRow[] }) {
  const max = Math.max(0, ...rows.map((row) => row.value))

  return (
    <table className="bar-chart" aria-label={label}>
      <tbody>
        {rows.map((row) => (
          <tr key={row.key} title={row.title}>
            <th scope="row">{row.label}</th>
            <td>
              <div className="bar-area">
                {row.value > 0 && (
                  <span
                    className="bar"
                    aria-hidden="true"
                    style={{ width: `calc((100% - var(--bar-value-room)) * ${row.value / max})` }}
                  />
                )}
                <span className="bar-value">{formatCount(row.value)}</span>
              </div>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}