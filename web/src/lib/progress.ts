import type { EntryPatch, LibraryEntry, WatchStatus } from './types'

/** Today's date on this computer as 'YYYY-MM-DD'. Not UTC: just after midnight here it can still be "yesterday" in UTC. */
export function localToday(now: Date = new Date()): string {
  const month = String(now.getMonth() + 1).padStart(2, '0')
  const day = String(now.getDate()).padStart(2, '0')
  return `${now.getFullYear()}-${month}-${day}`
}

// What to save when you pick a new status. Besides the status itself it fills in the obvious blanks:
//   Watching  -> start date = today, if there is none yet
//   Completed -> finish date = today, if there is none yet; episodes watched = the total, if TMDB knows it
// Anything you already entered is never overwritten, and the dates are never put out of order.
export function statusChangePatch(entry: LibraryEntry, status: WatchStatus, today: string): EntryPatch {
  const patch: EntryPatch = { status }

  if (status === 'watching' && entry.startedAt === null && (entry.finishedAt === null || today <= entry.finishedAt)) {
    patch.startedAt = today
  }

  if (status === 'completed') {
    if (entry.finishedAt === null && (entry.startedAt === null || entry.startedAt <= today)) {
      patch.finishedAt = today
    }
    if (entry.totalEpisodes && entry.episodesWatched < entry.totalEpisodes) {
      patch.episodesWatched = entry.totalEpisodes
    }
  }

  return patch
}