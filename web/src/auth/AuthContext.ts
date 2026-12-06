import { createContext, useContext } from 'react'
import type { User } from '../lib/types'

export type AuthState =
  | { status: 'loading' } // checking a saved session with the server
  | { status: 'signed-out' }
  | { status: 'signed-in'; user: User }
  | { status: 'error'; message: string } // could not reach the server

export interface AuthContextValue {
  state: AuthState
  /** Exchanges Google's ID token for a session. Throws if the sign-in fails. */
  signInWithGoogle: (credential: string) => Promise<void>
  signOut: () => Promise<void>
  updateUser: (user: User) => void
  /** Try again after an 'error' state. */
  retry: () => void
}

export const AuthContext = createContext<AuthContextValue | null>(null)

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext)
  if (!value) throw new Error('useAuth must be used inside <AuthProvider>')
  return value
}