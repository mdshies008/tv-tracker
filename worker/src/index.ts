import { corsHeaders, json, withCors, type Handler } from './http'
import { googleLogin, logout, me } from './routes/auth'
import { health } from './routes/health'
import { addToLibrary, libraryCounts, listLibrary, removeFromLibrary, updateLibraryEntry } from './routes/library'
import { plannedRoutes } from './routes/planned'
import { checkRateLimits } from './rateLimit'
import { deleteMe, updateMe } from './routes/profile'
import { getProfile, getProfileLibrary } from './routes/profiles'
import { search } from './routes/search'
import { getSeries, getSeriesEpisodes, patchWatched } from './routes/series'
import { stats } from './routes/stats'

// Route table: "METHOD /path" -> handler.
// plannedRoutes goes last, so never leave a route in both places (the planned stub would win).
const routes = new Map<string, Handler>([
  ['GET /api/health', health],
  ['POST /api/auth/google', googleLogin],
  ['POST /api/auth/logout', logout],
  ['GET /api/me', me],
  ['PATCH /api/me', updateMe],
  ['DELETE /api/me', deleteMe],
  ['GET /api/users', getProfile],
  ['GET /api/users/library', getProfileLibrary],
  ['GET /api/search', search],
  ['GET /api/library', listLibrary],
  ['GET /api/library/counts', libraryCounts],
  ['POST /api/library', addToLibrary],
  ['PATCH /api/library', updateLibraryEntry],
  ['DELETE /api/library', removeFromLibrary],
  ['GET /api/series', getSeries],
  ['GET /api/series/episodes', getSeriesEpisodes],
  ['PATCH /api/series/watched', patchWatched],
  ['GET /api/stats', stats],
  ...Object.entries(plannedRoutes),
])

export default {
  async fetch(request, env, ctx): Promise<Response> {
    const cors = corsHeaders(request, env)

    // Browser preflight check before a cross-site request.
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: cors })
    }

    const { pathname } = new URL(request.url)
    const routeKey = `${request.method} ${pathname}`
    const handler = routes.get(routeKey)

    try {
      // Too many requests from this visitor or session? Then the route does not even run.
      const limited = await checkRateLimits(request, env, routeKey)
      const response =
        limited ?? (handler ? await handler(request, env, ctx) : json({ error: 'not_found' }, { status: 404 }))
      return withCors(response, cors)
    } catch (err) {
      console.error(
        JSON.stringify({
          message: 'unhandled error',
          path: pathname,
          error: err instanceof Error ? err.message : String(err),
        }),
      )
      return withCors(json({ error: 'internal_error' }, { status: 500 }), cors)
    }
  },
} satisfies ExportedHandler<Env>
