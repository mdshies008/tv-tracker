import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { useAuth } from '../auth/AuthContext'
import { ApiError, describeProfileError, updateProfile } from '../lib/api'
import {
  BIO_MAX,
  USERNAME_MAX,
  USERNAME_MIN,
  bioLength,
  bioProblem,
  normalizeBio,
  normalizeUsername,
  usernameProblem,
} from '../lib/profile'
import type { ProfilePatch, User } from '../lib/types'

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' })
}

// The "Profile details" card: your username, bio and join date, with a form to change the first two.
export default function ProfileDetails({ user }: { user: User }) {
  const { updateUser } = useAuth()

  const [editing, setEditing] = useState(false)
  const [username, setUsername] = useState(user.username)
  const [bio, setBio] = useState(user.bio)
  const [usernameTouched, setUsernameTouched] = useState(false)
  const [saving, setSaving] = useState(false)
  // A username the server said somebody else has. The box is flagged until the text changes.
  const [takenName, setTakenName] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)

  const usernameInput = useRef<HTMLInputElement>(null)
  const editButton = useRef<HTMLButtonElement>(null)
  const returnFocus = useRef(false)

  // Open the form with the cursor in the first box; when it closes, put the cursor back on the Edit button.
  useEffect(() => {
    if (editing) {
      usernameInput.current?.focus()
    } else if (returnFocus.current) {
      returnFocus.current = false
      editButton.current?.focus()
    }
  }, [editing])

  // What would be saved, and whether it is allowed.
  const cleanName = normalizeUsername(username)
  const cleanBio = normalizeBio(bio)
  const nameChanged = cleanName !== user.username
  const bioChanged = cleanBio !== user.bio
  const nameProblem = nameChanged ? usernameProblem(cleanName) : null
  const bioIssue = bioChanged ? bioProblem(cleanBio) : null
  const nameTaken = takenName !== null && cleanName === takenName
  const canSave = !saving && (nameChanged || bioChanged) && !nameProblem && !bioIssue && !nameTaken

  // "Too short" waits until you leave the box (you are probably still typing). Other problems cannot be
  // fixed by typing more, so they show at once.
  const showNameProblem = nameProblem !== null && (usernameTouched || cleanName.length >= USERNAME_MIN)
  const nameMessage = nameTaken ? 'That username is taken. Try another one.' : showNameProblem ? nameProblem : null

  function startEditing() {
    setUsername(user.username)
    setBio(user.bio)
    setUsernameTouched(false)
    setTakenName(null)
    setError(null)
    setSaved(false)
    setEditing(true)
  }

  function stopEditing() {
    returnFocus.current = true
    setEditing(false)
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!canSave) return

    // Only send what changed.
    const patch: ProfilePatch = {}
    if (nameChanged) patch.username = cleanName
    if (bioChanged) patch.bio = cleanBio

    setSaving(true)
    setError(null)
    try {
      updateUser(await updateProfile(patch))
      setSaved(true)
      stopEditing()
    } catch (err: unknown) {
      if (err instanceof ApiError && err.code === 'username_taken') {
        setTakenName(cleanName)
        usernameInput.current?.focus()
      } else {
        setError(describeProfileError(err))
      }
    } finally {
      setSaving(false)
    }
  }

  function onKeyDown(event: KeyboardEvent<HTMLFormElement>) {
    if (event.key === 'Escape' && !saving) stopEditing()
  }

  return (
    <section className="card">
      <div className="section-head">
        <h2>Profile details</h2>
        {!editing && (
          <button ref={editButton} type="button" className="btn btn-secondary btn-small" onClick={startEditing}>
            Edit profile
          </button>
        )}
      </div>

      {editing ? (
        <form className="profile-form" onSubmit={(event) => void onSubmit(event)} onKeyDown={onKeyDown} noValidate>
          <div className="form-field">
            <label htmlFor="profile-username">Username</label>
            <input
              ref={usernameInput}
              id="profile-username"
              type="text"
              value={username}
              readOnly={saving}
              autoCapitalize="none"
              autoCorrect="off"
              autoComplete="off"
              spellCheck={false}
              aria-invalid={nameMessage !== null}
              aria-describedby="profile-username-note"
              onChange={(event) => setUsername(event.target.value)}
              onBlur={() => setUsernameTouched(true)}
            />
            <p id="profile-username-note" className={nameMessage ? 'error-text' : 'hint'}>
              {nameMessage ??
                `${USERNAME_MIN} to ${USERNAME_MAX} letters, numbers or underscores. Usernames are always lowercase.`}
            </p>
          </div>

          <div className="form-field">
            <label htmlFor="profile-bio">Bio</label>
            <textarea
              id="profile-bio"
              rows={4}
              value={bio}
              readOnly={saving}
              aria-invalid={bioIssue !== null}
              aria-describedby="profile-bio-note profile-bio-count"
              onChange={(event) => setBio(event.target.value)}
            />
            <p id="profile-bio-note" className={bioIssue ? 'error-text' : 'hint'}>
              {bioIssue ?? 'A few words about you and what you watch. Optional.'}
            </p>
            <p id="profile-bio-count" className={bioLength(cleanBio) > BIO_MAX ? 'counter is-over' : 'counter'}>
              {bioLength(cleanBio)} / {BIO_MAX}
            </p>
          </div>

          {error && (
            <p className="error-text" role="alert">
              {error}
            </p>
          )}

          <div className="form-actions">
            <button type="submit" className="btn" disabled={!canSave}>
              {saving ? 'Saving…' : 'Save'}
            </button>
            <button type="button" className="btn btn-secondary" disabled={saving} onClick={stopEditing}>
              Cancel
            </button>
          </div>
        </form>
      ) : (
        <>
          <dl className="details">
            <dt>Username</dt>
            <dd>{user.username}</dd>
            <dt>Bio</dt>
            <dd className="bio-text">{user.bio || '—'}</dd>
            <dt>Member since</dt>
            <dd>{formatDate(user.createdAt)}</dd>
          </dl>
          {saved && (
            <p className="saved-note">
              <span aria-hidden="true">✓ </span>Profile saved.
            </p>
          )}
        </>
      )}
    </section>
  )
}