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
  clearSession: vi.fn(),
  renewIfNeeded: vi.fn(),
  createRecordingJar: vi.fn(),
  ACCESS_COOKIE: 'cx_access_token',
  REFRESH_COOKIE: 'cx_refresh_token',
}))

vi.mock('@/lib/auth-api', async () => {
  const actual = await vi.importActual<typeof import('@/lib/auth-api')>('@/lib/auth-api')
  return { ...actual, getAuthApi: vi.fn().mockReturnValue({}) }
})

vi.mock('@/features/account/actions/logout', () => ({
  logoutAction: vi.fn(),
}))

vi.mock('@/components/RetryLink', () => ({
  RetryLink: () => React.createElement('a', { href: '#' }, '重试'),
}))

import { redirect } from 'next/navigation'
import { getSessionUser } from '@/lib/session'
import type { CurrentUser } from '@/lib/auth-api'

const MOCK_USER: CurrentUser = {
  id: '1',
  nickname: 'alice',
  avatarUrl: null,
  timezone: 'UTC',
  createdAt: '2024-01-01T00:00:00Z',
}

beforeEach(() => {
  vi.mocked(redirect).mockClear()
  vi.mocked(getSessionUser).mockReset()
})

// ── 受保护页面需要登录 / 未登录访问账号页 ───────────────────────────────────

describe('受保护页面需要登录 / 匿名访问账号页', () => {
  it('匿名 → redirect("/login?next=%2Faccount")', async () => {
    vi.mocked(getSessionUser).mockResolvedValue({ status: 'anonymous' })

    const AccountPage = (await import('./page')).default

    await expect(AccountPage()).rejects.toThrow('REDIRECT')
    expect(vi.mocked(redirect)).toHaveBeenCalledWith('/login?next=%2Faccount')
  })
})

// ── 账号页已登录 ───────────────────────────────────────────────────────────

describe('账号入口与账号页 / 已登录显示昵称与退出按钮', () => {
  it('已登录 → 显示昵称「alice」和「退出登录」按钮', async () => {
    vi.mocked(getSessionUser).mockResolvedValue({ status: 'authenticated', user: MOCK_USER })

    const AccountPage = (await import('./page')).default

    const element = await AccountPage()
    const { getByText, getByRole } = render(element as React.ReactElement)

    expect(getByText('alice')).toBeInTheDocument()
    expect(getByRole('button', { name: '退出登录' })).toBeInTheDocument()
  })

  it('h1 は「账号」が一つだけ', async () => {
    vi.mocked(getSessionUser).mockResolvedValue({ status: 'authenticated', user: MOCK_USER })

    const AccountPage = (await import('./page')).default

    const element = await AccountPage()
    const { getAllByRole } = render(element as React.ReactElement)
    const h1s = getAllByRole('heading', { level: 1 })
    expect(h1s).toHaveLength(1)
    expect(h1s[0]).toHaveTextContent('账号')
  })
})

// ── unavailable 競合 ────────────────────────────────────────────────────────

describe('受保护页面需要登录 / 拦截层与页面之间的竞态', () => {
  it('getSessionUser が unavailable → 就地表示「服务暂时不可用，请稍后重试」と「重试」', async () => {
    vi.mocked(getSessionUser).mockResolvedValue({ status: 'unavailable' })

    const AccountPage = (await import('./page')).default

    const element = await AccountPage()
    const { getByText, getAllByText } = render(element as React.ReactElement)
    expect(getByText(/服务暂时不可用，请稍后重试/)).toBeInTheDocument()
    // At least one element with "重试" text (the retry link)
    expect(getAllByText(/重试/).length).toBeGreaterThan(0)
  })
})

// ── SEO & 構造 ─────────────────────────────────────────────────────────────

describe('SEO と構造', () => {
  it('metadata に robots: { index: false } が含まれる', async () => {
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

  it('ページ自身に <main> 地標がない（レイアウトの <main> が唯一）', async () => {
    vi.mocked(getSessionUser).mockResolvedValue({ status: 'authenticated', user: MOCK_USER })

    const AccountPage = (await import('./page')).default

    const element = await AccountPage()
    const { queryAllByRole } = render(element as React.ReactElement)
    expect(queryAllByRole('main')).toHaveLength(0)
  })
})
