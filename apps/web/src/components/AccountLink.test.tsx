/**
 * Proves: integration-curryxu / 页眉账号入口指向 curryxu.com、查到登录状态之前与查不到时（答复之前）
 */
import { fireEvent, render, screen } from '@testing-library/react'
import { usePathname } from 'next/navigation'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useAccountEntry, type AccountEntry } from '@/lib/account/AccountEntryProvider'
import type { Lang } from '@/lib/i18n/lang'
import { LanguageProvider } from '@/lib/i18n/LanguageProvider'
import { AccountLink } from './AccountLink'
import styles from './SiteHeader.module.css'

vi.mock('next/navigation', () => ({ usePathname: vi.fn() }))
vi.mock('@/lib/account/AccountEntryProvider', () => ({ useAccountEntry: vi.fn() }))

const AUTH = 'https://auth.example'
const loginAt = () => `${AUTH}/login?next=${encodeURIComponent(location.href)}`

function go(address: string, pathname: string) {
  window.history.pushState(null, '', address)
  vi.mocked(usePathname).mockReturnValue(pathname)
}

const is = (entry: AccountEntry) =>
  vi.mocked(useAccountEntry).mockReturnValue({ entry, authUrl: AUTH })

const tree = (lang: Lang = 'zh') => (
  <LanguageProvider initialLang={lang}>
    <AccountLink className="entry" />
  </LanguageProvider>
)

const link = (name: string) => screen.getByRole('link', { name })

beforeEach(() => {
  document.cookie = 'blog_lang=; Path=/; Max-Age=0'
  go('/posts/a/?x=1#部署', '/posts/a/')
})

describe('AccountLink', () => {
  it('没登录：「登录」，next 是当前完整网址', () => {
    is('signed-out')
    render(tree())

    expect(link('登录')).toHaveAttribute('href', loginAt())
    expect(new URL(link('登录').getAttribute('href')!).searchParams.get('next')).toBe(location.href)
    expect(link('登录')).toHaveClass('entry')
    expect(link('登录')).not.toHaveClass(styles.pending)
    expect(link('登录')).not.toHaveAttribute('target')
  })

  it('已登录：「账号」指向账号页', () => {
    is('signed-in')
    render(tree())

    expect(link('账号')).toHaveAttribute('href', `${AUTH}/account`)
    expect(link('账号')).not.toHaveClass(styles.pending)
    expect(link('账号')).not.toHaveAttribute('target')
  })

  it('答复之前：「账号」占位，带类 pending', () => {
    is('pending')
    render(tree())

    expect(styles.pending).toBeTruthy()
    expect(link('账号')).toHaveClass(styles.pending)
    expect(link('账号')).toHaveAttribute('href', `${AUTH}/account`)
  })

  it('两个词叠在同一格，另一个词不在文字里', () => {
    is('signed-out')
    render(tree())

    expect(link('登录').textContent).toBe('登录')
    expect(link('登录').firstElementChild).toHaveAttribute('data-other', '账号')
  })

  it('换页后 next 是新地址', () => {
    is('signed-out')
    const { rerender } = render(tree())

    go('/', '/')
    rerender(tree())

    expect(link('登录')).toHaveAttribute('href', loginAt())
  })

  it.each([
    ['pointerdown', fireEvent.pointerDown],
    ['focus', fireEvent.focus],
  ])('只改查询参数后，%s 时取新地址', (_name, fire) => {
    go('/?page=2', '/')
    is('signed-out')
    render(tree())

    go('/', '/')
    fire(link('登录'))

    expect(link('登录')).toHaveAttribute('href', loginAt())
  })

  it.each([
    ['signed-out', 'Sign in'],
    ['signed-in', 'Account'],
  ] as const)('英文界面：%s 显示 %s', (entry, name) => {
    is(entry)
    render(tree('en'))

    expect(link(name)).not.toHaveAttribute('target')
  })
})
