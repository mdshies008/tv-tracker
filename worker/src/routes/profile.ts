import { getSessionUser } from '../auth/session'
import { getUserById } from '../auth/users'
import { json } from '../http'
import {
  bioProblem,
  deleteAccount,
  normalizeBio,
  normalizeUsername,
  updateProfile,
  usernameProblem,
  type ProfilePatch,
} from '../profile'

const MAX_BODY_BYTES = 8 * 1024

function badRequest(error: string, message: string): Response {
  return json({ error, message }, { status: 400 })
}

// The JSON object the browser sent, or the 4xx answer to send back if it is too big, broken, or not an object.
async function readJsonObject(request: Request): Promise<Record<string, unknown> | Response> {
  if (Number(request.headers.get('Content-Length') ?? 0) > MAX_BODY_BYTES) {
    return json({ error: 'payload_too_large' }, { status: 413 })
  }
  const text = await request.text()
  if (text.length > MAX_BODY_BYTES) return json({ error: 'payload_too_large' }, { status: 413 })

  let body: unknown
  try {
    body = JSON.parse(text)
  } catch {
    return badRequest('invalid_body', 'Send a JSON object.')
  }
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    return badRequest('invalid_body', 'Send a JSON object.')
  }
  return body as Record<string, unknown>
}

// PATCH /api/me    header: Authorization: Bearer <token>
//                  body: { "username": "shies", "bio": "I watch too much anime.", "profilePublic": true }
// Send any of the fields. Fields you leave out stay as they are. Only your own profile can be changed.
// profilePublic: true = other signed-in people can see your profile and lists, false = only you.
// Answers { user } with the saved profile.
export async function updateMe(request: Request, env: Env): Promise<Response> {
  const user = await getSessionUser(request, env)
  if (!user) return json({ error: 'unauthorized' }, { status: 401 })

  const fields = await readJsonObject(request)
  if (fields instanceof Response) return fields

  const wantsUsername = Object.hasOwn(fields, 'username')
  const wantsBio = Object.hasOwn(fields, 'bio')
  const wantsVisibility = Object.hasOwn(fields, 'profilePublic')
  if (!wantsUsername && !wantsBio && !wantsVisibility) return badRequest('nothing_to_update', 'There is nothing to change.')

  // Only these three fields are ever read from the body. Anything else the browser sends (id, displayName, ...) is ignored.
  const patch: ProfilePatch = {}

  if (wantsUsername) {
    if (typeof fields.username !== 'string') return badRequest('invalid_username', 'The username must be text.')
    const username = normalizeUsername(fields.username)
    // Sending the username you already have is fine, even if it is one the current rules would not allow
    // (names made at sign-up can be longer than a chosen one may be).
    if (username !== user.username) {
      const problem = usernameProblem(username)
      if (problem) return badRequest('invalid_username', problem)
      patch.username = username
    }
  }

  if (wantsBio) {
    if (typeof fields.bio !== 'string') return badRequest('invalid_bio', 'The bio must be text.')
    const bio = normalizeBio(fields.bio)
    const problem = bioProblem(bio)
    if (problem) return badRequest('invalid_bio', problem)
    if (bio !== user.bio) patch.bio = bio
  }

  if (wantsVisibility) {
    if (typeof fields.profilePublic !== 'boolean') {
      return badRequest('invalid_profile_public', 'profilePublic must be true or false.')
    }
    if (fields.profilePublic !== user.profilePublic) patch.profilePublic = fields.profilePublic
  }

  if (Object.keys(patch).length > 0) {
    const result = await updateProfile(env, user.id, patch)
    if (result === 'username_taken') {
      return json({ error: 'username_taken', message: 'That username is taken.' }, { status: 409 })
    }
  }

  const saved = await getUserById(env, user.id)
  if (!saved) throw new Error('user is missing right after the profile was updated')
  return json({ user: saved })
}

// DELETE /api/me    header: Authorization: Bearer <token>
//                   body: { "confirmUsername": "shies" }
// Permanently deletes your own account, your whole library and all your sign-in sessions.
// The username has to be sent back as a safety check, so a stray request cannot wipe an account by accident.
// Answers { deleted: true }. Nothing is deleted unless the username matches.
export async function deleteMe(request: Request, env: Env): Promise<Response> {
  const user = await getSessionUser(request, env)
  if (!user) return json({ error: 'unauthorized' }, { status: 401 })

  const fields = await readJsonObject(request)
  if (fields instanceof Response) return fields

  const typed = fields.confirmUsername
  if (typeof typed !== 'string' || normalizeUsername(typed) !== user.username.toLowerCase()) {
    return badRequest('confirmation_mismatch', 'Type your username to confirm.')
  }

  await deleteAccount(env, user.id)
  return json({ deleted: true })
}
