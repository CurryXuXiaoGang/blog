/**
 * Proves: post-authoring / 首页的写文章入口
 */
import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useAccountEntry, type AccountEntry } from '@/lib/account/AccountEntryProvider'
import type { Lang } from '@/lib/i18n/lang'
import { LanguageProvider } from '@/lib/i18n/LanguageProvider'
import { WriteEntry } from './WriteEntry'

vi.mock('@/lib/account/AccountEntryProvider', () => ({ useAccountEntry: vi.fn() }))

const is = (entry: AccountEntry) =>
  vi.mocked(useAccountEntry).mockReturnValue({ entry, authUrl: 'https://auth.example' })

const draw = (lang: Lang = 'zh', open?: boolean) =>
  render(
    <LanguageProvider initialLang={lang}>
      <WriteEntry className="place" open={open} />
    </LanguageProvider>,
  )

beforeEach(() => {
  document.cookie = 'blog_lang=; Path=/; Max-Age=0'
})

describe('首页的写文章入口', () => {
  it.each([
    ['zh', '写文章'],
    ['en', 'Write'],
  ] as const)('登录后从首页到写作页（%s）：链接「%s」指向 /write', (lang, name) => {
    is('signed-in')
    draw(lang)

    const link = screen.getByRole('link', { name })
    expect(link).toHaveAttribute('href', '/write')
    expect(link).toHaveClass('place')
  })

  it.each(['pending', 'signed-out'] as const)(
    '没登录或问不到时不显示（%s）：什么都不输出',
    (entry) => {
      is(entry)
      const { container } = draw()

      expect(container).toBeEmptyDOMElement()
    },
  )
})

describe('首页的写文章入口：开放写作开启', () => {
  const LOGIN = `https://auth.example/login?next=${encodeURIComponent(`${window.location.origin}/write`)}`

  it.each([
    ['zh', '写文章'],
    ['en', 'Write'],
  ] as const)('开启时没登录的人点写文章（%s）：指向登录页，登录后回到 /write', (lang, name) => {
    is('signed-out')
    draw(lang, true)

    const link = screen.getByRole('link', { name })
    expect(link).toHaveAttribute('href', LOGIN)
    expect(link).toHaveClass('place')
  })

  it.each(['pending', 'signed-in'] as const)('开启时始终显示，指向 /write（%s）', (entry) => {
    is(entry)
    draw('zh', true)

    expect(screen.getByRole('link', { name: '写文章' })).toHaveAttribute('href', '/write')
  })

  it('读不出开关时：没登录的人看不到入口', () => {
    is('signed-out')
    const { container } = draw('zh', false)

    expect(container).toBeEmptyDOMElement()
  })
})
