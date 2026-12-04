import { useEffect, useState, type ReactNode } from 'react'
import { useAuth } from '../auth/AuthContext'
import Avatar from '../components/Avatar'
import GoogleSignInButton from '../components/GoogleSignInButton'
import PageHeader from '../components/PageHeader'
import { getLibraryCounts } from '../lib/api'
import type { ShowKind } from '../lib/types'

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' })
}

type CountsState =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'ready'; counts: Record<ShowKind, number> }

// The two numbers on your profile: how many series you have in each library.
function LibraryCounts() {
  const [state, setState] = useState<CountsState>({ status: 'loading' })

  useEffect(() => {
    const controller = new AbortController()
    getLibraryCounts(controller.signal)
      .then((counts) => {
        if (!controller.signal.aborted) setState({ status: 'ready', counts })
      })
      .catch(() => {
        if (!controller.signal.aborted) setState({ status: 'error' })
      })
    return () => controller.abort()
  }, [])

  // While loading, or if the numbers can't be fetched, show a dash instead of a wrong number.
  const show = (kind: ShowKind) => (state.status === 'ready' ? String(state.counts[kind]) : '—')

  return (
    <section className="grid">
      <div className="card stat">
        <span className="stat-value">{show('anime')}</span>
        <span className="muted">Anime in library</span>
      </div>
      <div className="card stat">
        <span className="stat-value">{show('tv')}</span>
        <span className="muted">TV shows in library</span>
      </div>
    </section>
  )
}

export default function ProfilePage() {
  const { state, signOut, retry } = useAuth()

  let content: ReactNode

  switch (state.status) {
    case 'loading':
      content = (
        <section className="card">
          <p className="muted">Loading your profile…</p>
        </section>
      )
      break

    case 'error':
      content = (
        <section className="card">
          <h2>Couldn't load your profile</h2>
          <p className="error-text">{state.message}</p>
          <button type="button" className="btn" onClick={retry}>
            Try again
          </button>
        </section>
      )
      break

    case 'signed-out':
      content = (
        <section className="card profile-card">
          <div className="avatar" aria-hidden="true">
            ?
          </div>
          <div>
            <h2>Guest</h2>
            <p className="muted">Sign in to start tracking what you watch.</p>
            <GoogleSignInButton />
          </div>
        </section>
      )
      break

    case 'signed-in': {
      const { user } = state
      content = (
        <>
          <section className="card profile-card">
            <Avatar user={user} />
            <div>
              <h2>{user.displayName}</h2>
              <p className="muted">@{user.username}</p>
              <button type="button" className="btn btn-secondary" onClick={() => void signOut()}>
                Sign out
              </button>
            </div>
          </section>

          <section className="card">
            <h2>Profile details</h2>
            <dl className="details">
              <dt>Username</dt>
              <dd>{user.username}</dd>
              <dt>Bio</dt>
              <dd>{user.bio || '—'}</dd>
              <dt>Member since</dt>
              <dd>{formatDate(user.createdAt)}</dd>
            </dl>
          </section>

          <LibraryCounts />
        </>
      )
      break
    }
  }

  return (
    <>
      <PageHeader title="Profile" subtitle="Your account and public profile." />
      {content}
    </>
  )
}