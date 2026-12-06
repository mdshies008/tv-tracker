// Rules for editing your own profile (username and bio).
// The Worker has the same rules in worker/src/profile.ts and is the one that actually enforces them.
// They are repeated here so the form can explain a problem while you type, without asking the server.
// If you change a rule, change it in both places.

export const USERNAME_MIN = 3
export const USERNAME_MAX = 20
export const BIO_MAX = 280
export const BIO_MAX_LINES = 6

// "  Shies_X " -> "shies_x". Usernames are not case sensitive, so they are always stored in lowercase.
export function normalizeUsername(text: string): string {
  return text.trim().toLowerCase()
}

// Why this (already normalized) username cannot be used, or null if it is fine.
export function usernameProblem(username: string): string | null {
  if (username.length < USERNAME_MIN) return `Usernames need at least ${USERNAME_MIN} characters.`
  if (username.length > USERNAME_MAX) return `Usernames can have at most ${USERNAME_MAX} characters.`
  if (!/^[a-z0-9_]+$/.test(username)) return 'Usernames can only use letters, numbers and underscores.'
  return null
}

// Line breaks become "\n" and the edges are trimmed.
export function normalizeBio(text: string): string {
  return text.replace(/\r\n?/g, '\n').trim()
}

// Counts what a person sees as characters (an emoji is 1, not 2).
export function bioLength(bio: string): number {
  return Array.from(bio).length
}

// Why this (already normalized) bio cannot be used, or null if it is fine.
export function bioProblem(bio: string): string | null {
  if (bioLength(bio) > BIO_MAX) return `A bio can have at most ${BIO_MAX} characters.`
  if (bio.split('\n').length > BIO_MAX_LINES) return `A bio can have at most ${BIO_MAX_LINES} lines.`
  // Everything below the space character except the line break, plus DEL and the old C1 controls.
  if (/[\u0000-\u0009\u000B-\u001F\u007F-\u009F]/.test(bio)) return 'A bio cannot contain control characters.'
  return null
}