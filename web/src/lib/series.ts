import { AIR_STATUS_LABELS, type LibraryEntry, type SeasonInfo, type WatchOp } from './types'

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

// Shows a change to your ticks on the seasons you already have, without waiting for the server (which applies the
// same rule: episodes the season does not have are ignored). Returns new seasons; the ones passed in are not touched.
export function applyWatchOp(seasons: SeasonInfo[], op: WatchOp): SeasonInfo[] {
  return seasons.map((season) => {
    if (season.seasonNumber !== op.season) return season
    const numbers = op.episodes === 'all' ? Array.from({ length: season.episodeCount }, (_, index) => index + 1) : op.episodes
    const watched = new Set(season.watched)
    for (const number of numbers) {
      if (!Number.isInteger(number) || number < 1 || number > season.episodeCount) continue
      if (op.watched) watched.add(number)
      else watched.delete(number)
    }
    return { ...season, watched: [...watched].sort((a, b) => a - b) }
  })
}

// How many episodes you have watched in the seasons that count (1 and up); the Specials are never counted.
export function regularWatchedCount(seasons: SeasonInfo[]): number {
  return seasons.reduce((sum, season) => (season.seasonNumber > 0 ? sum + season.watched.length : sum), 0)
}

// An episode is "unaired" when TMDB gives it an air date after today ('YYYY-MM-DD' strings compare correctly).
export function isUnaired(airDate: string | null | undefined, today: string): boolean {
  return airDate != null && airDate > today
}
