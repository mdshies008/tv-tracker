// Speed limits. They stop one person (or one runaway script) from hammering the API and using up the free
// daily allowance of the database. The numbers live in wrangler.jsonc ("ratelimits").
//
// Cloudflare counts each limit separately in every one of its locations and only approximately, so this is a speed
// bump, not a hard wall. If the limiter itself ever fails, the request is let through: the site must not go down
// because of its own safety net.
import { sessionKey } from './auth/session'
import { json } from './http'

export type LimiterName = 'GENERAL_LIMITER' | 'AUTH_LIMITER' | 'WRITE_LIMITER' | 'SEARCH_LIMITER'

interface Rule {
  limiter: LimiterName
  // "ip": one bucket per visitor address. "session": one bucket per sign-in session
  // (falls back to the address when the request has no token).
  by: 'ip' | 'session'
  // Routes that name the same bucket share one count; a route with its own bucket never uses up another's.
  // (A limiter allows its number per key, so two buckets on one limiter are two separate allowances.)
  bucket?: string
}

const WRITE: Rule = { limiter: 'WRITE_LIMITER', by: 'session' }

// Looking at other people's profiles reads a whole library from the database, and the name box lets a signed-in
// person try usernames one after another. Its own count (the same allowance as searching), so browsing profiles
// never uses up your searches and the other way round.
const PROFILES: Rule = { limiter: 'SEARCH_LIMITER', by: 'session', bucket: 'profiles' }

// Extra limits for particular routes, on top of the general one that covers every request.
// Routes that only read (list, counts, stats, who am I) have no extra limit.
const ROUTE_RULES = new Map<string, Rule>([
  ['POST /api/auth/google', { limiter: 'AUTH_LIMITER', by: 'ip' }],
  ['PATCH /api/me', WRITE],
  ['DELETE /api/me', WRITE],
  ['POST /api/library', WRITE],
  ['PATCH /api/library', WRITE],
  ['DELETE /api/library', WRITE],
  ['PATCH /api/series/watched', WRITE],
  ['GET /api/users', PROFILES],
  ['GET /api/users/library', PROFILES],
  ['GET /api/search', { limiter: 'SEARCH_LIMITER', by: 'session' }],
  // Opening a season asks TMDB for its episodes, just like a search does.
  ['GET /api/series/episodes', { limiter: 'SEARCH_LIMITER', by: 'session' }],
])

// The limits are in requests per 60 seconds, so waiting a minute always clears them.
const RETRY_AFTER_SECONDS = '60'

function tooManyRequests(): Response {
  return json(
    { error: 'rate_limited', message: 'Too many requests. Please wait a minute and try again.' },
    { status: 429, headers: { 'Retry-After': RETRY_AFTER_SECONDS } },
  )
}

async function isAllowed(env: Env, name: LimiterName, key: string): Promise<boolean> {
  const limiter: RateLimit | undefined = env[name]
  if (!limiter) return true
  try {
    const { success } = await limiter.limit({ key })
    return success
  } catch (err) {
    console.error(
      JSON.stringify({
        message: 'rate limiter failed, letting the request through',
        limiter: name,
        error: err instanceof Error ? err.message : String(err),
      }),
    )
    return true
  }
}

// null = go ahead. Otherwise the 429 answer to send back instead of running the route.
// `routeKey` is "METHOD /path", the same text the route table uses.
export async function checkRateLimits(request: Request, env: Env, routeKey: string): Promise<Response | null> {
  const ip = request.headers.get('CF-Connecting-IP') ?? 'unknown'

  if (!(await isAllowed(env, 'GENERAL_LIMITER', `ip:${ip}`))) return tooManyRequests()

  const rule = ROUTE_RULES.get(routeKey)
  if (!rule) return null

  const session = rule.by === 'session' ? await sessionKey(request) : null
  const key = `${rule.bucket ? `${rule.bucket}:` : ''}${session ? `session:${session}` : `ip:${ip}`}`
  return (await isAllowed(env, rule.limiter, key)) ? null : tooManyRequests()
}
