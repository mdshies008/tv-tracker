import { getSessionUser } from '../auth/session'
import { json } from '../http'
import { searchTv, UpstreamError } from '../tmdb'

const MIN_QUERY_LENGTH = 2
const MAX_QUERY_LENGTH = 100

// GET /api/search?q=breaking+bad&kind=tv    header: Authorization: Bearer <token>
// Signed-in users only, so strangers can't burn through our TMDB quota.
export async function search(request: Request, env: Env): Promise<Response> {
  const user = await getSessionUser(request, env)
  if (!user) return json({ error: 'unauthorized' }, { status: 401 })

  const params = new URL(request.url).searchParams
  const query = (params.get('q') ?? '').trim()
  const kind = params.get('kind') ?? 'tv'

  if (kind !== 'tv') {
    return json({ error: 'unsupported_kind', message: 'Only TV shows can be searched so far.' }, { status: 400 })
  }
  if (query.length < MIN_QUERY_LENGTH || query.length > MAX_QUERY_LENGTH) {
    return json(
      { error: 'invalid_query', message: `Search for ${MIN_QUERY_LENGTH} to ${MAX_QUERY_LENGTH} characters.` },
      { status: 400 },
    )
  }

  try {
    const results = await searchTv(env, query)
    return json({ results })
  } catch (err) {
    if (err instanceof UpstreamError) {
      console.error(JSON.stringify({ message: 'search upstream error', error: err.message }))
      return json({ error: 'upstream_error' }, { status: 502 })
    }
    throw err
  }
}