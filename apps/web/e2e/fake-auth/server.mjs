/**
 * Stands in for the login service in e2e: publishes a public key, signs the tokens the tests
 * ask for and renews the browser's login. The key pair is made at start-up and lives only in this process.
 */
import { generateKeyPairSync, sign } from 'node:crypto'
import { createServer } from 'node:http'

const PORT = 5175
// The api checks `iss` against the address it was given for the login service.
const ISSUER = process.env.AUTH_SERVICE_URL ?? `http://host.docker.internal:${PORT}`
const KID = 'e2e'
// AUTHOR_ACCOUNT_ID in scripts/e2e.sh, and the site Playwright serves.
const AUTHOR = 'e2e-author'
const SITE = 'http://localhost:3100'
const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1'])

const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
const jwks = {
  keys: [{ ...publicKey.export({ format: 'jwk' }), kid: KID, alg: 'RS256', use: 'sig' }],
}

const encode = (part) => Buffer.from(JSON.stringify(part)).toString('base64url')

/** A token that lasts 15 minutes; `expired` ones ran out 15 minutes ago. */
function token(sub, { mfa = true, expired = false } = {}) {
  const now = Math.floor(Date.now() / 1000) - (expired ? 1800 : 0)
  const signed = [
    encode({ alg: 'RS256', typ: 'JWT', kid: KID }),
    encode({
      iss: ISSUER,
      aud: 'curryxu',
      sub,
      iat: now,
      exp: now + 900,
      // Without two-step verification the real service leaves the claim out.
      ...(mfa ? { amr: ['pwd', 'otp', 'mfa'] } : {}),
    }),
  ].join('.')
  return `${signed}.${sign('RSA-SHA256', Buffer.from(signed), privateKey).toString('base64url')}`
}

/** A token whose signature belongs to something else. */
function forged() {
  const [header, payload] = token(AUTHOR).split('.')
  const signature = sign('RSA-SHA256', Buffer.from('other'), privateKey).toString('base64url')
  return `${header}.${payload}.${signature}`
}

// What the refresh endpoint hands out for each cx_refresh value the tests put in.
const SESSIONS = {
  author: () => token(AUTHOR),
  'no-mfa': () => token(AUTHOR, { mfa: false }),
  stranger: () => token('e2e-stranger'),
  stale: forged,
}

// As the real service sets them (login.md §6), minus Domain and Secure on a local machine (§14).
const ACCESS = 'Path=/; HttpOnly; SameSite=Lax'
const REFRESH = 'Path=/api/auth; HttpOnly; SameSite=Strict'

let refreshCount = 0

function refresh(request, reply) {
  refreshCount += 1
  // Only the site may read the answer: a credentialed request needs its exact origin.
  const cors =
    request.headers.origin === SITE
      ? { 'Access-Control-Allow-Origin': SITE, 'Access-Control-Allow-Credentials': 'true' }
      : {}
  const session = /(?:^|;\s*)cx_refresh=([^;]*)/.exec(request.headers.cookie ?? '')?.[1]
  if (session === 'down') return reply(503, {}, cors)
  if (!session || !Object.hasOwn(SESSIONS, session)) {
    // A session that no longer works also loses its cookies.
    const cleared = [`cx_access=; ${ACCESS}; Max-Age=0`, `cx_refresh=; ${REFRESH}; Max-Age=0`]
    return reply(401, {}, { ...cors, 'Set-Cookie': cleared })
  }
  const cookie = `cx_access=${SESSIONS[session]()}; ${ACCESS}; Max-Age=900`
  return reply(200, { success: true }, { ...cors, 'Set-Cookie': cookie })
}

createServer((request, response) => {
  const url = new URL(request.url, 'http://localhost')
  const reply = (status, body, headers = {}) => {
    response.writeHead(status, { 'Content-Type': 'application/json', ...headers })
    response.end(JSON.stringify(body))
  }

  if (url.pathname === '/api/auth/jwks.json') return reply(200, jwks)
  if (url.pathname === '/api/auth/refresh' && request.method === 'POST') {
    return refresh(request, reply)
  }
  // The /e2e/ addresses are for the tests. The loopback check keeps other machines out; it does
  // not keep out the api container, whose connection can arrive as loopback (Docker Desktop on
  // macOS).
  if (!LOOPBACK.has(request.socket.remoteAddress)) return reply(404, {})
  const sub = url.searchParams.get('sub')
  if (url.pathname === '/e2e/token' && sub) {
    const mfa = url.searchParams.get('mfa') !== '0'
    const expired = url.searchParams.get('expired') === '1'
    return reply(200, { token: token(sub, { mfa, expired }) })
  }
  if (url.pathname === '/e2e/refresh-count') return reply(200, { count: refreshCount })
  if (url.pathname === '/e2e/reset' && request.method === 'POST') {
    refreshCount = 0
    return reply(200, {})
  }
  return reply(404, {})
}).listen(PORT, '0.0.0.0')
