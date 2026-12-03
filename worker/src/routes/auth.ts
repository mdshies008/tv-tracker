import { AuthError, verifyGoogleIdToken } from '../auth/google'
import { createSession, deleteSession, getSessionUser } from '../auth/session'
import { findOrCreateUser, getUserById } from '../auth/users'
import { json } from '../http'

const MAX_BODY_BYTES = 8 * 1024

// POST /api/auth/google   body: { "credential": "<Google ID token>" }
// Checks the Google token, creates the user on first sign-in, and returns our own session token.
export async function googleLogin(request: Request, env: Env): Promise<Response> {
  if (Number(request.headers.get('Content-Length') ?? 0) > MAX_BODY_BYTES) {
    return json({ error: 'payload_too_large' }, { status: 413 })
  }
  const text = await request.text()
  if (text.length > MAX_BODY_BYTES) {
    return json({ error: 'payload_too_large' }, { status: 413 })
  }

  let credential: unknown
  try {
    credential = (JSON.parse(text) as { credential?: unknown }).credential
  } catch {
    return json({ error: 'invalid_json' }, { status: 400 })
  }
  if (typeof credential !== 'string' || credential === '') {
    return json({ error: 'missing_credential' }, { status: 400 })
  }

  let claims
  try {
    claims = await verifyGoogleIdToken(credential, env.GOOGLE_CLIENT_ID)
  } catch (err) {
    if (err instanceof AuthError) {
      console.warn(JSON.stringify({ message: 'google login rejected', reason: err.message }))
      return json({ error: 'invalid_credential' }, { status: 401 })
    }
    throw err
  }

  const userId = await findOrCreateUser(env, claims)
  const token = await createSession(env, userId)
  const user = await getUserById(env, userId)
  return json({ token, user })
}

// POST /api/auth/logout   header: Authorization: Bearer <token>
export async function logout(request: Request, env: Env): Promise<Response> {
  await deleteSession(request, env)
  return json({ ok: true })
}

// GET /api/me   header: Authorization: Bearer <token>
export async function me(request: Request, env: Env): Promise<Response> {
  const user = await getSessionUser(request, env)
  if (!user) return json({ error: 'unauthorized' }, { status: 401 })
  return json({ user })
}
