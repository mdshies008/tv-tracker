import { useEffect, useRef, useState } from 'react'
import { useAuth } from '../auth/AuthContext'
import { describeApiError } from '../lib/api'
import { renderGoogleButton } from '../lib/google'

export default function GoogleSignInButton() {
  const { signInWithGoogle } = useAuth()
  const containerRef = useRef<HTMLDivElement>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    const container = containerRef.current
    if (!container) return
    let cancelled = false

    renderGoogleButton(container, (credential) => {
      setError(null)
      setBusy(true)
      signInWithGoogle(credential)
        .catch((err: unknown) => setError(describeApiError(err)))
        .finally(() => setBusy(false))
    }).catch((err: unknown) => {
      if (!cancelled) setError(describeApiError(err))
    })

    return () => {
      cancelled = true
    }
  }, [signInWithGoogle])

  return (
    <div>
      <div ref={containerRef} className="google-button" />
      {busy ? <p className="hint">Signing you in…</p> : null}
      {error ? (
        <p className="error-text" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  )
}