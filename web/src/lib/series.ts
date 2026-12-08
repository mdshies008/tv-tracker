import { AIR_STATUS_LABELS, type LibraryEntry, type SeasonInfo } from './types'

// Small helpers for the series page (and the library rows that link to it).

// "2008 · Ended · 62 episodes"
export function describeEntry(entry: LibraryEntry): string {
  const parts: string[] = []
  if (entry.year !== null) parts.push(String(entry.year))
  if (entry.airStatus) parts.push(AIR_STATUS_LABELS[entry.airStatus])
  if (entry.totalEpisodes) parts.push(episodeCountText(entry.totalEpisodes))
  return parts.join(' · ')
}

// "1 episode", "12 episodes"
export function episodeCountText(count: number): string {
  return `${count} ${count === 1 ? 'episode' : 'episodes'}`
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

// '2008-01-20' -> "20 Jan 2008". Written out by hand, so the day never shifts with the time zone.
// Returns null for no date (or anything that is not a 'YYYY-MM-DD' date).
export function formatDate(date: string | null): string | null {
  const match = date === null ? null : /^(\d{4})-(\d{2})-(\d{2})$/.exec(date)
  if (!match) return null
  const month = MONTHS[Number(match[2]) - 1]
  return month ? `${Number(match[3])} ${month} ${match[1]}` : null
}

// "Season 3" (or the name TMDB gives it); season 0 is always "Specials".
export function seasonTitle(season: SeasonInfo): string {
  if (season.seasonNumber === 0) return 'Specials'
  return season.name ?? `Season ${season.seasonNumber}`
}

// The seasons that count towards your progress (1 and up), and the Specials (season 0), if the series has any.
export function splitSeasons(seasons: SeasonInfo[]): { regular: SeasonInfo[]; specials: SeasonInfo | null } {
  return {
    regular: seasons.filter((season) => season.seasonNumber > 0),
    specials: seasons.find((season) => season.seasonNumber === 0) ?? null,
  }
}
