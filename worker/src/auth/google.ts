// Verifies the Google "ID token" (a signed JWT) that the Google sign-in button hands to the browser.
// We never trust the browser's word about who it is: we check Google's signature ourselves,
// and that the token was issued for OUR client id and has not expired.

const GOOGLE_CERTS_URL = 'https://www.googleapis.com/oauth2/v3/certs'
const VALID_ISSUERS = ['https://accounts.google.com', 'accounts.google.com']
const CLOCK_SKEW_SECONDS = 60

/** Thrown when a token is not acceptable. The route turns it into a 401. */
export class AuthError extends Error {}

export interface GoogleClaims {
  /** Google's stable, unique id for the account. This is what identifies a user. */
  sub: string
  name: string
  picture: string | null
}

interface GoogleJwk {
  kid: string
  kty: string
  alg?: string
  n: string
  e: string
}

function base64UrlToBytes(input: string): Uint8Array<ArrayBuffer> {
  const base64 = input
    .replace(/-/g, '+')
    .replace(/_/g, '/')
    .padEnd(Math.ceil(input.length / 4) * 4, '=')
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i)
  }
  return bytes
}

function parseJsonPart(part: string): Record<string, unknown> {
  const value: unknown = JSON.parse(new TextDecoder().decode(base64UrlToBytes(part)))
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error('not a JSON object')
  }
  return value as Record<string, unknown>
}

function parseToken(idToken: string) {
  const parts = idToken.split('.')
  if (parts.length !== 3) throw new AuthError('malformed token')
  const [headerPart, payloadPart, signaturePart] = parts
  try {
    return {
      header: parseJsonPart(headerPart),
      payload: parseJsonPart(payloadPart),
      signature: base64UrlToBytes(signaturePart),
      signedData: new TextEncoder().encode(`${headerPart}.${payloadPart}`),
    }
  } catch {
    throw new AuthError('malformed token')
  }
}

// Google's public signing keys. Cloudflare caches the response so we don't call Google on every login.
async function fetchGoogleKeys(): Promise<GoogleJwk[]> {
  const response = await fetch(GOOGLE_CERTS_URL, { cf: { cacheTtl: 3600, cacheEverything: true } })
  if (!response.ok) {
    throw new Error(`Google certs request failed with status ${response.status}`)
  }
  const body = (await response.json()) as { keys?: GoogleJwk[] }
  return body.keys ?? []
}

export async function verifyGoogleIdToken(idToken: string, clientId: string): Promise<GoogleClaims> {
  if (!clientId) throw new Error('GOOGLE_CLIENT_ID is not configured')

  const { header, payload, signature, signedData } = parseToken(idToken)

  if (header.alg !== 'RS256' || typeof header.kid !== 'string') {
    throw new AuthError('unsupported token header')
  }

  const keys = await fetchGoogleKeys()
  const jwk = keys.find((key) => key.kid === header.kid)
  if (!jwk) throw new AuthError('unknown signing key')

  const publicKey = await crypto.subtle.importKey(
    'jwk',
    jwk,
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['verify'],
  )
  const signatureValid = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', publicKey, signature, signedData)
  if (!signatureValid) throw new AuthError('bad signature')

  // Signature is genuine, so the claims can be trusted. Now check they are meant for us.
  const now = Math.floor(Date.now() / 1000)
  if (typeof payload.iss !== 'string' || !VALID_ISSUERS.includes(payload.iss)) {
    throw new AuthError('wrong issuer')
  }
  if (payload.aud !== clientId) throw new AuthError('wrong audience')
  if (typeof payload.exp !== 'number' || payload.exp + CLOCK_SKEW_SECONDS < now) {
    throw new AuthError('token expired')
  }
  if (typeof payload.sub !== 'string' || payload.sub === '') throw new AuthError('missing subject')

  const name = typeof payload.name === 'string' ? payload.name.trim().slice(0, 100) : ''
  const picture =
    typeof payload.picture === 'string' && payload.picture.startsWith('https://') ? payload.picture : null

  return { sub: payload.sub, name: name || 'New user', picture }
}
