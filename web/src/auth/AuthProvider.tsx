import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { describeApiError, deleteAccountRequest, getMe, loginWithGoogle, logoutRequest, ApiError } from '../lib/api'
import { clearToken, getToken, setToken } from '../lib/session'
import type { User } from '../lib/types'
import { AuthContext, type AuthContextValue, type AuthState } from './AuthContext'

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

  const deleteAccount = useCallback(async (confirmUsername: string) => {
    try {
      await deleteAccountRequest(confirmUsername)
    } catch (err: unknown) {
      // 401: the server no longer knows this session (it expired, or the account is already gone),
      // so there is nothing left to sign out of. Forget it here as well. Any other error keeps you signed in.
      if (err instanceof ApiError && err.status === 401) {
        clearToken()
        setState({ status: 'signed-out' })
      }
      throw err
    }
    // Deleted. The server already ended every session, so just forget the token on this device.
    clearToken()
    setState({ status: 'signed-out' })
  }, [])

  const updateUser = useCallback((user: User) => {
    setState((current) => (current.status === 'signed-in' ? { status: 'signed-in', user } : current))
  }, [])

  const retry = useCallback(() => {
    setState({ status: 'loading' })
    setAttempt((n) => n + 1)
  }, [])

  const value = useMemo<AuthContextValue>(
    () => ({ state, signInWithGoogle, signOut, deleteAccount, updateUser, retry }),
    [state, signInWithGoogle, signOut, deleteAccount, updateUser, retry],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
