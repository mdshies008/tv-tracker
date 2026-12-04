import { useEffect, useRef, useState, type ChangeEvent, type FocusEvent, type KeyboardEvent } from 'react'
import { describeLibraryError, removeFromLibrary, updateEntry } from '../lib/api'
import { localToday, statusChangePatch } from '../lib/progress'
import { AIR_STATUS_LABELS, WATCH_STATUSES, type EntryPatch, type LibraryEntry } from '../lib/types'

const SCORES = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]
const SAVE_DELAY_MS = 700

// "2008 · Ended · 62 episodes"
function describeEntry(entry: LibraryEntry): string {
  const parts: string[] = []
  if (entry.year !== null) parts.push(String(entry.year))
  if (entry.airStatus) parts.push(AIR_STATUS_LABELS[entry.airStatus])
  if (entry.totalEpisodes) parts.push(`${entry.totalEpisodes} ${entry.totalEpisodes === 1 ? 'episode' : 'episodes'}`)
  return parts.join(' · ')
}

// A complete date the server will accept ('YYYY-MM-DD', year 1900 to 2100).
function isSavableDate(text: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false
  const year = Number(text.slice(0, 4))
  return year >= 1900 && year <= 2100
}

interface DateFieldProps {
  label: string
  title: string
  value: string | null
  disabled: boolean
  onCommit: (value: string | null) => void
}

// A date box that saves a moment after you stop changing it (or when you leave it).
// Browsers report half-typed dates as real ones (typing the year "2026" passes through year 0002), so saving
// on every change would send junk.
function DateField({ label, title, value, disabled, onCommit }: DateFieldProps) {
  const [draft, setDraft] = useState(value ?? '')
  const timer = useRef<number | null>(null)

  useEffect(
    () => () => {
      if (timer.current !== null) window.clearTimeout(timer.current)
    },
    [],
  )

  function cancelTimer() {
    if (timer.current !== null) {
      window.clearTimeout(timer.current)
      timer.current = null
    }
  }

  function commit(text: string) {
    if (text === '') {
      if (value !== null) onCommit(null)
    } else if (isSavableDate(text)) {
      if (text !== value) onCommit(text)
    }
  }

  function onChange(event: ChangeEvent<HTMLInputElement>) {
    const text = event.target.value
    setDraft(text)
    cancelTimer()
    timer.current = window.setTimeout(() => commit(text), SAVE_DELAY_MS)
  }

  function onBlur(event: FocusEvent<HTMLInputElement>) {
    cancelTimer()
    const text = event.target.value
    if (text === '' || isSavableDate(text)) commit(text)
    else setDraft(value ?? '') // not a usable date: go back to what is saved
  }

  return (
    <label className="field">
      <span className="muted">{label}</span>
      <input
        type="date"
        value={draft}
        disabled={disabled}
        min="1900-01-01"
        max="2100-12-31"
        aria-label={`${label} date of ${title}`}
        onChange={onChange}
        onBlur={onBlur}
        onKeyDown={(event: KeyboardEvent<HTMLInputElement>) => {
          if (event.key === 'Enter') event.currentTarget.blur()
        }}
      />
    </label>
  )
}

interface LibraryEntryRowProps {
  entry: LibraryEntry
  onChanged: (entry: LibraryEntry) => void
  onRemoved: (showId: number) => void
}

