export const API_URL: string = (import.meta.env.VITE_API_URL ?? '').replace(/\/+$/, '')

// Public Google OAuth client id (not a secret).
export const GOOGLE_CLIENT_ID: string = import.meta.env.VITE_GOOGLE_CLIENT_ID ?? ''