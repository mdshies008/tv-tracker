import { getSessionUser } from '../auth/session'
import { json } from '../http'
import { getStats } from '../stats'

function badRequest(error: string, message: string): Response {
  return json({ error, message }, { status: 400 })
}

// GET /api/stats                       all time, both halves
// GET /api/stats?kind=tv|anime|all     one half
// GET /api/stats?year=2026             only series marked Completed with a finish date in 2026
// Only the signed-in user's own library is counted.
export async function stats(request: Request, env: Env): Promise<Response> {
  const user = await getSessionUser(request, env)
  if (!user) return json({ error: 'unauthorized' }, { status: 401 })

  const params = new URL(request.url).searchParams

  const kind = params.get('kind') ?? 'all'
  if (kind !== 'all' && kind !== 'tv' && kind !== 'anime') {
    return badRequest('invalid_kind', 'kind must be "all", "tv" or "anime".')
  }

  let year: number | null = null
  const yearParam = params.get('year')
  if (yearParam !== null) {
    year = /^\d{4}$/.test(yearParam) ? Number(yearParam) : NaN
    if (!(year >= 1900 && year <= 2100)) return badRequest('invalid_year', 'year must be between 1900 and 2100.')
  }

  return json(await getStats(env, user.id, { kind, year }))
}