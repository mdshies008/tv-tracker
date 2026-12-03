export type Handler = (request: Request, env: Env, ctx: ExecutionContext) => Response | Promise<Response>

const CORS_METHODS = 'GET, POST, PUT, PATCH, DELETE, OPTIONS'
// Authorization is allowed because the auth step will send a Bearer token:
// the site (github.io) and the API (workers.dev) are different sites, so cookies are unreliable.
const CORS_HEADERS = 'Content-Type, Authorization'

export function json(body: unknown, init: ResponseInit = {}): Response {
  const headers = new Headers(init.headers)
  headers.set('Content-Type', 'application/json; charset=utf-8')
  return new Response(JSON.stringify(body), { ...init, headers })
}

// Builds the CORS headers for this request. Only origins listed in ALLOWED_ORIGINS get access.
export function corsHeaders(request: Request, env: Env): Headers {
  const headers = new Headers()
  const origin = request.headers.get('Origin')
  if (!origin) return headers

  headers.set('Vary', 'Origin')
  const allowed = env.ALLOWED_ORIGINS.split(',')
    .map((o) => o.trim())
    .filter(Boolean)

  if (allowed.includes(origin)) {
    headers.set('Access-Control-Allow-Origin', origin)
    headers.set('Access-Control-Allow-Methods', CORS_METHODS)
    headers.set('Access-Control-Allow-Headers', CORS_HEADERS)
    headers.set('Access-Control-Max-Age', '86400')
  }
  return headers
}

export function withCors(response: Response, cors: Headers): Response {
  const headers = new Headers(response.headers)
  for (const [name, value] of cors) {
    headers.set(name, value)
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  })
}
