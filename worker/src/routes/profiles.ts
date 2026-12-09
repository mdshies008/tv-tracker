import { getSessionUser } from '../auth/session'
import { json } from '../http'
import { getPublicLibrary, getPublicProfile, readProfileName } from '../profiles'

function unauthorized(): Response {
  return json({ error: 'unauthorized' }, { status: 401 })
}

function badRequest(error: string, message: string): Response {
  return json({ error, message }, { status: 400 })
}

// One answer for "nobody has this username" and "that profile is private", so it cannot be used to find out which.
function notFound(): Response {
  return json({ error: 'profile_not_found', message: 'This profile is private or does not exist.' }, { status: 404 })
}

// GET /api/users?username=shies    header: Authorization: Bearer <token>
// The top of somebody's profile: username, bio, member since, how many series in each half.
// Needs a sign-in. Works for public profiles and for your own (even when it is private).
export async function getProfile(request: Request, env: Env): Promise<Response> {
  const viewer = await getSessionUser(request, env)
  if (!viewer) return unauthorized()

  const username = readProfileName(new URL(request.url).searchParams.get('username'))
  if (username === null) return badRequest('invalid_username', 'That is not a valid username.')

  const profile = await getPublicProfile(env, username, viewer.id)
  return profile ? json({ profile }) : notFound()
}

// GET /api/users/library?username=shies&kind=anime|tv    header: Authorization: Bearer <token>
// One half of somebody's library: the same entries, in the same order, as on their own Anime or TV Shows tab.
// Same rules as the profile itself.
export async function getProfileLibrary(request: Request, env: Env): Promise<Response> {
  const viewer = await getSessionUser(request, env)
  if (!viewer) return unauthorized()

  const params = new URL(request.url).searchParams
  const username = readProfileName(params.get('username'))
  if (username === null) return badRequest('invalid_username', 'That is not a valid username.')
  const kind = params.get('kind')
  if (kind !== 'anime' && kind !== 'tv') return badRequest('invalid_kind', 'kind must be "anime" or "tv".')

  const entries = await getPublicLibrary(env, username, kind, viewer.id)
  return entries ? json({ entries }) : notFound()
}