export default function LibraryEntryRow({ entry, onChanged, onRemoved }: LibraryEntryRowProps) {
  const [busy, setBusy] = useState(false)
  // What you just changed, shown while it is being saved. If saving fails it goes away and the old values come back.
  const [pending, setPending] = useState<EntryPatch | null>(null)
  const [error, setError] = useState<string | null>(null)

  const shown = { ...entry, ...pending }
  const meta = describeEntry(entry)

  async function save(patch: EntryPatch) {
    setBusy(true)
    setPending(patch)
    setError(null)
    try {
      onChanged(await updateEntry(entry.showId, patch))
    } catch (err: unknown) {
      setError(describeLibraryError(err))
    } finally {
      setPending(null)
      setBusy(false)
    }
  }

  function changeStatus(event: ChangeEvent<HTMLSelectElement>) {
    const next = WATCH_STATUSES.find((status) => status.value === event.target.value)
    if (!next || next.value === entry.status) return
    void save(statusChangePatch(entry, next.value, localToday()))
  }

  function changeScore(event: ChangeEvent<HTMLSelectElement>) {
    const score = event.target.value === '' ? null : Number(event.target.value)
    if (score !== entry.score) void save({ score })
  }

  // Saves the typed number when you leave the box or press Enter.
  function commitEpisodes(input: HTMLInputElement) {
    const text = input.value.trim()
    if (text === String(shown.episodesWatched)) return
    if (!/^\d{1,6}$/.test(text)) {
      setError('Episodes watched must be a whole number, 0 or more.')
      input.value = String(shown.episodesWatched)
      return
    }
    void save({ episodesWatched: Number(text) })
  }

  async function remove() {
    if (!window.confirm(`Remove “${entry.title}” from your library?`)) return

    setBusy(true)
    setError(null)
    try {
      await removeFromLibrary(entry.showId)
      onRemoved(entry.showId)
    } catch (err: unknown) {
      setError(describeLibraryError(err))
      setBusy(false)
    }
  }

  return (
    <li className="result">
      {entry.posterUrl ? (
        <img className="poster" src={entry.posterUrl} alt="" width={68} height={102} loading="lazy" />
      ) : (
        <div className="poster poster-empty" aria-hidden="true">
          No poster
        </div>
      )}
      <div className="result-body">
        <h3 className="result-title">{entry.title}</h3>
        {entry.originalTitle && <p className="result-meta">{entry.originalTitle}</p>}
        {meta && <p className="result-meta">{meta}</p>}

        <div className="result-actions">
          <select
            value={shown.status}
            disabled={busy}
            onChange={changeStatus}
            aria-label={`Status of ${entry.title}`}
          >
            {WATCH_STATUSES.map((status) => (
              <option key={status.value} value={status.value}>
                {status.label}
              </option>
            ))}
          </select>
          <select
            value={shown.score ?? ''}
            disabled={busy}
            onChange={changeScore}
            aria-label={`Score for ${entry.title}`}
          >
            <option value="">Not rated</option>
            {SCORES.map((score) => (
              <option key={score} value={score}>
                {score}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="btn btn-secondary btn-small"
            disabled={busy}
            onClick={() => void remove()}
            aria-label={`Remove ${entry.title}`}
          >
            Remove
          </button>
        </div>

        <div className="result-actions">
          <label className="field">
            <span className="muted">Episodes</span>
            <input
              key={shown.episodesWatched}
              className="input-small"
              type="text"
              inputMode="numeric"
              defaultValue={shown.episodesWatched}
              disabled={busy}
              aria-label={`Episodes watched of ${entry.title}`}
              onBlur={(event) => commitEpisodes(event.currentTarget)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') event.currentTarget.blur()
              }}
            />
            {entry.totalEpisodes ? <span className="muted">/ {entry.totalEpisodes}</span> : null}
          </label>
          <button
            type="button"
            className="btn btn-secondary btn-small"
            disabled={busy}
            onClick={() => void save({ episodesWatched: entry.episodesWatched + 1 })}
            aria-label={`Add one watched episode of ${entry.title}`}
          >
            +1
          </button>
        </div>

        <div className="result-actions">
          <DateField
            key={`start-${shown.startedAt ?? ''}`}
            label="Started"
            title={entry.title}
            value={shown.startedAt}
            disabled={busy}
            onCommit={(startedAt) => void save({ startedAt })}
          />
          <DateField
            key={`finish-${shown.finishedAt ?? ''}`}
            label="Finished"
            title={entry.title}
            value={shown.finishedAt}
            disabled={busy}
            onCommit={(finishedAt) => void save({ finishedAt })}
          />
        </div>

        {error && <p className="error-text">{error}</p>}
      </div>
    </li>
  )
}