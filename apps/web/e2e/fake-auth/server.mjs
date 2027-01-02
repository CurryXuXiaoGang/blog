/**
 * Stands in for the login service in e2e: publishes a public key, signs the tokens the tests
 * ask for, renews the browser's login, says whether the reader is signed in and keeps the
 * account's language. The key pair is made at start-up and lives only in this process.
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

/**
 * A token that lasts 15 minutes; `expired` ones ran out 15 minutes ago. An account event names
 * its own audience and type.
 */
function token(sub, { mfa = true, expired = false, aud = 'curryxu', type, nickname } = {}) {
  const now = Math.floor(Date.now() / 1000) - (expired ? 1800 : 0)
  const signed = [
    encode({ alg: 'RS256', typ: 'JWT', kid: KID }),
    encode({
      iss: ISSUER,
      aud,
      ...(type ? { type } : {}),
      sub,
      iat: now,
      exp: now + 900,
      // Without two-step verification the real service leaves the claim out.
      ...(mfa ? { amr: ['pwd', 'otp', 'mfa'] } : {}),
      // Left out too for an account that has set none.
      ...(nickname ? { nickname, nickname_rev: 1 } : {}),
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
  // Readers without two-step verification, as most are.
  reader: () => token('e2e-reader', { mfa: false, nickname: '读者甲' }),
  'other-reader': () => token('e2e-other-reader', { mfa: false }),
  writer: () => token('e2e-writer'),
  newcomer: () => token('e2e-newcomer', { mfa: false }),
  stale: forged,
}

// As the real service sets them (login.md §6), minus Domain and Secure on a local machine (§14).
const ACCESS = 'Path=/; HttpOnly; SameSite=Lax'
const REFRESH = 'Path=/api/auth; HttpOnly; SameSite=Strict'

// Only the site may read an answer: a credentialed request needs its exact origin.
const corsFor = (request) =>
  request.headers.origin === SITE
    ? { 'Access-Control-Allow-Origin': SITE, 'Access-Control-Allow-Credentials': 'true' }
    : {}

const sessionOf = (request) =>
  /(?:^|;\s*)cx_refresh=([^;]*)/.exec(request.headers.cookie ?? '')?.[1]

const works = (session) => Boolean(session) && Object.hasOwn(SESSIONS, session)

/** A session that no longer works also loses its cookies. */
function unknownSession(reply, cors) {
  const cleared = [`cx_access=; ${ACCESS}; Max-Age=0`, `cx_refresh=; ${REFRESH}; Max-Age=0`]
  return reply(401, {}, { ...cors, 'Set-Cookie': cleared })
}

let refreshCount = 0

function refresh(request, reply) {
  refreshCount += 1
  const cors = corsFor(request)
  const session = sessionOf(request)
  if (session === 'down') return reply(503, {}, cors)
  if (!works(session)) return unknownSession(reply, cors)
  const cookie = `cx_access=${SESSIONS[session]()}; ${ACCESS}; Max-Age=900`
  return reply(200, { success: true }, { ...cors, 'Set-Cookie': cookie })
}

// What the tests set with /e2e/account: the account's language, how late the sign-in answer
// comes, how late the answer to a save comes, and whether the current terms still wait for the
// reader's agreement.
const newAccount = () => ({ language: null, delay: 0, saveDelay: 0, terms: false })
let account = newAccount()
let signedInCount = 0

function signedIn(request, reply) {
  signedInCount += 1
  const headers = { ...corsFor(request), 'Cache-Control': 'no-store' }
  const session = sessionOf(request)
  setTimeout(() => {
    if (session === 'down') return reply(503, {}, headers)
    const known = works(session)
    reply(200, { signedIn: known, language: known ? account.language : null }, headers)
  }, account.delay)
}

async function saveLanguage(request, reply) {
  const cors = corsFor(request)
  const session = sessionOf(request)
  if (session === 'down') return reply(503, {}, cors)
  if (!works(session)) return unknownSession(reply, cors)
  if (account.terms || session === 'stale') return reply(403, {}, cors)
  let body = ''
  for await (const chunk of request) body += chunk
  let language
  try {
    ;({ language } = JSON.parse(body))
  } catch {
    return reply(400, {}, cors)
  }
  account.language = language
  setTimeout(() => reply(200, { language }, cors), account.saveDelay)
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
  if (url.pathname === '/api/auth/signed-in' && request.method === 'GET') {
    return signedIn(request, reply)
  }
  if (url.pathname === '/api/auth/language' && request.method === 'OPTIONS') {
    response.writeHead(204, {
      ...corsFor(request),
      'Access-Control-Allow-Methods': 'POST',
      'Access-Control-Allow-Headers': 'Content-Type',
    })
    return response.end()
  }
  if (url.pathname === '/api/auth/language' && request.method === 'POST') {
    return saveLanguage(request, reply)
  }
  // The /e2e/ addresses are for the tests. The loopback check keeps other machines out; it does
  // not keep out the api container, whose connection can arrive as loopback (Docker Desktop on
  // macOS).
  if (!LOOPBACK.has(request.socket.remoteAddress)) return reply(404, {})
  const sub = url.searchParams.get('sub')
  if (url.pathname === '/e2e/token' && sub) {
    const mfa = url.searchParams.get('mfa') !== '0'
    const expired = url.searchParams.get('expired') === '1'
    const aud = url.searchParams.get('aud') ?? undefined
    const type = url.searchParams.get('type') ?? undefined
    const nickname = url.searchParams.get('nickname') ?? undefined
    return reply(200, { token: token(sub, { mfa, expired, aud, type, nickname }) })
  }
  if (url.pathname === '/e2e/refresh-count') return reply(200, { count: refreshCount })
  if (url.pathname === '/e2e/signed-in-count') return reply(200, { count: signedInCount })
  if (url.pathname === '/e2e/account' && request.method === 'POST') {
    // Only what the address names changes.
    const { language, delay, saveDelay, terms } = Object.fromEntries(url.searchParams)
    if (language) account.language = language === 'none' ? null : language
    if (delay) account.delay = Number(delay)
    if (saveDelay) account.saveDelay = Number(saveDelay)
    if (terms) account.terms = terms === '1'
    return reply(200, {})
  }
  if (url.pathname === '/e2e/reset' && request.method === 'POST') {
    refreshCount = 0
    signedInCount = 0
    account = newAccount()
    return reply(200, {})
  }
  return reply(404, {})
}).listen(PORT, '0.0.0.0')
