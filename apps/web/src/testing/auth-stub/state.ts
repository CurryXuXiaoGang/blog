// In-memory state for the auth stub server
import type { AuthTokens, SendCodePurpose } from '@/lib/auth-api/types'

export type StubOp =
  | 'sendCode'
  | 'register'
  | 'login'
  | 'refresh'
  | 'me'
  | 'legalVersion'
  | 'legalTerms'
  | 'legalPrivacy'
  | 'agree'
  | 'deleteAccount'
  | 'resetPassword'

export type StubFault = { status: number; body?: unknown } | { network: true } | { delayMs: number }

export type StubRequest = {
  op: StubOp
  headers: Record<string, string>
  body: unknown
}

export type StubUser = {
  email: string
  password: string
  nickname: string
  id: string
}

export type StubLegal = {
  version: string
  terms: string
  privacy: string
}

export type StubToken = {
  email: string
  iat: number
  exp: number
  generation: number
}

export type StubState = {
  users: Map<string, StubUser>
  codes: Map<string, string> // '${purpose}:${email}' -> code
  tokens: Map<string, StubToken> // token string -> payload
  generation: number // incremented on revokeAll
  legal: StubLegal | null
  nextFaults: Map<StubOp, StubFault>
  allFaults: Map<StubOp, StubFault>
  nextDelays: Map<StubOp, number>
  requests: StubRequest[]
}

export function createState(): StubState {
  return {
    users: new Map(),
    codes: new Map(),
    tokens: new Map(),
    generation: 0,
    legal: null,
    nextFaults: new Map(),
    allFaults: new Map(),
    nextDelays: new Map(),
    requests: [],
  }
}

function normalizeEmail(email: unknown): string {
  return String(email ?? '')
    .trim()
    .toLowerCase()
}

function makeTokenStr(payload: { sub: string; iat: number; exp: number }): string {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url')
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url')
  return `${header}.${body}.stub`
}

function decodeToken(token: string): { sub: string; iat: number; exp: number } | null {
  const parts = token.split('.')
  if (parts.length !== 3) return null
  try {
    return JSON.parse(Buffer.from(parts[1]!, 'base64url').toString('utf-8')) as {
      sub: string
      iat: number
      exp: number
    }
  } catch {
    return null
  }
}

export function stubSeedUser(
  state: StubState,
  user: { email: string; password: string; nickname?: string },
): void {
  const email = normalizeEmail(user.email)
  const id = `stub-${email}`
  state.users.set(email, {
    email,
    password: user.password,
    nickname: user.nickname ?? email.split('@')[0]?.slice(0, 64) ?? email,
    id,
  })
}

export function stubIssueCode(
  state: StubState,
  email: string,
  code: string,
  purpose: SendCodePurpose = 'register',
): void {
  state.codes.set(`${purpose}:${normalizeEmail(email)}`, code)
}

export function stubSetPassword(state: StubState, email: string, password: string): void {
  const normalEmail = normalizeEmail(email)
  const user = state.users.get(normalEmail)
  if (!user) return
  user.password = password
  // invalidate all tokens for this email so pre-reset tokens stop working
  for (const [token, payload] of state.tokens) {
    if (payload.email === normalEmail) {
      state.tokens.delete(token)
    }
  }
}

export function stubMintTokens(
  state: StubState,
  email: string,
  ttl?: { accessSec?: number; refreshSec?: number },
): AuthTokens {
  const normalEmail = normalizeEmail(email)
  const now = Math.floor(Date.now() / 1000)
  const accessSec = ttl?.accessSec ?? 7200
  const refreshSec = ttl?.refreshSec ?? 2592000
  const sub = `stub-${normalEmail}`

  const accessPayload = { sub, iat: now, exp: now + accessSec }
  const refreshPayload = { sub, iat: now, exp: now + refreshSec }

  const accessToken = makeTokenStr(accessPayload)
  const refreshToken = makeTokenStr(refreshPayload)

  state.tokens.set(accessToken, {
    email: normalEmail,
    iat: now,
    exp: now + accessSec,
    generation: state.generation,
  })
  state.tokens.set(refreshToken, {
    email: normalEmail,
    iat: now,
    exp: now + refreshSec,
    generation: state.generation,
  })

  return { accessToken, refreshToken }
}

export function stubValidateToken(state: StubState, token: string): { email: string } | null {
  const stored = state.tokens.get(token)
  if (!stored) return null
  if (stored.generation < state.generation) return null
  const now = Math.floor(Date.now() / 1000)
  if (stored.exp <= now) return null
  return { email: stored.email }
}

export function stubDeleteUser(state: StubState, email: string): void {
  const normalEmail = normalizeEmail(email)
  state.users.delete(normalEmail)
  for (const [token, payload] of state.tokens) {
    if (payload.email === normalEmail) {
      state.tokens.delete(token)
    }
  }
}

export function stubGetFault(state: StubState, op: StubOp): StubFault | null {
  const next = state.nextFaults.get(op)
  if (next) {
    state.nextFaults.delete(op)
    return next
  }
  return state.allFaults.get(op) ?? null
}

export { normalizeEmail, makeTokenStr, decodeToken }
export type { SendCodePurpose }
