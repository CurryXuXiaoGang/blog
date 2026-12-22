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

vi.mock('@/features/account/actions/delete-account', () => ({
  deleteAccountAction: vi.fn(),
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

  it('h1 只有一个「账号」', async () => {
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
  it('getSessionUser 返回 unavailable → 就地显示「服务暂时不可用，请稍后重试」和「重试」', async () => {
    vi.mocked(getSessionUser).mockResolvedValue({ status: 'unavailable' })

    const AccountPage = (await import('./page')).default

    const element = await AccountPage()
    const { getByText, getAllByText } = render(element as React.ReactElement)
    expect(getByText(/服务暂时不可用，请稍后重试/)).toBeInTheDocument()
    // At least one element with "重试" text (the retry link)
    expect(getAllByText(/重试/).length).toBeGreaterThan(0)
  })
})

// ── 注销账号入口 ───────────────────────────────────────────────────────────

describe('账号页提供注销入口并要求二次确认 / 已登录显示注销入口', () => {
  it('已登录 → 渲染结果包含「注销账号」按钮', async () => {
    vi.mocked(getSessionUser).mockResolvedValue({ status: 'authenticated', user: MOCK_USER })

    const AccountPage = (await import('./page')).default

    const element = await AccountPage()
    const { getByRole } = render(element as React.ReactElement)

    expect(getByRole('button', { name: '注销账号' })).toBeInTheDocument()
  })

  it('unavailable → 渲染结果不含「注销账号」按钮', async () => {
    vi.mocked(getSessionUser).mockResolvedValue({ status: 'unavailable' })

    const AccountPage = (await import('./page')).default

    const element = await AccountPage()
    const { queryByRole } = render(element as React.ReactElement)

    expect(queryByRole('button', { name: '注销账号' })).not.toBeInTheDocument()
  })
})

// ── SEO & 構造 ─────────────────────────────────────────────────────────────

describe('SEO 与结构', () => {
  it('metadata 包含 robots: { index: false }', async () => {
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

  it('页面本身没有 <main> 地标（布局的 <main> 是唯一的）', async () => {
    vi.mocked(getSessionUser).mockResolvedValue({ status: 'authenticated', user: MOCK_USER })

    const AccountPage = (await import('./page')).default

    const element = await AccountPage()
    const { queryAllByRole } = render(element as React.ReactElement)
    expect(queryAllByRole('main')).toHaveLength(0)
  })
})
