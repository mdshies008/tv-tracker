import { useEffect, useRef, useState, type ChangeEvent, type KeyboardEvent } from 'react'
import { Link } from 'react-router-dom'
import { describeLibraryError, markNextEpisode, removeFromLibrary, updateEntry } from '../lib/api'
import { localToday, statusChangePatch } from '../lib/progress'
import { describeEntry } from '../lib/series'
import { WATCH_STATUSES, type EntryPatch, type LibraryEntry } from '../lib/types'

const SCORES = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]
const SAVE_DELAY_MS = 700

// A complete date the server will accept ('YYYY-MM-DD', year 1900 to 2100).
function isSavableDate(text: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false
  const year = Number(text.slice(0, 4))
  return year >= 1900 && year <= 2100
}

// What a date box holds right now: a date to save, null if it was emptied, or undefined if it is not usable
// (half-typed, or a year the server would refuse).
function readDate(input: HTMLInputElement): string | null | undefined {
  if (input.validity.badInput) return undefined
  if (input.value === '') return null
  return isSavableDate(input.value) ? input.value : undefined
}

interface DateFieldProps {
  label: string
  title: string
  value: string | null
  onCommit: (value: string | null) => void
}

// A date box that saves once you have settled on a date, never while you are still looking for it.
//
// Why it listens to the browser's own 'change' event instead of React's onChange: React's onChange fires on every
// 'input' event, and the calendar popup fires 'input' each time you click a month arrow (the box changes live as you
// browse). Saving then would save the months you only passed through, and the save locks the box, which closes the
// popup. 'change' only comes when you pick a day, click away, or press Today/Clear. Typing fires 'change' for every
// complete in-between value (the year goes through 0002, 0020, 0202...), so a short pause is kept before saving,
// and leaving the box (or Enter) saves straight away.
//
// The box is not controlled by React, so nothing re-renders over it while the popup is open. It only follows
// `value` when that changes from outside (a status change filling in a date, or a failed save going back).
function DateField({ label, title, value, onCommit }: DateFieldProps) {
  const inputRef = useRef<HTMLInputElement>(null)
  // The newest props, for the browser listeners below (which are only attached once).
  const latest = useRef({ value, onCommit })

  useEffect(() => {
    latest.current = { value, onCommit }
  })

  useEffect(() => {
    const input = inputRef.current
    if (input && input.value !== (value ?? '')) input.value = value ?? ''
  }, [value])

  useEffect(() => {
    const input = inputRef.current
    if (!input) return
    const box: HTMLInputElement = input
    let timer: number | null = null

    function cancelTimer() {
      if (timer !== null) {
        window.clearTimeout(timer)
        timer = null
      }
    }

    function commit(date: string | null) {
      if (date !== latest.current.value) latest.current.onCommit(date)
    }

    function onChange() {
      cancelTimer()
      const date = readDate(box)
      if (date === undefined) return // still being typed
      timer = window.setTimeout(() => {
        timer = null
        commit(date)
      }, SAVE_DELAY_MS)
    }

    function onBlur() {
      cancelTimer()
      const date = readDate(box)
      if (date === undefined) box.value = latest.current.value ?? '' // not a usable date: go back to the saved one
      else commit(date)
    }

    box.addEventListener('change', onChange)
    box.addEventListener('blur', onBlur)
    return () => {
      box.removeEventListener('change', onChange)
      box.removeEventListener('blur', onBlur)
      cancelTimer()
    }
  }, [])

  return (
    <label className="field">
      <span className="muted">{label}</span>
      <input
        ref={inputRef}
        type="date"
        defaultValue={value ?? ''}
        min="1900-01-01"
        max="2100-12-31"
        aria-label={`${label} date of ${title}`}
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

  // Saves go one at a time, in the order you made them, so a slow answer can never land after (and undo) a newer one.
  // The date boxes stay usable while a save runs, so a second change can arrive before the first one is done.
  const lastSave = useRef<Promise<void>>(Promise.resolve())
  const saving = useRef(0)

  // `patch` is what is shown while the save runs. What is sent is that patch too, unless `request` says otherwise
  // (the +1 button asks the server for "the next episode you have not watched", which is not a plain number).
  function save(patch: EntryPatch, request: () => Promise<LibraryEntry> = () => updateEntry(entry.showId, patch)) {
    saving.current += 1
    setBusy(true)
    setPending((current) => ({ ...current, ...patch }))
    setError(null)
    lastSave.current = lastSave.current.then(async () => {
      try {
        onChanged(await request())
      } catch (err: unknown) {
        setError(describeLibraryError(err))
      } finally {
        saving.current -= 1
        if (saving.current === 0) {
          setPending(null)
          setBusy(false)
        }
      }
    })
  }

  function changeStatus(event: ChangeEvent<HTMLSelectElement>) {
    const next = WATCH_STATUSES.find((status) => status.value === event.target.value)
    if (!next || next.value === entry.status) return
    save(statusChangePatch(entry, next.value, localToday()))
  }

  function changeScore(event: ChangeEvent<HTMLSelectElement>) {
    const score = event.target.value === '' ? null : Number(event.target.value)
    if (score !== entry.score) save({ score })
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
    save({ episodesWatched: Number(text) })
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
        <h3 className="result-title">
          <Link to={`/series/${entry.showId}`}>{entry.title}</Link>
        </h3>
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
            onClick={() => save({ episodesWatched: entry.episodesWatched + 1 }, async () => (await markNextEpisode(entry.showId)).entry)}
            aria-label={`Add one watched episode of ${entry.title}`}
          >
            +1
          </button>
        </div>

        <div className="result-actions">
          <DateField label="Started" title={entry.title} value={shown.startedAt} onCommit={(startedAt) => save({ startedAt })} />
          <DateField label="Finished" title={entry.title} value={shown.finishedAt} onCommit={(finishedAt) => save({ finishedAt })} />
        </div>

        {error && <p className="error-text">{error}</p>}
      </div>
    </li>
  )
}
