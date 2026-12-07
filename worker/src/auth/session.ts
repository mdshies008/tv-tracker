import { toUser, USER_COLUMNS, type User, type UserRow } from './users'

const SESSION_DAYS = 30

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
}

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return bytesToHex(new Uint8Array(digest))
}

// The token the browser sends back as "Authorization: Bearer <token>".
// Ours are always 64 lowercase hex characters (32 random bytes).
function readBearerToken(request: Request): string | null {
  const match = request.headers.get('Authorization')?.match(/^Bearer ([0-9a-f]{64})$/)
  return match ? match[1] : null
}

// Creates a session and returns the raw token. Only its hash is stored.
export async function createSession(env: Env, userId: string): Promise<string> {
  const token = bytesToHex(crypto.getRandomValues(new Uint8Array(32)))
  const tokenHash = await sha256Hex(token)
  await env.DB.batch([
    // Housekeeping: drop sessions that have already expired.
    env.DB.prepare("DELETE FROM sessions WHERE expires_at <= datetime('now')"),
    env.DB.prepare("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, datetime('now', ?))").bind(
      tokenHash,
      userId,
      `+${SESSION_DAYS} days`,
    ),
  ])
  return token
}

// The signed-in user for this request, or null if there's no valid session.
// Every route that touches a user's own data starts from this.
export async function getSessionUser(request: Request, env: Env): Promise<User | null> {
  const token = readBearerToken(request)
  if (!token) return null
  const tokenHash = await sha256Hex(token)
  const row = await env.DB.prepare(
    `SELECT ${USER_COLUMNS}
     FROM sessions s
     JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = ? AND s.expires_at > datetime('now')`,
  )
    .bind(tokenHash)
    .first<UserRow>()
  return row ? toUser(row) : null
}

// A label for this sign-in session that is safe to pass around: the same one-way hash the database stores,
// cut short. Used to give every session its own rate-limit bucket. Null if the request has no token.
export async function sessionKey(request: Request): Promise<string | null> {
  const token = readBearerToken(request)
  return token ? (await sha256Hex(token)).slice(0, 32) : null
}

export async function deleteSession(request: Request, env: Env): Promise<void> {
  const token = readBearerToken(request)
  if (!token) return
  await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?')
    .bind(await sha256Hex(token))
    .run()
}
