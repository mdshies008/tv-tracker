import { API_URL } from './config'
import { getToken } from './session'
import type { SearchResult, User } from './types'

export class ApiError extends Error {
  status: number

  constructor(status: number, message: string) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }
}

// Calls the Worker. Adds the session token automatically when you are signed in.
export async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  if (!API_URL) {
    throw new Error('VITE_API_URL is not set (see web/.env.development)')
  }
  const headers = new Headers(init.headers)
  const token = getToken()
  if (token) headers.set('Authorization', `Bearer ${token}`)
  if (init.body !== undefined && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json')
  }

  const res = await fetch(`${API_URL}${path}`, { ...init, headers })
  if (!res.ok) {
    throw new ApiError(res.status, `API error ${res.status} on ${path}`)
  }
  return (await res.json()) as T
}

// A short message that is fine to show to the user.
export function describeApiError(err: unknown): string {
  if (err instanceof ApiError) {
    return err.status === 401
      ? 'Google sign-in was rejected. Please try again.'
      : `The server returned an error (${err.status}). Please try again.`
  }
  if (err instanceof TypeError) {
    return "Couldn't reach the server. Is the API running?"
  }
  return err instanceof Error ? err.message : String(err)
}

export interface HealthResponse {
  ok: boolean
  service: string
  time: string
  db: boolean
}

export function getHealth(signal?: AbortSignal): Promise<HealthResponse> {
  return apiFetch<HealthResponse>('/api/health', { signal })
}

export interface LoginResponse {
  token: string
  user: User
}

export function loginWithGoogle(credential: string): Promise<LoginResponse> {
  return apiFetch<LoginResponse>('/api/auth/google', {
    method: 'POST',
    body: JSON.stringify({ credential }),
  })
}

export async function getMe(signal?: AbortSignal): Promise<User> {
  const { user } = await apiFetch<{ user: User }>('/api/me', { signal })
  return user
}

export function logoutRequest(): Promise<{ ok: boolean }> {
  return apiFetch<{ ok: boolean }>('/api/auth/logout', { method: 'POST' })
}

// Searches TV shows (never movies). Signed-in users only.
export async function searchShows(query: string, signal?: AbortSignal): Promise<SearchResult[]> {
  const params = new URLSearchParams({ q: query, kind: 'tv' })
  const { results } = await apiFetch<{ results: SearchResult[] }>(`/api/search?${params.toString()}`, { signal })
  return results
}

// Like describeApiError, but with messages that make sense for a search.
export function describeSearchError(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.status === 401) return 'Your session has expired. Sign out and sign in again on the Profile tab.'
    if (err.status === 502) return 'The show database (TMDB) is not responding right now. Please try again in a moment.'
    if (err.status === 400) return 'Search for 2 to 100 characters.'
  }
  return describeApiError(err)
}