/**
 * Signs a browser context in against the fake login service (e2e/fake-auth/server.mjs): puts in
 * the two cookies the real one would leave on localhost, where ports share cookies.
 */
import type { BrowserContext } from '@playwright/test'

// The variable is for this file's own test (src/e2e-auth.test.ts), which runs its own server.
const FAKE_AUTH = process.env['E2E_FAKE_AUTH_URL'] ?? 'http://127.0.0.1:5175'

export type Kind =
  'author' | 'no-mfa' | 'stranger' | 'writer' | 'reader' | 'other-reader' | 'newcomer'

/** The token parameters of each kind; the author is AUTHOR_ACCOUNT_ID in scripts/e2e.sh. */
const TOKEN_QUERY: Record<Kind, string> = {
  author: 'sub=e2e-author',
  'no-mfa': 'sub=e2e-author&mfa=0',
  stranger: 'sub=e2e-stranger',
  reader: `sub=e2e-reader&mfa=0&nickname=${encodeURIComponent('读者甲')}`,
  'other-reader': 'sub=e2e-other-reader&mfa=0',
  // invited only while a spec lists it (seed.ts addWriter)
  writer: 'sub=e2e-writer',
  // signed in, without two-step verification, and not writing yet
  newcomer: 'sub=e2e-newcomer&mfa=0',
}

async function send(path: string, init?: RequestInit): Promise<unknown> {
  const response = await fetch(`${FAKE_AUTH}${path}`, init)
  if (!response.ok) throw new Error(`假登录服务 ${path} 返回 ${response.status}`)
  return response.json()
}

/** What fetch reports as the cause when the other end drops the connection. */
const DROPPED = new Set<unknown>(['UND_ERR_SOCKET', 'ECONNRESET'])

/**
 * Sends once more when the connection is dropped. One e2e run failed with `other side closed`
 * here, and the cause was not found. The guess is that an idle connection the peer had closed was
 * used again, but replaying it inside Playwright's beforeAll/beforeEach, with the same Node
 * version and the same waits, did not reproduce it.
 *
 * The first request may have arrived before the drop, so everything sent through here must be
 * harmless to send twice: the fake service's reads, a freshly signed token, settings given as
 * values, and a reset.
 */
async function call(path: string, init?: RequestInit): Promise<unknown> {
  try {
    return await send(path, init)
  } catch (error) {
    const cause = (error as Error).cause as { code?: unknown } | undefined
    if (!DROPPED.has(cause?.code)) throw error
    return send(path, init)
  }
}

/** Sets what the fake login service says of the account; what is left out stays as it was. */
export async function setAccount(opts: {
  language?: 'zh' | 'en' | null
  delay?: number
  /** How late the answer to a save comes; the language itself is kept at once. */
  saveDelay?: number
  terms?: boolean
}): Promise<void> {
  const query = new URLSearchParams()
  if (opts.language !== undefined) query.set('language', opts.language ?? 'none')
  if (opts.delay !== undefined) query.set('delay', String(opts.delay))
  if (opts.saveDelay !== undefined) query.set('saveDelay', String(opts.saveDelay))
  if (opts.terms !== undefined) query.set('terms', opts.terms ? '1' : '0')
  await call(`/e2e/account?${query}`, { method: 'POST' })
}

export async function signedInCount(): Promise<number> {
  return ((await call('/e2e/signed-in-count')) as { count: number }).count
}

/**
 * `access` is the state of cx_access; `session` replaces the cx_refresh value, which decides what
 * the refresh endpoint answers (`stale`, `expired`, `down`). `account` stands in for the kind's own
 * account until the access token is renewed.
 */
export async function signIn(
  context: BrowserContext,
  kind: Kind,
  opts: { access?: 'valid' | 'expired' | 'none'; session?: string; account?: string } = {},
): Promise<void> {
  const { access = 'valid', session = kind } = opts
  const common = { domain: 'localhost', httpOnly: true, secure: false }
  await context.addCookies([
    { ...common, name: 'cx_refresh', value: session, path: '/api/auth', sameSite: 'Strict' },
  ])
  if (access === 'none') return
  const expired = access === 'expired' ? '&expired=1' : ''
  const other = kind === 'newcomer' ? `sub=${opts.account}&mfa=0` : `sub=${opts.account}`
  const query = opts.account ? other : TOKEN_QUERY[kind]
  const { token } = (await call(`/e2e/token?${query}${expired}`)) as { token: string }
  await context.addCookies([
    { ...common, name: 'cx_access', value: token, path: '/', sameSite: 'Lax' },
  ])
}

export async function refreshCount(): Promise<number> {
  return ((await call('/e2e/refresh-count')) as { count: number }).count
}

export async function resetFakeAuth(): Promise<void> {
  await call('/e2e/reset', { method: 'POST' })
}
