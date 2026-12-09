import type { GoogleClaims } from './google'

// What the API shows about a user (never includes google_sub).
export interface User {
  id: string
  username: string
  displayName: string
  avatarUrl: string | null
  bio: string
  createdAt: string
  /** Whether other signed-in people can see this profile and its library lists. */
  profilePublic: boolean
}

export interface UserRow {
  id: string
  username: string
  display_name: string
  avatar_url: string | null
  bio: string
  created_at: string
  profile_public: number
}

// Use with the table aliased as `u`.
export const USER_COLUMNS = 'u.id, u.username, u.display_name, u.avatar_url, u.bio, u.created_at, u.profile_public'

export function toUser(row: UserRow): User {
  return {
    id: row.id,
    username: row.username,
    displayName: row.display_name,
    avatarUrl: row.avatar_url,
    bio: row.bio,
    profilePublic: row.profile_public === 1,
    // SQLite stores 'YYYY-MM-DD HH:MM:SS' in UTC; turn it into a proper ISO timestamp.
    createdAt: `${row.created_at.replace(' ', 'T')}Z`,
  }
}

export async function getUserById(env: Env, id: string): Promise<User | null> {
  const row = await env.DB.prepare(`SELECT ${USER_COLUMNS} FROM users u WHERE u.id = ?`).bind(id).first<UserRow>()
  return row ? toUser(row) : null
}

async function findUserIdByGoogleSub(env: Env, sub: string): Promise<string | null> {
  const row = await env.DB.prepare('SELECT id FROM users WHERE google_sub = ?').bind(sub).first<{ id: string }>()
  return row ? row.id : null
}

// "José García" -> "josegarcia". Names with no letters or digits (e.g. other scripts) become "user".
function usernameBase(name: string): string {
  const slug = name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '')
    .slice(0, 20)
  return slug || 'user'
}

function randomDigits(count: number): string {
  const value = crypto.getRandomValues(new Uint32Array(1))[0] % 10 ** count
  return String(value).padStart(count, '0')
}

// Returns the id of the user with this Google account, creating the user on first sign-in.
export async function findOrCreateUser(env: Env, claims: GoogleClaims): Promise<string> {
  const existingId = await findUserIdByGoogleSub(env, claims.sub)
  if (existingId) return existingId

  const id = crypto.randomUUID()
  const base = usernameBase(claims.name)

  for (let attempt = 0; attempt < 6; attempt++) {
    // First try the plain name; if it's taken, add random digits.
    const username = attempt === 0 ? base : `${base}${randomDigits(4)}`
    try {
      await env.DB.prepare(
        'INSERT INTO users (id, google_sub, username, display_name, avatar_url) VALUES (?, ?, ?, ?, ?)',
      )
        .bind(id, claims.sub, username, claims.name, claims.picture)
        .run()
      return id
    } catch (err) {
      // Two things can fail with a UNIQUE error: the username is taken (try another),
      // or the same person signed in twice at the same moment (use the row that now exists).
      const racedId = await findUserIdByGoogleSub(env, claims.sub)
      if (racedId) return racedId
      if (!String(err).includes('UNIQUE constraint failed')) throw err
    }
  }
  throw new Error('could not allocate a username')
}
