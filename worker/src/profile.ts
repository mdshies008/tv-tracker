// Rules and database code for editing your own profile (username and bio).
// The web app has the same rules in web/src/lib/profile.ts so it can explain problems while you type.
// The Worker is the one that actually enforces them.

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

export interface ProfilePatch {
  username?: string
  bio?: string
  /** true = other signed-in people can see the profile and its lists; false = only you. */
  profilePublic?: boolean
}

// Saves the changes to one user's own row. Returns 'username_taken' if somebody else already has that username.
export async function updateProfile(env: Env, userId: string, patch: ProfilePatch): Promise<'ok' | 'username_taken'> {
  const sets: string[] = []
  const binds: Array<string | number> = []
  if (patch.username !== undefined) {
    sets.push('username = ?')
    binds.push(patch.username)
  }
  if (patch.bio !== undefined) {
    sets.push('bio = ?')
    binds.push(patch.bio)
  }
  if (patch.profilePublic !== undefined) {
    sets.push('profile_public = ?')
    binds.push(patch.profilePublic ? 1 : 0)
  }
  if (sets.length === 0) return 'ok'

  try {
    // The column names above are fixed text, never anything the browser sent.
    await env.DB.prepare(`UPDATE users SET ${sets.join(', ')} WHERE id = ?`)
      .bind(...binds, userId)
      .run()
    return 'ok'
  } catch (err) {
    // The database itself refuses a username that is already taken (even if two people try at the same moment).
    // Only username has to be unique among the columns this function changes.
    if (String(err).includes('UNIQUE constraint failed')) return 'username_taken'
    throw err
  }
}

// Deletes one user and everything that belongs to them, in one all-or-nothing step: their library, every sign-in
// session (on all devices) and the account row itself. The shared catalogue (shows and their TMDB ids) stays,
// because it holds nothing personal and other people's libraries use it.
export async function deleteAccount(env: Env, userId: string): Promise<void> {
  await env.DB.batch([
    env.DB.prepare('DELETE FROM library_entries WHERE user_id = ?').bind(userId),
    env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(userId),
    env.DB.prepare('DELETE FROM users WHERE id = ?').bind(userId),
  ])
}
