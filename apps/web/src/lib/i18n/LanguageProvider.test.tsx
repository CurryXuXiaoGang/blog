/**
 * Proves: site-language / 打开时直接是目标语言、写作页面固定中文、切换后 html 语言跟着变、
 * 回到旧页面时跟上选择、浏览器禁用 Cookie
 */
import { act, fireEvent, render, screen } from '@testing-library/react'
import { usePathname } from 'next/navigation'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LanguageProvider, useI18n } from './LanguageProvider'
import type { Lang } from './lang'
import { T } from './T'

vi.mock('next/navigation', () => ({ usePathname: vi.fn() }))

function Probe() {
  const { lang, fixed, t, setLang } = useI18n()
  return (
    <>
      <p data-testid="state">{`${lang} ${fixed}`}</p>
      <p data-testid="text">
        <T k="latestPosts" />
      </p>
      <p data-testid="value">{t('pageNumber', { n: 2 })}</p>
      <p data-testid="filled">
        <T k="readingMinutes" v={{ n: 3 }} />
      </p>
      <button onClick={() => setLang('zh')}>zh</button>
      <button onClick={() => setLang('en')}>en</button>
    </>
  )
}

const tree = (initialLang: Lang) => (
  <LanguageProvider initialLang={initialLang}>
    <Probe />
  </LanguageProvider>
)

const text = (id: string) => screen.getByTestId(id).textContent
const click = (name: Lang) => fireEvent.click(screen.getByRole('button', { name }))

function pageshow(persisted: boolean): void {
  act(() => {
    window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted }))
  })
}

const clearCookie = () => {
  document.cookie = 'blog_lang=; Path=/; Max-Age=0'
}

beforeEach(() => {
  vi.mocked(usePathname).mockReturnValue('/')
  clearCookie()
  document.documentElement.lang = ''
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('语言上下文', () => {
  it('按初始语言显示，html 语言一致，没点过不写 Cookie', () => {
    render(tree('en'))

    expect(text('state')).toBe('en false')
    expect(text('text')).toBe('Latest posts')
    expect(text('value')).toBe('Page 2')
    expect(text('filled')).toBe('3 min read')
    expect(document.documentElement.lang).toBe('en')
    expect(document.cookie).toBe('')
  })

  it('点过后换字、html 语言跟着变并写 Cookie', () => {
    render(tree('en'))
    click('zh')

    expect(text('text')).toBe('最新文章')
    expect(document.documentElement.lang).toBe('zh-CN')
    expect(document.cookie).toContain('blog_lang=zh')

    click('en')
    expect(text('text')).toBe('Latest posts')
    expect(document.documentElement.lang).toBe('en')
    expect(document.cookie).toContain('blog_lang=en')
  })

  it.each([
    ['http:', 'blog_lang=en; Path=/; SameSite=Lax'],
    ['https:', 'blog_lang=en; Path=/; SameSite=Lax; Secure'],
  ])('%s 下写的 Cookie 属性', (protocol, written) => {
    vi.stubGlobal('location', { protocol })
    const set = vi.spyOn(document, 'cookie', 'set')
    render(tree('zh'))
    click('en')

    expect(set.mock.calls).toEqual([[written]])
  })

  it('Cookie 写入抛错时仍换字', () => {
    const set = vi.spyOn(document, 'cookie', 'set').mockImplementation(() => {
      throw new DOMException('denied', 'SecurityError')
    })
    render(tree('zh'))
    click('en')

    expect(set).toHaveBeenCalled()
    expect(text('text')).toBe('Latest posts')
  })

  it.each(['/write', '/write/edit'])('%s 固定中文，不写 Cookie，不改偏好', (path) => {
    vi.mocked(usePathname).mockReturnValue(path)
    const { rerender } = render(tree('en'))

    expect(text('state')).toBe('zh true')
    expect(text('text')).toBe('最新文章')
    expect(document.documentElement.lang).toBe('zh-CN')

    click('zh')
    expect(document.cookie).toBe('')

    // Back to the blog in the browser: the layout stays, only the path changes.
    vi.mocked(usePathname).mockReturnValue('/')
    rerender(tree('en'))
    expect(text('state')).toBe('en false')
    expect(document.documentElement.lang).toBe('en')
  })

  it('/writer 不算写作页', () => {
    vi.mocked(usePathname).mockReturnValue('/writer')
    render(tree('en'))

    expect(text('state')).toBe('en false')
  })

  it('从后退缓存恢复时按当时的 Cookie 换语言', () => {
    render(tree('zh'))
    document.cookie = 'other=1; Path=/'
    document.cookie = 'blog_lang=en; Path=/'

    pageshow(false)
    expect(text('state')).toBe('zh false')

    pageshow(true)
    expect(text('state')).toBe('en false')
    expect(document.documentElement.lang).toBe('en')
    document.cookie = 'other=; Path=/; Max-Age=0'
  })

  it.each([undefined, 'fr'])('恢复时 Cookie 为 %s 则不变', (value) => {
    render(tree('en'))
    if (value) document.cookie = `blog_lang=${value}; Path=/`
    pageshow(true)

    expect(text('state')).toBe('en false')
  })

  it('没有 Provider 时是中文', () => {
    render(<Probe />)

    expect(text('state')).toBe('zh false')
    expect(text('text')).toBe('最新文章')
    click('en')
    expect(text('text')).toBe('最新文章')
    expect(document.cookie).toBe('')
  })
})
