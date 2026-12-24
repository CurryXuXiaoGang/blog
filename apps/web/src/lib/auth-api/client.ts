import { isIP } from 'node:net'
import type { AuthApi, AuthOperation, CallContext, LegalKind, Result } from './types'
import { normalizeError } from './errors'
import {
  parseSendCode,
  parseAuthSession,
  parseTokens,
  parseCurrentUser,
  parseLegalVersion,
  parseLegalDocument,
  parseSuccess,
} from './guards'

type ParseFn<T> = (body: unknown) => T | null

// Operations that carry X-Service-Key and X-Trusted-Client-IP
const IP_KEYED_OPS = new Set<AuthOperation>(['sendCode', 'register', 'login', 'resetPassword'])

export const DEFAULT_TIMEOUT_MS = 15000

export function createAuthApi(options: {
  baseUrl: string
  serviceKey?: string | null
  timeoutMs?: number
  fetchImpl?: typeof fetch
  onContractMismatch?: (operation: AuthOperation) => void
}): AuthApi {
  const { baseUrl, serviceKey, timeoutMs = DEFAULT_TIMEOUT_MS, onContractMismatch } = options
  const fetchFn = options.fetchImpl ?? fetch

  async function call<T>(
    operation: AuthOperation,
    request: {
      method: 'GET' | 'POST' | 'DELETE'
      path: string
      body?: unknown
      bearer?: string
      ctx: CallContext
    },
    parse: ParseFn<T>,
  ): Promise<Result<T>> {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    }

    // Bearer token for me and agree
    if (request.bearer) {
      headers['Authorization'] = `Bearer ${request.bearer}`
    }

    if (IP_KEYED_OPS.has(operation) && serviceKey) {
      headers['X-Service-Key'] = serviceKey
      const ip = request.ctx.clientIp
      // isIP returns 4 (IPv4), 6 (IPv6), or 0 (invalid). Only a single address is allowed.
      if (ip && isIP(ip) !== 0) {
        headers['X-Trusted-Client-IP'] = ip
      }
    }

    let status: number | null = null
    let bodyData: unknown = null
    let cause: 'timeout' | 'network' | undefined

    try {
      const response = await fetchFn(`${baseUrl}${request.path}`, {
        method: request.method,
        headers,
        body: request.body !== undefined ? JSON.stringify(request.body) : undefined,
        signal: AbortSignal.timeout(timeoutMs),
      })

      status = response.status

      const text = await response.text()
      try {
        bodyData = text.length > 0 ? (JSON.parse(text) as unknown) : null
      } catch {
        bodyData = null
      }

      if (response.ok) {
        const parsed = parse(bodyData)
        if (parsed === null) {
          onContractMismatch?.(operation)
          return {
            ok: false,
            error: normalizeError({ operation, status, body: bodyData }),
          }
        }
        return { ok: true, value: parsed }
      }

      return {
        ok: false,
        error: normalizeError({ operation, status, body: bodyData }),
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'TimeoutError') {
        cause = 'timeout'
      } else {
        cause = 'network'
      }
      return {
        ok: false,
        error: normalizeError({ operation, status, body: bodyData, cause }),
      }
    }
  }

  return {
    sendCode(input, ctx) {
      return call(
        'sendCode',
        {
          method: 'POST',
          path: '/auth/email/send-code',
          body: { email: input.email, purpose: input.purpose },
          ctx,
        },
        parseSendCode,
      )
    },
    register(input, ctx) {
      return call(
        'register',
        { method: 'POST', path: '/auth/register', body: input, ctx },
        parseAuthSession,
      )
    },
    login(input, ctx) {
      return call(
        'login',
        { method: 'POST', path: '/auth/login', body: input, ctx },
        parseAuthSession,
      )
    },
    refresh(input, ctx) {
      return call(
        'refresh',
        { method: 'POST', path: '/auth/refresh', body: input, ctx },
        parseTokens,
      )
    },
    me(accessToken, ctx) {
      return call(
        'me',
        { method: 'GET', path: '/users/me', bearer: accessToken, ctx },
        parseCurrentUser,
      )
    },
    legalVersion(ctx) {
      return call('legalVersion', { method: 'GET', path: '/legal/version', ctx }, parseLegalVersion)
    },
    legalDocument(kind: LegalKind, ctx) {
      return call(
        'legalDocument',
        { method: 'GET', path: `/legal/${kind}`, ctx },
        parseLegalDocument,
      )
    },
    agree(input, accessToken, ctx) {
      return call(
        'agree',
        { method: 'POST', path: '/legal/agree', body: input, bearer: accessToken, ctx },
        parseSuccess,
      )
    },
    deleteAccount(accessToken, ctx) {
      return call(
        'deleteAccount',
        { method: 'DELETE', path: '/users/me', bearer: accessToken, ctx },
        parseSuccess,
      )
    },
    resetPassword(input, ctx) {
      return call(
        'resetPassword',
        {
          method: 'POST',
          path: '/auth/password/reset',
          body: { email: input.email, code: input.code, newPassword: input.newPassword },
          ctx,
        },
        parseSuccess,
      )
    },
  }
}
