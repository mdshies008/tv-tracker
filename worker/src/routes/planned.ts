import { json, type Handler } from '../http'

// The API surface we plan to build, one step at a time. Each route answers 501 until its step is done.
// When you implement one, move it to its own file in this folder and register it in src/index.ts.
function notImplemented(step: string): Handler {
  return () => json({ error: 'not_implemented', plannedFor: step }, { status: 501 })
}

export const plannedRoutes: Record<string, Handler> = {
  'GET /api/search': notImplemented('search'), // search shows (series only)
  'POST /api/import': notImplemented('import'), // import a list from MyAnimeList etc.
  'GET /api/library': notImplemented('library'), // the signed-in user's library (?kind=anime|tv)
  'GET /api/stats': notImplemented('stats'), // all-time and yearly stats
}
