import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { describeApiError, getMe, loginWithGoogle, logoutRequest, ApiError } from '../lib/api'
import { clearToken, getToken, setToken } from '../lib/session'
import { AuthContext, type AuthContextValue, type AuthState } from './AuthContext'
import type { User } from '../lib/types'   // add under the session import

export default function AuthProvider({ children }: { children: ReactNode }) {
  // If a token was saved, we have to ask the server whether it is still valid.
  const [state, setState] = useState<AuthState>(() => (getToken() ? { status: 'loading' } : { status: 'signed-out' }))
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    if (!getToken()) return
    const controller = new AbortController()

    getMe(controller.signal)
      .then((user) => setState({ status: 'signed-in', user }))
      .catch((err: unknown) => {
        if (controller.signal.aborted) return
        if (err instanceof ApiError && err.status === 401) {
          // The saved session expired or was revoked.
          clearToken()
          setState({ status: 'signed-out' })
        } else {
          // Server unreachable: keep the token so a retry can still work.
          setState({ status: 'error', message: describeApiError(err) })
        }
      })

    return () => controller.abort()
  }, [attempt])

  const signInWithGoogle = useCallback(async (credential: string) => {
    const { token, user } = await loginWithGoogle(credential)
    setToken(token)
    setState({ status: 'signed-in', user })
  }, [])

  const signOut = useCallback(async () => {
    try {
      await logoutRequest()
    } catch {
      // Even if the server can't be reached, forget the session on this device.
    }
    clearToken()
    setState({ status: 'signed-out' })
  }, [])

    // add above `const retry = ...`
  const updateUser = useCallback((user: User) => {
    setState((current) => (current.status === 'signed-in' ? { status: 'signed-in', user } : current))
  }, [])

  const retry = useCallback(() => {
    setState({ status: 'loading' })
    setAttempt((n) => n + 1)
  }, [])

  const value = useMemo<AuthContextValue>(
    () => ({ state, signInWithGoogle, signOut, updateUser, retry }),
    [state, signInWithGoogle, signOut, updateUser, retry],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}