// Remembers the session token between page loads, so you stay signed in after a refresh.
// localStorage can throw or be empty (private windows, blocked site data), so every access is
// wrapped, and the token is also kept in memory for the life of the page.
const STORAGE_KEY = 'tv-tracker.session'

let memoryToken: string | null = null

export function getToken(): string | null {
  if (memoryToken) return memoryToken
  try {
    memoryToken = localStorage.getItem(STORAGE_KEY)
  } catch {
    // storage unavailable: stay signed out
  }
  return memoryToken
}

export function setToken(token: string): void {
  memoryToken = token
  try {
    localStorage.setItem(STORAGE_KEY, token)
  } catch {
    // storage unavailable: you stay signed in until the page is reloaded
  }
}

export function clearToken(): void {
  memoryToken = null
  try {
    localStorage.removeItem(STORAGE_KEY)
  } catch {
    // nothing to clean up
  }
}