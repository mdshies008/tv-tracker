// How the Stats tab writes its numbers. Always English digits, whatever language the browser is set to.

const WHOLE = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 })
const ONE_DECIMAL = new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 })

/** 1234 -> "1,234" */
export function formatCount(n: number): string {
  return WHOLE.format(n)
}

/** Minutes as hours with at most one decimal: 90 -> "1.5", 120 -> "2", 0 -> "0". */
export function formatHours(minutes: number): string {
  return ONE_DECIMAL.format(Math.round(minutes / 6) / 10)
}

/** The average score with one decimal, or a dash when nothing is rated. */
export function formatScore(average: number | null): string {
  return average === null ? '—' : average.toFixed(1)
}

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** The row label for a chart: "03" -> "Mar" for months, a year stays as it is. */
export function periodLabel(by: 'year' | 'month', key: string): string {
  if (by === 'year') return key
  return MONTH_NAMES[Number(key) - 1] ?? key
}

/** "1 series", "3 series" (the word does not change). */
export function seriesCount(n: number): string {
  return `${formatCount(n)} series`
}