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
  MAX_LIBRARY_ENTRIES,
  removeEntry,
  totalEntries,
  updateEntry,
  type EntryPatch,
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

// 'YYYY-MM-DD' that is a real calendar date (no 2026-02-30), in a sensible range.
function isValidDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const year = Number(value.slice(0, 4))
  if (year < 1900 || year > 2100) return false
  const date = new Date(`${value}T00:00:00Z`)
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value
}

const MAX_EPISODES_WATCHED = 100000

// Reads the fields a user may change. Returns the patch, or the 400 answer to send back.
function parseEntryPatch(body: Record<string, unknown>): EntryPatch | Response {
  const patch: EntryPatch = {}

  if (Object.hasOwn(body, 'status')) {
    if (!isWatchStatus(body.status)) return badRequest('invalid_status', 'That is not a watch status.')
    patch.status = body.status
  }
  if (Object.hasOwn(body, 'episodesWatched')) {
    const value = body.episodesWatched
    if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > MAX_EPISODES_WATCHED) {
      return badRequest('invalid_episodes', 'Episodes watched must be a whole number, 0 or more.')
    }
    patch.episodesWatched = value
  }
  if (Object.hasOwn(body, 'score')) {
    const value = body.score
    if (value !== null && (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > 10)) {
      return badRequest('invalid_score', 'The score must be a whole number from 1 to 10, or null.')
    }
    patch.score = value
  }
  for (const key of ['startedAt', 'finishedAt'] as const) {
    if (Object.hasOwn(body, key)) {
      const value = body[key]
      if (value !== null && !isValidDate(value)) {
        return badRequest('invalid_date', `${key} must be a date like 2026-12-04, or null.`)
      }
      patch[key] = value
    }
  }

  if (Object.keys(patch).length === 0) return badRequest('nothing_to_update', 'There is nothing to change.')
  return patch
}

function upstreamError(err: UpstreamError): Response {
  console.error(JSON.stringify({ message: 'library upstream error', error: err.message }))
  return json({ error: 'upstream_error' }, { status: 502 })
}

// POST /api/library    body: { "provider": "tmdb_tv", "externalId": "1396" }
// Adds a series to the signed-in user's library as "plan to watch".
// The Worker fetches the series from TMDB itself, so the browser cannot choose what gets saved,
// and it decides the half too: Japanese animation goes to the Anime library, everything else to TV Shows.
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

  // A full library cannot take anything new. Adding something it already has changes nothing, so that still works.
  if ((await totalEntries(env, user.id)) >= MAX_LIBRARY_ENTRIES) {
    const knownShowId = await findShowId(env, TMDB_TV_PROVIDER, externalId)
    const alreadyHaveIt = knownShowId !== null && (await getEntry(env, user.id, knownShowId)) !== null
    if (!alreadyHaveIt) {
      return json(
        { error: 'library_full', message: `A library can hold up to ${MAX_LIBRARY_ENTRIES} series. Remove some to add more.` },
        { status: 409 },
      )
    }
  }

  try {
    let showId = await findShowId(env, TMDB_TV_PROVIDER, externalId)

    if (showId === null) {
      const show = await getTvDetails(env, externalId)
      if (!show) {
        return json({ error: 'show_not_found', message: 'TMDB has no TV series with that id.' }, { status: 404 })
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

// PATCH /api/library    body: { "showId": 12, "status": "watching", "episodesWatched": 3, "score": 8,
//                                "startedAt": "2026-12-04", "finishedAt": null }
// Send showId plus any of the other fields. Fields you leave out stay as they are; null clears score or a date.
// Only the signed-in user's own entry can be changed.
export async function updateLibraryEntry(request: Request, env: Env): Promise<Response> {
  const user = await getSessionUser(request, env)
  if (!user) return unauthorized()

  const body = await readBody(request)
  if (!body) return badRequest('invalid_body', 'Send a JSON object.')
  const showId = parseShowId(body.showId)
  if (showId === null) return badRequest('invalid_show_id', 'showId must be a positive whole number.')

  const patch = parseEntryPatch(body)
  if (patch instanceof Response) return patch

  const result = await updateEntry(env, user.id, showId, patch)
  if (result === 'not_found') {
    return json({ error: 'not_in_library', message: 'That series is not in your library.' }, { status: 404 })
  }
  if (result === 'dates_out_of_order') {
    return badRequest('dates_out_of_order', 'The finish date cannot be before the start date.')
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
