// Real HTTP auth stub — implements the mysecretary API shape for tests.
// Cooldown/rate-limit counting is NOT simulated; use failNext/failAll to inject those responses.
// Basis: 2026-12-24 read-only check of mysecretary auth.controller.ts / auth.service.ts / verification-code.service.ts.
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AuthTokens, SendCodePurpose } from '@/lib/auth-api/types'
import {
  createState,
  stubSeedUser,
  stubIssueCode,
  stubMintTokens,
  stubValidateToken,
  stubDeleteUser,
  stubGetFault,
  stubSetPassword,
  normalizeEmail,
  type StubOp,
  type StubFault,
  type StubRequest,
} from './state.ts'

export type { StubOp, StubFault, StubRequest }

// Info passed to the onRequest callback — never includes key values or tokens.
export type StubRequestInfo = {
  op: StubOp | null
  url: string
  method: string
  headers: Record<string, string>
}

export type AuthStub = {
  baseUrl: string
  requests: StubRequest[]
  seedUser(user: { email: string; password: string; nickname?: string }): void
  issueCode(email: string, code: string, purpose?: SendCodePurpose): void
  mintTokens(email: string, ttl?: { accessSec?: number; refreshSec?: number }): AuthTokens
  failNext(op: StubOp, fault: StubFault): void
  failAll(op: StubOp, fault: StubFault | null): void
  delayNext(op: StubOp, ms: number): void
  revokeAll(): void
  setLegal(v: { version: string; terms: string; privacy: string }): void
  reset(): void
  close(): Promise<void>
}

// Independent copy of the nickname rule — mirrors mysecretary backend/src/users/profile-name.ts.
// Kept separate from the site's validateNickname so the stub can catch site-side regressions.
function parseProfileName(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const name = raw.trim()
  const length = [...name].length
  if (length < 1 || length > 20) return null
  if (/[\p{Cc}\p{Zl}\p{Zp}]/u.test(name)) return null
  return name
}

// Password validation matching mysecretary's passwordRuleError (password-rules.ts):
// 8–64 chars, at least one letter AND at least one digit. No case requirement.
function validatePassword(pw: string): string | null {
  if (pw.length < 8) return '密码至少需要 8 位'
  if (pw.length > 64) return '密码最多 64 位'
  if (!/[A-Za-z]/.test(pw) || !/\d/.test(pw)) return '密码需要同时包含字母和数字'
  return null
}

function json(res: ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body)
  res.writeHead(status, {
    'Content-Type': 'application/json',
    'Content-Length': Buffer.byteLength(payload),
  })
  res.end(payload)
}

function readBody(req: IncomingMessage): Promise<unknown> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = []
    req.on('data', (c: Buffer) => chunks.push(c))
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf-8')
      try {
        resolve(raw.length ? (JSON.parse(raw) as unknown) : null)
      } catch {
        resolve(null)
      }
    })
    req.on('error', () => resolve(null))
  })
}

function getHeaders(req: IncomingMessage): Record<string, string> {
  const result: Record<string, string> = {}
  for (const [k, v] of Object.entries(req.headers)) {
    if (typeof v === 'string') result[k.toLowerCase()] = v
    else if (Array.isArray(v)) result[k.toLowerCase()] = v.join(', ')
  }
  return result
}

