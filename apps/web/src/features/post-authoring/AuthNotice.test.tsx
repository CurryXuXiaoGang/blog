import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { AdminFailure } from '@/lib/admin-api'
import AuthNotice from './AuthNotice'
import { renderIn } from './testLang'

const AUTH = 'https://curryxu.com'

function show(kind: 'login_required' | 'mfa_required' | 'not_author') {
  return render(<AuthNotice failure={{ kind }} authUrl={AUTH} onRetry={vi.fn()} />)
}

const here = () => encodeURIComponent(window.location.href)

describe('需要登录时给登录链接', () => {
  it('需要登录时给登录链接 / 链接带当前完整网址', () => {
    show('login_required')

    expect(screen.getByText('需要登录')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: '去登录' })).toHaveAttribute(
      'href',
      `${AUTH}/login?next=${here()}`,
    )
    expect(screen.queryByRole('button')).toBeNull()
  })
})

describe('未过两步验证时给链接', () => {
  it('未过两步验证时给链接 / 说明与带 mfa=1 的链接', () => {
    show('mfa_required')

    expect(screen.getByText('需要两步验证')).toBeInTheDocument()
    expect(screen.getByText(/如果刚开启，请重新登录一次/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: '去用两步验证登录' })).toHaveAttribute(
      'href',
      `${AUTH}/login?mfa=1&next=${here()}`,
    )
  })
})

describe('身份不够时的页面', () => {
  it('身份不够时的页面 / 不是作者：只有原因与回博客首页链接', () => {
    const { container } = show('not_author')

    expect(container.textContent).toBe('这个账号没有写作权限回到博客首页')
    expect(screen.getByRole('link', { name: '回到博客首页' })).toHaveAttribute('href', '/')
    expect(screen.queryByRole('button')).toBeNull()
  })
})

describe('身份无法确认时可重试', () => {
  it.each([
    ['still_unauthenticated', '登录状态无法确认'],
    ['auth_unavailable', '暂时无法确认身份'],
  ] as const)('身份无法确认时可重试 / %s：重试按钮，没有登录链接', (kind, text) => {
    const onRetry = vi.fn()
    render(<AuthNotice failure={{ kind }} authUrl={AUTH} onRetry={onRetry} />)

    expect(screen.getByText(text)).toBeInTheDocument()
    expect(screen.queryByRole('link')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '重试' }))
    expect(onRetry).toHaveBeenCalledOnce()
  })
})

describe('写作页面的英文界面', () => {
  const english = (
    kind: Parameters<typeof show>[0] | 'still_unauthenticated' | 'auth_unavailable',
  ) => renderIn('en', <AuthNotice failure={{ kind }} authUrl={AUTH} onRetry={vi.fn()} />)

  it.each([
    ['login_required', 'Sign-in requiredSign in'],
    [
      'mfa_required',
      'Two-step verification requiredWriting requires signing in with two-step verification. If you just turned it on, sign in again.Sign in with two-step verification',
    ],
    ['not_author', 'This account can’t write postsBack to the blog home'],
    ['still_unauthenticated', 'Couldn’t confirm your sign-inTry again'],
    ['auth_unavailable', 'Can’t verify who you are right nowTry again'],
  ] as const)('写作页面的英文界面 / 没有权限：%s', (kind, text) => {
    const { container } = english(kind)

    expect(container.textContent).toBe(text)
  })
})

describe('身份不够时的页面：开放写作', () => {
  // 2027-01-05 14:03:22 in Asia/Shanghai
  const STOPPED = { kind: 'writing_stopped', stoppedAt: 1799129002, canLeave: true } as const
  const notice = (lang: 'zh' | 'en', failure: AdminFailure, newTab = false) =>
    renderIn(
      lang,
      <AuthNotice failure={failure} authUrl={AUTH} onRetry={vi.fn()} newTab={newTab} />,
    )

  it.each([
    ['zh', '先填一下笔名', '开始写作'],
    ['en', 'Choose a pen name first', 'Start writing'],
  ] as const)('还没开始写作（%s）：只有原因与开始写作的链接', (lang, title, name) => {
    const { container } = notice(lang, { kind: 'not_started' })

    expect(container.textContent).toBe(title + name)
    expect(screen.getByRole('link', { name })).toHaveAttribute('href', '/write/start')
  })

  it.each([
    [
      'zh',
      '站长在 2027-01-05 14:03:22（北京时间）停了你的写作',
      '不同意可以写信到 support@curryxu.com，并附上这个时间。',
      '导出或退出写作',
    ],
    [
      'en',
      'The site owner stopped your writing on 2027-01-05 14:03:22 (Beijing time)',
      'If you disagree, email support@curryxu.com and include this time.',
      'Export or leave',
    ],
  ] as const)('三种说明的中英文：被停写（%s）', (lang, title, appeal, name) => {
    const { container } = notice(lang, STOPPED)

    expect(container.textContent).toBe(title + appeal + name)
    expect(screen.getByRole('link', { name })).toHaveAttribute('href', '/write/data')
  })

  it('被停写且已退出：没有「导出或退出写作」', () => {
    notice('zh', { ...STOPPED, canLeave: false })

    expect(screen.getByText(/support@curryxu\.com/)).toBeInTheDocument()
    expect(screen.queryByRole('link')).toBeNull()
  })

  it.each([
    ['zh', '写作暂时关闭', '已公开的文章照常显示。', '导出或退出写作'],
    ['en', 'Writing is paused for now', 'Your public posts stay up.', 'Export or leave'],
  ] as const)('三种说明的中英文：写作关闭（%s）', (lang, title, said, name) => {
    const { container } = notice(lang, { kind: 'writing_paused' })

    expect(container.textContent).toBe(title + said + name)
    expect(screen.getByRole('link', { name })).toHaveAttribute('href', '/write/data')
  })

  it.each([{ kind: 'not_started' }, STOPPED, { kind: 'writing_paused' }] as const)(
    '编辑途中失去权限（$kind）：链接开在旁边',
    (failure) => {
      notice('zh', failure, true)

      expect(screen.getByRole('link')).toHaveAttribute('target', '_blank')
    },
  )
})
