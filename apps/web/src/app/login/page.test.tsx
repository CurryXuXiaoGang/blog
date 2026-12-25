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

// Mock the action so LoginForm doesn't try to run real server code
vi.mock('@/features/account/actions/login', () => ({
  loginAction: vi.fn(),
}))

import { redirect } from 'next/navigation'
import { getSessionUser } from '@/lib/session'
import type { CurrentUser } from '@/lib/auth-api'
import { RESET_DONE_MESSAGE } from '@/features/account/reset-copy'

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

// Clear mocks between tests for isolation
beforeEach(() => {
  vi.mocked(redirect).mockClear()
})

// ── Tests ──────────────────────────────────────────────────────────────────

describe('登录后的去向 / 已登录用户访问登录页', () => {
  it('已登录且 next 为 "/account" → redirect("/account")', async () => {
    vi.mocked(getSessionUser).mockResolvedValue({
      status: 'authenticated',
      user: MOCK_USER,
    })

    const LoginPage = (await import('./page')).default

    await expect(
      LoginPage({ searchParams: makeSearchParams({ next: '/account' }) }),
    ).rejects.toThrow('REDIRECT')

    expect(vi.mocked(redirect)).toHaveBeenCalledWith('/account')
  })

  it('已登录且无 next 参数 → redirect("/")', async () => {
    vi.mocked(getSessionUser).mockResolvedValue({
      status: 'authenticated',
      user: MOCK_USER,
    })

    const LoginPage = (await import('./page')).default

    await expect(LoginPage({ searchParams: makeSearchParams({}) })).rejects.toThrow('REDIRECT')

    expect(vi.mocked(redirect)).toHaveBeenCalledWith('/')
  })

  it('匿名且 next="/account" 时渲染带「需要登录后才能访问该页面」提示的表单', async () => {
    vi.mocked(getSessionUser).mockResolvedValue({ status: 'anonymous' })

    const LoginPage = (await import('./page')).default

    const element = await LoginPage({ searchParams: makeSearchParams({ next: '/account' }) })
    const { getByText } = render(element as React.ReactElement)
    expect(getByText('需要登录后才能访问该页面')).toBeInTheDocument()
  })
})

describe('登录页与注册页互通 / 不合法的 next 不被带到注册页', () => {
  it('站外 next（https://evil.example/）时，「去注册」链接指向 /register（无 next 参数）', async () => {
    vi.mocked(getSessionUser).mockResolvedValue({ status: 'anonymous' })

    const LoginPage = (await import('./page')).default

    const element = await LoginPage({
      searchParams: makeSearchParams({ next: 'https://evil.example/' }),
    })
    const { getAllByRole } = render(element as React.ReactElement)
    const links = getAllByRole('link', { name: '去注册' })
    expect(links).toHaveLength(1)
    expect(links[0]).toHaveAttribute('href', '/register')
  })

  it('以双斜杠开头的 next（//evil.example）时，「去注册」链接指向 /register（无 next 参数）', async () => {
    vi.mocked(getSessionUser).mockResolvedValue({ status: 'anonymous' })

    const LoginPage = (await import('./page')).default

    const element = await LoginPage({
      searchParams: makeSearchParams({ next: '//evil.example' }),
    })
    const { getAllByRole } = render(element as React.ReactElement)
    const links = getAllByRole('link', { name: '去注册' })
    expect(links).toHaveLength(1)
    expect(links[0]).toHaveAttribute('href', '/register')
  })
})

describe('SEO 与结构', () => {
  it('页面自身不渲染额外的 <main> 地标（布局的 <main> 是唯一一个）', async () => {
    vi.mocked(getSessionUser).mockResolvedValue({ status: 'anonymous' })

    const LoginPage = (await import('./page')).default

    const element = await LoginPage({ searchParams: makeSearchParams({}) })
    const { queryAllByRole } = render(element as React.ReactElement)
    expect(queryAllByRole('main')).toHaveLength(0)
  })

  it('页面 metadata 含 robots: { index: false }', async () => {
    // metadata can be a named export or via generateMetadata
    const mod = await import('./page')
    // Try static metadata export first
    const meta = (mod as Record<string, unknown>)['metadata']
    if (meta) {
      expect((meta as Record<string, unknown>)['robots']).toEqual({ index: false })
    } else {
      // Try generateMetadata
      const genMeta = (mod as Record<string, unknown>)['generateMetadata'] as
        (() => Record<string, unknown>) | undefined
      expect(genMeta).toBeDefined()
      const result = genMeta!()
      expect(result['robots']).toEqual({ index: false })
    }
  })

  it('页面有且只有一个 h1', async () => {
    vi.mocked(getSessionUser).mockResolvedValue({ status: 'anonymous' })

    const LoginPage = (await import('./page')).default

    const element = await LoginPage({ searchParams: makeSearchParams({}) })
    const { getAllByRole } = render(element as React.ReactElement)
    expect(getAllByRole('heading', { level: 1 })).toHaveLength(1)
  })
})

describe('重置成功后回到登录页 / 登录页 reset=1 时显示重置提示', () => {
  it('reset=1 → 显示 RESET_DONE_MESSAGE，不显示「需要登录后才能访问该页面」', async () => {
    vi.mocked(getSessionUser).mockResolvedValue({ status: 'anonymous' })

    const LoginPage = (await import('./page')).default

    const element = await LoginPage({ searchParams: makeSearchParams({ reset: '1' }) })
    const { getByText, queryByText } = render(element as React.ReactElement)
    expect(getByText(RESET_DONE_MESSAGE)).toBeInTheDocument()
    expect(queryByText('需要登录后才能访问该页面')).toBeNull()
  })

  it('reset=1&next=/account → 仍只显示 RESET_DONE_MESSAGE，next 传给表单', async () => {
    vi.mocked(getSessionUser).mockResolvedValue({ status: 'anonymous' })

    const LoginPage = (await import('./page')).default

    const element = await LoginPage({
      searchParams: makeSearchParams({ reset: '1', next: '/account' }),
    })
    const { getByText, queryByText } = render(element as React.ReactElement)
    expect(getByText(RESET_DONE_MESSAGE)).toBeInTheDocument()
    expect(queryByText('需要登录后才能访问该页面')).toBeNull()
  })

  it('reset=yes → 不显示 RESET_DONE_MESSAGE', async () => {
    vi.mocked(getSessionUser).mockResolvedValue({ status: 'anonymous' })

    const LoginPage = (await import('./page')).default

    const element = await LoginPage({ searchParams: makeSearchParams({ reset: 'yes' }) })
    const { queryByText } = render(element as React.ReactElement)
    expect(queryByText(RESET_DONE_MESSAGE)).toBeNull()
  })

  it('reset 缺失 → 不显示 RESET_DONE_MESSAGE', async () => {
    vi.mocked(getSessionUser).mockResolvedValue({ status: 'anonymous' })

    const LoginPage = (await import('./page')).default

    const element = await LoginPage({ searchParams: makeSearchParams({}) })
    const { queryByText } = render(element as React.ReactElement)
    expect(queryByText(RESET_DONE_MESSAGE)).toBeNull()
  })
})