function extractBearer(headers: Record<string, string>): string | null {
  const auth = headers['authorization']
  if (!auth?.startsWith('Bearer ')) return null
  return auth.slice(7)
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

export async function startAuthStub(options?: {
  port?: number
  /** When set, sendCode auto-issues this code and register accepts it for any email. */
  fixedCode?: string
  /** Called after each recognised request is recorded (for CLI request logging). */
  onRequest?: (info: StubRequestInfo) => void
}): Promise<AuthStub> {
  const state = createState()

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = req.url ?? '/'
    const method = req.method ?? 'GET'
    const headers = getHeaders(req)
    const body = method !== 'GET' ? await readBody(req) : null

    // Route to operation
    let op: StubOp | null = null
    if (method === 'POST' && url === '/api/auth/email/send-code') op = 'sendCode'
    else if (method === 'POST' && url === '/api/auth/register') op = 'register'
    else if (method === 'POST' && url === '/api/auth/login') op = 'login'
    else if (method === 'POST' && url === '/api/auth/refresh') op = 'refresh'
    else if (method === 'GET' && url === '/api/users/me') op = 'me'
    else if (method === 'DELETE' && url === '/api/users/me') op = 'deleteAccount'
    else if (method === 'GET' && url === '/api/legal/version') op = 'legalVersion'
    else if (method === 'GET' && url === '/api/legal/terms') op = 'legalTerms'
    else if (method === 'GET' && url === '/api/legal/privacy') op = 'legalPrivacy'
    else if (method === 'POST' && url === '/api/legal/agree') op = 'agree'
    else if (method === 'POST' && url === '/api/auth/password/reset') op = 'resetPassword'

    // Notify CLI listener before the 404 guard so all requests are visible
    options?.onRequest?.({ op, url, method, headers })

    if (!op) {
      json(res, 404, { statusCode: 404, message: 'Not Found' })
      return
    }

    // Record request
    state.requests.push({ op, headers, body })

    // Consume pending delay before fault checks
    const pendingDelay = state.nextDelays.get(op)
    if (pendingDelay !== undefined) {
      state.nextDelays.delete(op)
      await delay(pendingDelay)
    }

    // Check faults
    const fault = stubGetFault(state, op)
    if (fault) {
      if ('network' in fault) {
        req.socket?.destroy()
        return
      }
      if ('delayMs' in fault) {
        await delay(fault.delayMs)
        json(res, 200, {})
        return
      }
      json(res, fault.status, fault.body ?? { statusCode: fault.status, message: 'Injected error' })
      return
    }

    // Handle each operation
    if (op === 'sendCode') {
      const b = body as Record<string, unknown>
      const email = normalizeEmail(b['email'])
      const purpose = String(b['purpose'] ?? '')
      if (purpose !== 'register' && purpose !== 'reset_password') {
        json(res, 400, { statusCode: 400, message: 'purpose 无效' })
        return
      }
      if (purpose === 'register') {
        const existing = state.users.get(email)
        if (existing) {
          json(res, 409, { statusCode: 409, message: '该邮箱已注册' })
          return
        }
        // fixedCode: pre-issue so the register step works without calling issueCode
        if (options?.fixedCode) {
          stubIssueCode(state, email, options.fixedCode, 'register')
        }
      } else {
        // reset_password: same 200 for registered and unregistered; only record code for registered
        if (state.users.get(email) && options?.fixedCode) {
          stubIssueCode(state, email, options.fixedCode, 'reset_password')
        }
      }
      json(res, 200, { resendAfterSeconds: 60 })
      return
    }

    if (op === 'register') {
      const b = body as Record<string, unknown>
      const email = normalizeEmail(b['email'])
      const code = String(b['code'] ?? '')
      const password = String(b['password'] ?? '')

      // Nickname is checked first, before password and verification code
      const nickname = parseProfileName(b['nickname'])
      if (nickname === null) {
        json(res, 400, {
          statusCode: 400,
          message: ['名字需要 1 到 20 个字符，不能包含换行'],
          error: 'Bad Request',
        })
        return
      }

      const pwError = validatePassword(password)
      if (pwError) {
        json(res, 400, { statusCode: 400, message: pwError })
        return
      }

      const registerCodeKey = `register:${email}`
      const expectedCode = state.codes.get(registerCodeKey)
      // fixedCode: also accept the fixed code directly (register without prior sendCode)
      const codeOk =
        (expectedCode !== undefined && expectedCode === code) ||
        (options?.fixedCode !== undefined && code === options.fixedCode)
      if (!codeOk) {
        json(res, 400, { statusCode: 400, message: '验证码错误或已过期' })
        return
      }

      // Remove used code
      state.codes.delete(registerCodeKey)

      const id = `stub-${email}`
      state.users.set(email, { email, password, nickname, id })

      const tokens = stubMintTokens(state, email)
      json(res, 201, {
        accessToken: tokens.accessToken,
        refreshToken: tokens.refreshToken,
        isNew: true,
        user: { id, nickname, avatarUrl: null, timezone: 'Asia/Shanghai' },
      })
      return
    }

    if (op === 'login') {
      const b = body as Record<string, unknown>
      const email = normalizeEmail(b['email'])
      const password = String(b['password'] ?? '')
      const user = state.users.get(email)
      if (!user || user.password !== password) {
        json(res, 401, { statusCode: 401, message: '邮箱或密码错误' })
        return
      }
      const tokens = stubMintTokens(state, email)
      json(res, 200, {
        accessToken: tokens.accessToken,
        refreshToken: tokens.refreshToken,
        isNew: false,
        user: { id: user.id, nickname: user.nickname, avatarUrl: null, timezone: 'Asia/Shanghai' },
      })
      return
    }

    if (op === 'refresh') {
      const b = body as Record<string, unknown>
      const refreshToken = String(b['refreshToken'] ?? '')
      const info = stubValidateToken(state, refreshToken)
      if (!info) {
        json(res, 401, { statusCode: 401, message: 'refresh token 已过期，请重新登录' })
        return
      }
      const tokens = stubMintTokens(state, info.email)
      json(res, 201, { accessToken: tokens.accessToken, refreshToken: tokens.refreshToken })
      return
    }

    if (op === 'me') {
      const token = extractBearer(headers)
      if (!token) {
        json(res, 401, { statusCode: 401, message: 'token 无效或已过期' })
        return
      }
      const info = stubValidateToken(state, token)
      if (!info) {
        json(res, 401, { statusCode: 401, message: 'token 无效或已过期' })
        return
      }
      const user = state.users.get(info.email)
      if (!user) {
        json(res, 401, { statusCode: 401, message: 'token 无效或已过期' })
        return
      }
      json(res, 200, {
        id: user.id,
        nickname: user.nickname,
        avatarUrl: null,
        timezone: 'Asia/Shanghai',
        createdAt: new Date().toISOString(),
      })
      return
    }

    if (op === 'legalVersion') {
      json(res, 200, {
        termsVersion: state.legal?.version ?? null,
        privacyVersion: state.legal?.version ?? null,
      })
      return
    }

    if (op === 'legalTerms') {
      if (!state.legal) {
        json(res, 404, { statusCode: 404, message: 'No active terms document found' })
        return
      }
      json(res, 200, { version: state.legal.version, html: state.legal.terms })
      return
    }

    if (op === 'legalPrivacy') {
      if (!state.legal) {
        json(res, 404, { statusCode: 404, message: 'No active privacy document found' })
        return
      }
      json(res, 200, { version: state.legal.version, html: state.legal.privacy })
      return
    }

    if (op === 'agree') {
      const token = extractBearer(headers)
      if (!token) {
        json(res, 401, { statusCode: 401, message: 'token 无效或已过期' })
        return
      }
      const info = stubValidateToken(state, token)
      if (!info) {
        json(res, 401, { statusCode: 401, message: 'token 无效或已过期' })
        return
      }
      const b = body as Record<string, unknown>
      const version = String(b['version'] ?? '')
      if (!state.legal || state.legal.version !== version) {
        json(res, 400, { statusCode: 400, message: 'Invalid or outdated version' })
        return
      }
      json(res, 201, { success: true })
      return
    }

    if (op === 'deleteAccount') {
      const token = extractBearer(headers)
      if (!token) {
        json(res, 401, { statusCode: 401, message: 'token 无效或已过期' })
        return
      }
      const info = stubValidateToken(state, token)
      if (!info) {
        json(res, 401, { statusCode: 401, message: 'token 无效或已过期' })
        return
      }
      stubDeleteUser(state, info.email)
      json(res, 200, { success: true, message: '账号已注销' })
      return
    }

    if (op === 'resetPassword') {
      const b = body as Record<string, unknown>
      const email = normalizeEmail(b['email'])
      const code = String(b['code'] ?? '')
      const newPassword = String(b['newPassword'] ?? '')

      const pwError = validatePassword(newPassword)
      if (pwError) {
        json(res, 400, { statusCode: 400, message: pwError })
        return
      }

      const resetCodeKey = `reset_password:${email}`
      const expectedCode = state.codes.get(resetCodeKey)
      if (expectedCode === undefined || expectedCode !== code) {
        json(res, 400, { statusCode: 400, message: '验证码错误或已过期' })
        return
      }

      state.codes.delete(resetCodeKey)
      stubSetPassword(state, email, newPassword)
      json(res, 200, { success: true })
      return
    }

    json(res, 404, { statusCode: 404, message: 'Not Found' })
  }

  const server = createServer((req, res) => {
    handle(req, res).catch(() => {
      if (!res.headersSent) {
        json(res, 500, { statusCode: 500, message: 'Internal stub error' })
      }
    })
  })

  await new Promise<void>((resolve) => {
    server.listen(options?.port ?? 0, '127.0.0.1', resolve)
  })

  const address = server.address()
  const port = typeof address === 'object' && address ? address.port : 0
  const baseUrl = `http://127.0.0.1:${port}/api`

  return {
    baseUrl,
    get requests() {
      return state.requests
    },
    seedUser(user) {
      stubSeedUser(state, user)
    },
    issueCode(email, code, purpose) {
      stubIssueCode(state, email, code, purpose)
    },
    mintTokens(email, ttl) {
      return stubMintTokens(state, email, ttl)
    },
    failNext(op, fault) {
      state.nextFaults.set(op, fault)
    },
    failAll(op, fault) {
      if (fault === null) {
        state.allFaults.delete(op)
      } else {
        state.allFaults.set(op, fault)
      }
    },
    delayNext(op, ms) {
      state.nextDelays.set(op, ms)
    },
    revokeAll() {
      state.generation++
    },
    setLegal(v) {
      state.legal = v
    },
    reset() {
      state.users.clear()
      state.codes.clear()
      state.tokens.clear()
      state.generation = 0
      state.legal = null
      state.nextFaults.clear()
      state.allFaults.clear()
      state.nextDelays.clear()
      state.requests.length = 0
    },
    close() {
      return new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()))
      })
    },
  }
}
