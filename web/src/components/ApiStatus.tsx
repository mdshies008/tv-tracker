import { useEffect, useState } from 'react'
import { API_URL } from '../lib/config'
import { getHealth } from '../lib/api'

type Status =
  | { kind: 'checking' }
  | { kind: 'ok' }
  | { kind: 'db-error' }
  | { kind: 'offline'; detail: string }

// Small footer indicator that proves the frontend can reach the Worker and the Worker can reach D1.
export default function ApiStatus() {
  const [status, setStatus] = useState<Status>({ kind: 'checking' })

  useEffect(() => {
    const controller = new AbortController()
    getHealth(controller.signal)
      .then((health) => setStatus(health.db ? { kind: 'ok' } : { kind: 'db-error' }))
      .catch((err: unknown) => {
        if (controller.signal.aborted) return
        setStatus({ kind: 'offline', detail: err instanceof Error ? err.message : String(err) })
      })
    return () => controller.abort()
  }, [])

  const text =
    status.kind === 'checking'
      ? 'Checking API…'
      : status.kind === 'ok'
        ? 'API connected'
        : status.kind === 'db-error'
          ? 'API reachable, database error'
          : 'API offline'

  const title = status.kind === 'offline' ? `${API_URL || '(no API URL)'} — ${status.detail}` : API_URL

  return (
    <span className="api-status" title={title}>
      <span className={`dot dot-${status.kind}`} aria-hidden="true" />
      {text}
    </span>
  )
}
