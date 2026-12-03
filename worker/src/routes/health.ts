import { json } from '../http'

// GET /api/health — lets the website footer show whether the API and the database are reachable.
export async function health(_request: Request, env: Env): Promise<Response> {
  let db = false
  try {
    await env.DB.prepare('SELECT 1').first()
    db = true
  } catch (err) {
    console.error(
      JSON.stringify({ message: 'health: D1 check failed', error: err instanceof Error ? err.message : String(err) }),
    )
  }

  return json({ ok: true, service: 'tv-tracker-api', time: new Date().toISOString(), db })
}
