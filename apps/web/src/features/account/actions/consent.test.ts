// @vitest-environment node
import { describe, it, expect, vi } from 'vitest'
import type { AuthApi, CallContext, ApiError } from '@/lib/auth-api'
import type { Logger } from '@/lib/logging/logger'

import { recordConsent } from './consent'

const mockCtx: CallContext = { clientIp: null }

function makeApi(agreeFn: AuthApi['agree']): AuthApi {
  return {
    agree: agreeFn,
    sendCode: vi.fn() as unknown as AuthApi['sendCode'],
    register: vi.fn() as unknown as AuthApi['register'],
    login: vi.fn() as unknown as AuthApi['login'],
    refresh: vi.fn() as unknown as AuthApi['refresh'],
    me: vi.fn() as unknown as AuthApi['me'],
    legalVersion: vi.fn() as unknown as AuthApi['legalVersion'],
    legalDocument: vi.fn() as unknown as AuthApi['legalDocument'],
    deleteAccount: vi.fn() as unknown as AuthApi['deleteAccount'],
    resetPassword: vi.fn() as unknown as AuthApi['resetPassword'],
  }
}

function makeLogger(): Logger {
  return { info: vi.fn(), warn: vi.fn(), error: vi.fn() }
}

describe('recordConsent', () => {
  it('注册须同意协议 / 注册成功后记录协议版本 → recorded', async () => {
    const api = makeApi(async () => ({ ok: true, value: { success: true as const } }))
    const logger = makeLogger()

    const result = await recordConsent({
      api,
      ctx: mockCtx,
      accessToken: 'test-access-token',
      termsVersion: '2026-12-03',
      logger,
    })

    expect(result).toBe('recorded')
  })

  it('termsVersion 为 null → skipped', async () => {
    const api = makeApi(vi.fn() as unknown as AuthApi['agree'])
    const logger = makeLogger()

    const result = await recordConsent({
      api,
      ctx: mockCtx,
      accessToken: 'test-access-token',
      termsVersion: null,
      logger,
    })

    expect(result).toBe('skipped')
    expect(api.agree).not.toHaveBeenCalled()
  })

  it('注册须同意协议 / 记录失败不影响注册 → failed（替身 500）', async () => {
    const failError: ApiError = {
      kind: 'unavailable',
      status: 500,
      message: '服务暂时不可用，请稍后重试',
    }
    const api = makeApi(async () => ({ ok: false, error: failError }))
    const logger = makeLogger()

    const result = await recordConsent({
      api,
      ctx: mockCtx,
      accessToken: 'test-access-token',
      termsVersion: '2026-12-03',
      logger,
    })

    expect(result).toBe('failed')
    expect(logger.error).toHaveBeenCalled()
  })
})
