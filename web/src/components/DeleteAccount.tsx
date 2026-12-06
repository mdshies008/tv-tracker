import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { useAuth } from '../auth/AuthContext'
import { describeDeleteError } from '../lib/api'
import { normalizeUsername } from '../lib/profile'
import type { User } from '../lib/types'

// The "Delete account" card at the bottom of the Profile tab.
// Deleting is two steps on purpose: press the button, then type your username to confirm.
// `onDeleted` runs after the account is gone (this card disappears at that moment, because you are signed out).
export default function DeleteAccount({ user, onDeleted }: { user: User; onDeleted: () => void }) {
  const { deleteAccount } = useAuth()

  const [confirming, setConfirming] = useState(false)
  const [typed, setTyped] = useState('')
  const [deleting, setDeleting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const typedInput = useRef<HTMLInputElement>(null)
  const openButton = useRef<HTMLButtonElement>(null)
  const returnFocus = useRef(false)

  // Open the confirmation with the cursor in the box; when it closes, put the cursor back on the first button.
  useEffect(() => {
    if (confirming) {
      typedInput.current?.focus()
    } else if (returnFocus.current) {
      returnFocus.current = false
      openButton.current?.focus()
    }
  }, [confirming])

  // Same rule as the server: spaces around the name and upper/lower case do not matter.
  const matches = normalizeUsername(typed) === user.username.toLowerCase()

  function startConfirming() {
    setTyped('')
    setError(null)
    setConfirming(true)
  }

  function cancel() {
    returnFocus.current = true
    setConfirming(false)
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!matches || deleting) return

    setDeleting(true)
    setError(null)
    try {
      await deleteAccount(normalizeUsername(typed))
      // You are signed out now and this card is gone, so there is nothing more to update here.
      onDeleted()
    } catch (err: unknown) {
      setError(describeDeleteError(err))
      setDeleting(false)
    }
  }

  function onKeyDown(event: KeyboardEvent<HTMLFormElement>) {
    if (event.key === 'Escape' && !deleting) cancel()
  }

  return (
    <section className="card danger-card">
      <h2>Delete account</h2>

      {confirming ? (
        <form className="profile-form" onSubmit={(event) => void onSubmit(event)} onKeyDown={onKeyDown} noValidate>
          <p>
            This permanently deletes your profile, your Anime and TV Shows libraries, and every status, score and date you
            entered. You will be signed out everywhere. It cannot be undone.
          </p>

          <div className="form-field">
            <label htmlFor="delete-confirm">
              Type <strong>{user.username}</strong> to confirm
            </label>
            <input
              ref={typedInput}
              id="delete-confirm"
              type="text"
              value={typed}
              readOnly={deleting}
              autoCapitalize="none"
              autoCorrect="off"
              autoComplete="off"
              spellCheck={false}
              onChange={(event) => setTyped(event.target.value)}
            />
          </div>

          {error && (
            <p className="error-text" role="alert">
              {error}
            </p>
          )}

          <div className="form-actions">
            <button type="submit" className="btn btn-danger" disabled={!matches || deleting}>
              {deleting ? 'Deleting…' : 'Delete my account for good'}
            </button>
            <button type="button" className="btn btn-secondary" disabled={deleting} onClick={cancel}>
              Cancel
            </button>
          </div>
        </form>
      ) : (
        <>
          <p className="muted">Permanently delete your account and everything in it. This cannot be undone.</p>
          <button ref={openButton} type="button" className="btn btn-danger" onClick={startConfirming}>
            Delete my account…
          </button>
        </>
      )}
    </section>
  )
}
