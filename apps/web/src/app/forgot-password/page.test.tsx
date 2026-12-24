import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render } from '@testing-library/react'
import React from 'react'

// ── Mocks ─────────────────────────────────────────────────────────────────

vi.mock('next/navigation', () => ({
  redirect: vi.fn(() => {
    throw new Error('REDIRECT')
  }),
}))

vi.mock('@/lib/session/next', () => ({
  rejectIfCrossSite: vi.fn().mockResolvedValue({ ok: true }),
  getNextCookieJar: vi.fn().mockResolvedValue({
    get: () => undefined,
    set: vi.fn(),
    delete: vi.fn(),
  }),
  getCallContext: vi.fn().mockResolvedValue({ clientIp: null }),
}))

vi.mock('@/lib/session', () => ({
  getSessionUser: vi.fn(),
  writeSession: vi.fn(),
}))

vi.mock('@/lib/auth-api', async () => {
  const actual = await vi.importActual<typeof import('@/lib/auth-api')>('@/lib/auth-api')
  return { ...actual, getAuthApi: vi.fn().mockReturnValue({}) }
})

import { redirect } from 'next/navigation'
import { getSessionUser } from '@/lib/session'
import type { CurrentUser } from '@/lib/auth-api'

// ── Helpers ────────────────────────────────────────────────────────────────

const MOCK_USER: CurrentUser = {
  id: '1',
  nickname: 'alice',
  avatarUrl: null,
  timezone: 'UTC',
  createdAt: '2024-01-01T00:00:00Z',
}

type SearchParamsValue = string | string[] | undefined

function makeSearchParams(
  params: Record<string, string> = {},
): Promise<Record<string, SearchParamsValue>> {
  return Promise.resolve(params)
}

beforeEach(() => {
  vi.mocked(redirect).mockClear()
})

// ── Tests ──────────────────────────────────────────────────────────────────

describe('忘记密码页的内容与访问 / 已登录用户访问重置页', () => {
  it('已登录且 next="/account" → redirect("/account")', async () => {
    vi.mocked(getSessionUser).mockResolvedValue({
      status: 'authenticated',
      user: MOCK_USER,
    })

    const ForgotPasswordPage = (await import('./page')).default

    await expect(
      ForgotPasswordPage({ searchParams: makeSearchParams({ next: '/account' }) }),
    ).rejects.toThrow('REDIRECT')

    expect(vi.mocked(redirect)).toHaveBeenCalledWith('/account')
  })

  it('已登录且无 next 参数 → redirect("/")', async () => {
    vi.mocked(getSessionUser).mockResolvedValue({
      status: 'authenticated',
      user: MOCK_USER,
    })

    const ForgotPasswordPage = (await import('./page')).default

    await expect(ForgotPasswordPage({ searchParams: makeSearchParams({}) })).rejects.toThrow(
      'REDIRECT',
    )

    expect(vi.mocked(redirect)).toHaveBeenCalledWith('/')
  })

  it('已登录且 next="//evil.example" → redirect("/")', async () => {
    vi.mocked(getSessionUser).mockResolvedValue({
      status: 'authenticated',
      user: MOCK_USER,
    })

    const ForgotPasswordPage = (await import('./page')).default

    await expect(
      ForgotPasswordPage({ searchParams: makeSearchParams({ next: '//evil.example' }) }),
    ).rejects.toThrow('REDIRECT')

    expect(vi.mocked(redirect)).toHaveBeenCalledWith('/')
  })

  it('已登录且 next="https://evil.example/" → redirect("/")', async () => {
    vi.mocked(getSessionUser).mockResolvedValue({
      status: 'authenticated',
      user: MOCK_USER,
    })

    const ForgotPasswordPage = (await import('./page')).default

    await expect(
      ForgotPasswordPage({ searchParams: makeSearchParams({ next: 'https://evil.example/' }) }),
    ).rejects.toThrow('REDIRECT')

    expect(vi.mocked(redirect)).toHaveBeenCalledWith('/')
  })

  it('未登录时不调用 redirect，渲染包含 h1「重置密码」的页面', async () => {
    vi.mocked(getSessionUser).mockResolvedValue({ status: 'anonymous' })

    const ForgotPasswordPage = (await import('./page')).default

    const element = await ForgotPasswordPage({ searchParams: makeSearchParams({}) })
    const { getAllByRole } = render(element as React.ReactElement)
    expect(vi.mocked(redirect)).not.toHaveBeenCalled()
    const headings = getAllByRole('heading', { level: 1 })
    expect(headings).toHaveLength(1)
    expect(headings[0].textContent).toBe('重置密码')
  })
})

describe('忘记密码页的内容与访问 / SEO 设置', () => {
  it('页面 metadata 含 robots: { index: false }', async () => {
    const mod = await import('./page')
    const meta = (mod as Record<string, unknown>)['metadata']
    if (meta) {
      expect((meta as Record<string, unknown>)['robots']).toEqual({ index: false })
    } else {
      const genMeta = (mod as Record<string, unknown>)['generateMetadata'] as
        (() => Record<string, unknown>) | undefined
      expect(genMeta).toBeDefined()
      const result = genMeta!()
      expect(result['robots']).toEqual({ index: false })
    }
  })
})
