/**
 * Stands in for the login service in e2e: publishes a public key and signs the tokens the tests
 * ask for. The key pair is made at start-up and lives only in this process.
 */
import { generateKeyPairSync, sign } from 'node:crypto'
import { createServer } from 'node:http'

const PORT = 5175
// The api checks `iss` against the address it was given for the login service.
const ISSUER = process.env.AUTH_SERVICE_URL ?? `http://host.docker.internal:${PORT}`
const KID = 'e2e'
const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1'])

const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
const jwks = {
  keys: [{ ...publicKey.export({ format: 'jwk' }), kid: KID, alg: 'RS256', use: 'sig' }],
}

const encode = (part) => Buffer.from(JSON.stringify(part)).toString('base64url')

/** A token of an account that passed two-step verification. */
function token(sub) {
  const now = Math.floor(Date.now() / 1000)
  const signed = [
    encode({ alg: 'RS256', typ: 'JWT', kid: KID }),
    encode({
      iss: ISSUER,
      aud: 'curryxu',
      sub,
      iat: now,
      exp: now + 900,
      amr: ['pwd', 'otp', 'mfa'],
    }),
  ].join('.')
  return `${signed}.${sign('RSA-SHA256', Buffer.from(signed), privateKey).toString('base64url')}`
}

createServer((request, response) => {
  const url = new URL(request.url, 'http://localhost')
  const reply = (status, body) => {
    response.writeHead(status, { 'Content-Type': 'application/json' })
    response.end(JSON.stringify(body))
  }

  if (url.pathname === '/api/auth/jwks.json') return reply(200, jwks)
  // Tokens are for the tests. The loopback check keeps other machines out; it does not keep out
  // the api container, whose connection can arrive as loopback (Docker Desktop on macOS).
  const sub = url.searchParams.get('sub')
  if (url.pathname === '/e2e/token' && sub && LOOPBACK.has(request.socket.remoteAddress)) {
    return reply(200, { token: token(sub) })
  }
  return reply(404, {})
}).listen(PORT, '0.0.0.0')
