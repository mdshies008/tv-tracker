import { getSessionUser } from '../auth/session'
import { json } from '../http'
import {
  addEntry,
  countEntries,
  findShowId,
  getEntry,
  insertShow,
  isWatchStatus,
  listEntries,
  removeEntry,
  setStatus,
} from '../library'
import { getTvDetails, TMDB_TV_PROVIDER, UpstreamError } from '../tmdb'

function unauthorized(): Response {
  return json({ error: 'unauthorized' }, { status: 401 })
}

function badRequest(error: string, message: string): Response {
  return json({ error, message }, { status: 400 })
}

// The JSON object the browser sent, or null if it is missing, broken, or not an object.
async function readBody(request: Request): Promise<Record<string, unknown> | null> {
  try {
    const body: unknown = await request.json()
    return typeof body === 'object' && body !== null && !Array.isArray(body) ? (body as Record<string, unknown>) : null
  } catch {
    return null
  }
}

// An id on TMDB: plain digits, no leading zero ("007" and "7" must not become two different series).
function parseExternalId(value: unknown): string | null {
  const text = typeof value === 'number' ? String(value) : typeof value === 'string' ? value : ''
  return /^[1-9]\d{0,9}$/.test(text) ? text : null
}

// One of our own show ids: a positive whole number.
function parseShowId(value: unknown): number | null {
  const text = typeof value === 'number' ? String(value) : typeof value === 'string' ? value : ''
  if (!/^[1-9]\d{0,14}$/.test(text)) return null
  const id = Number(text)
  return Number.isSafeInteger(id) ? id : null
}

function upstreamError(err: UpstreamError): Response {
  console.error(JSON.stringify({ message: 'library upstream error', error: err.message }))
  return json({ error: 'upstream_error' }, { status: 502 })
}

// POST /api/library    body: { "provider": "tmdb_tv", "externalId": "1396" }
// Adds a series to the signed-in user's library as "plan to watch".
// The Worker fetches the series from TMDB itself, so the browser cannot choose what gets saved.
export async function addToLibrary(request: Request, env: Env): Promise<Response> {
  const user = await getSessionUser(request, env)
  if (!user) return unauthorized()

  const body = await readBody(request)
  if (!body) return badRequest('invalid_body', 'Send a JSON object.')
  if (body.provider !== TMDB_TV_PROVIDER) {
    return badRequest('unsupported_provider', 'Only TMDB TV series can be added so far.')
  }
  const externalId = parseExternalId(body.externalId)
  if (externalId === null) return badRequest('invalid_external_id', 'externalId must be a TMDB series id.')

  try {
    let showId = await findShowId(env, TMDB_TV_PROVIDER, externalId)

    if (showId === null) {
      const show = await getTvDetails(env, externalId)
      if (!show) {
        return json({ error: 'show_not_found', message: 'TMDB has no TV series with that id.' }, { status: 404 })
      }
      if (show.kind !== 'tv') {
        return json(
          {
            error: 'wrong_kind',
            message: 'This is Japanese animation, which belongs in the Anime library. That library is not open yet.',
          },
          { status: 422 },
        )
      }
      showId = await insertShow(env, TMDB_TV_PROVIDER, externalId, show)
    }

    const created = await addEntry(env, user.id, showId)
    const entry = await getEntry(env, user.id, showId)
    if (!entry) throw new Error('library entry is missing right after it was added')
    return json({ entry, created }, { status: created ? 201 : 200 })
  } catch (err) {
    if (err instanceof UpstreamError) return upstreamError(err)
    throw err
  }
}

// GET /api/library?kind=tv|anime    (no kind = everything)
export async function listLibrary(request: Request, env: Env): Promise<Response> {
  const user = await getSessionUser(request, env)
  if (!user) return unauthorized()

  const kind = new URL(request.url).searchParams.get('kind')
  if (kind !== null && kind !== 'anime' && kind !== 'tv') {
    return badRequest('invalid_kind', 'kind must be "anime" or "tv".')
  }

  const entries = await listEntries(env, user.id, kind ?? undefined)
  return json({ entries })
}

// GET /api/library/counts    -> { "anime": 0, "tv": 3 }
export async function libraryCounts(request: Request, env: Env): Promise<Response> {
  const user = await getSessionUser(request, env)
  if (!user) return unauthorized()
  return json(await countEntries(env, user.id))
}

// PATCH /api/library    body: { "showId": 12, "status": "watching" }
// Only the status can be changed here, and only on the signed-in user's own entry.
export async function updateLibraryEntry(request: Request, env: Env): Promise<Response> {
  const user = await getSessionUser(request, env)
  if (!user) return unauthorized()

  const body = await readBody(request)
  if (!body) return badRequest('invalid_body', 'Send a JSON object.')
  const showId = parseShowId(body.showId)
  if (showId === null) return badRequest('invalid_show_id', 'showId must be a positive whole number.')
  if (!isWatchStatus(body.status)) return badRequest('invalid_status', 'That is not a watch status.')

  if (!(await setStatus(env, user.id, showId, body.status))) {
    return json({ error: 'not_in_library', message: 'That series is not in your library.' }, { status: 404 })
  }
  const entry = await getEntry(env, user.id, showId)
  if (!entry) throw new Error('library entry is missing right after it was updated')
  return json({ entry })
}

// DELETE /api/library?showId=12
// Removing something that is already gone still counts as success.
export async function removeFromLibrary(request: Request, env: Env): Promise<Response> {
  const user = await getSessionUser(request, env)
  if (!user) return unauthorized()

  const showId = parseShowId(new URL(request.url).searchParams.get('showId'))
  if (showId === null) return badRequest('invalid_show_id', 'showId must be a positive whole number.')

  await removeEntry(env, user.id, showId)
  return json({ ok: true })
}