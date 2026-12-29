/**
 * Proves: site-language / 打开时直接是目标语言、写作页面固定中文、切换后 html 语言跟着变、
 * 回到旧页面时跟上选择、浏览器禁用 Cookie、账号语言的应用、退出登录后忘掉账号语言、
 * 选择只保留到浏览器关闭、点过的语言记到账号（含要重新同意协议）、界面语言的决定
 */
import { act, fireEvent, render, screen } from '@testing-library/react'
import { usePathname } from 'next/navigation'
import { useLayoutEffect } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LanguageProvider, useI18n } from './LanguageProvider'
import type { Account, Lang } from './lang'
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

function transition(type: 'pageshow' | 'pagehide', persisted: boolean): void {
  act(() => {
    window.dispatchEvent(Object.assign(new Event(type), { persisted }))
  })
}
const pageshow = (persisted: boolean) => transition('pageshow', persisted)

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
  // Spying on both the getter and the setter leaves an own property behind after the restore.
  Reflect.deleteProperty(document, 'cookie')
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

let i18n: ReturnType<typeof useI18n>

/** Hands the context to the test, as the account provider will have it. */
function Spy() {
  const value = useI18n()
  useLayoutEffect(() => {
    i18n = value
  })
  return null
}

const SIGNED_OUT: Account = { signedIn: false, language: null }
const signedIn = (language: Lang | null): Account => ({ signedIn: true, language })

const record = () => document.cookie.split('; ').find((c) => c.startsWith('blog_lang='))
const recorded = () => record()?.slice('blog_lang='.length)
const follow = (account: Account) => act(() => i18n.follow(account))

describe('账号语言', () => {
  const save = vi.fn<(lang: Lang, click: number, cookie: string | undefined) => void>()
  const asked = () => save.mock.calls.map(([lang, , cookie]) => [lang, cookie])
  /** The number the provider gave the n-th save it asked for. */
  const numberOf = (n: number) => save.mock.calls[n][1]

  function mount(initialLang: Lang, cookie?: string) {
    if (cookie) document.cookie = `blog_lang=${cookie}; Path=/`
    const view = render(
      <LanguageProvider initialLang={initialLang}>
        <Probe />
        <Spy />
      </LanguageProvider>,
    )
    const stop = i18n.subscribeSave((lang, click) => save(lang, click, recorded()))
    return { ...view, stop }
  }

  beforeEach(() => {
    save.mockReset()
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['zh-CN', 'en'])
  })

  it('账号语言的应用 / 换字并记为 .account，不写进账号', () => {
    mount('zh')
    follow(signedIn('en'))

    expect(text('text')).toBe('Latest posts')
    expect(document.documentElement.lang).toBe('en')
    expect(recorded()).toBe('en.account')
    expect(save).not.toHaveBeenCalled()
  })

  it.each([
    ['en.account', SIGNED_OUT],
    ['en.unsaved', SIGNED_OUT],
    ['en.account', signedIn(null)],
  ])('退出登录后忘掉账号语言 / %s 删掉并换回浏览器语言', (cookie, account) => {
    mount('en', cookie)
    follow(account)

    expect(record()).toBeUndefined()
    expect(text('state')).toBe('zh false')
  })

  it.each([
    ['http:', 'blog_lang=; Path=/; Max-Age=0; SameSite=Lax'],
    ['https:', 'blog_lang=; Path=/; Max-Age=0; SameSite=Lax; Secure'],
  ])('退出登录后忘掉账号语言 / %s 下删除的写法', (protocol, written) => {
    document.cookie = 'blog_lang=en.account; Path=/'
    vi.stubGlobal('location', { protocol })
    const set = vi.spyOn(document, 'cookie', 'set')
    mount('en')
    follow(SIGNED_OUT)

    expect(set.mock.calls).toEqual([[written]])
  })

  it.each([
    ['en', SIGNED_OUT],
    ['en.unsaved', signedIn('zh')],
    ['en.account', signedIn('en')],
  ])('账号语言的应用 / %s 不用改时不写 Cookie', (cookie, account) => {
    document.cookie = `blog_lang=${cookie}; Path=/`
    const set = vi.spyOn(document, 'cookie', 'set')
    mount('en')
    follow(account)

    expect(set).not.toHaveBeenCalled()
    expect(text('state')).toBe('en false')
    expect(save).not.toHaveBeenCalled()
  })

  it('选择只保留到浏览器关闭 / 没点过、没登录就不记', () => {
    const set = vi.spyOn(document, 'cookie', 'set')
    mount('zh')
    follow(SIGNED_OUT)

    expect(set).not.toHaveBeenCalled()
    expect(text('state')).toBe('zh false')
  })

  it('点过的语言记到账号 / 已登录时点：先记 .unsaved，再通知保存', () => {
    mount('zh')
    follow(signedIn('zh'))
    click('en')

    expect(recorded()).toBe('en.unsaved')
    expect(asked()).toEqual([['en', 'en.unsaved']])

    act(() => i18n.saved('en', numberOf(0)))
    expect(recorded()).toBe('en.account')
    expect(text('state')).toBe('en false')
  })

  it('点过的语言记到账号 / 没登录不通知保存', () => {
    mount('zh')
    click('en')
    follow(SIGNED_OUT)
    click('zh')

    expect(recorded()).toBe('zh')
    expect(save).not.toHaveBeenCalled()
  })

  it('点过的语言记到账号 / 只有最后一次点击的保存结果算数', () => {
    mount('zh')
    follow(signedIn(null))
    click('en')
    click('zh')
    click('en')

    act(() => i18n.saved('en', numberOf(0)))
    expect(recorded()).toBe('en.unsaved')
    act(() => i18n.saved('zh', numberOf(1)))
    expect(recorded()).toBe('en.unsaved')
    act(() => i18n.saved('en', numberOf(2)))
    expect(recorded()).toBe('en.account')
  })

  it('点过的语言记到账号 / 记录已经不在时，保存结果不写回', () => {
    mount('zh')
    follow(signedIn(null))
    click('en')
    clearCookie()
    act(() => i18n.saved('en', numberOf(0)))

    expect(record()).toBeUndefined()
  })

  it.each([signedIn('zh'), signedIn('en'), signedIn(null)])(
    '账号语言的应用 / 答复前点的盖过答复 %j，补存最后一次',
    (account) => {
      mount('zh')
      click('zh')
      click('en')
      expect(recorded()).toBe('en')
      expect(save).not.toHaveBeenCalled()

      follow(account)
      expect(text('state')).toBe('en false')
      expect(recorded()).toBe('en.unsaved')
      expect(asked()).toEqual([['en', 'en.unsaved']])

      act(() => i18n.saved('en', numberOf(0)))
      expect(recorded()).toBe('en.account')
    },
  )

  it('账号语言的应用 / 本页点过后，答复不改语言', () => {
    mount('zh')
    follow(signedIn('zh'))
    click('en')
    follow(signedIn('zh'))

    expect(text('state')).toBe('en false')
    expect(recorded()).toBe('en.unsaved')
    expect(save).toHaveBeenCalledTimes(1)
  })

  it('点过的语言记到账号 / 退订后不再通知', () => {
    const { stop } = mount('zh')
    follow(signedIn(null))
    stop()
    click('en')

    expect(save).not.toHaveBeenCalled()
    expect(recorded()).toBe('en.unsaved')
  })

  it('写作页照样记录，显示中文', () => {
    vi.mocked(usePathname).mockReturnValue('/write')
    const { rerender } = mount('zh')
    follow(signedIn('en'))

    expect(recorded()).toBe('en.account')
    expect(text('state')).toBe('zh true')

    vi.mocked(usePathname).mockReturnValue('/')
    rerender(
      <LanguageProvider initialLang="zh">
        <Probe />
        <Spy />
      </LanguageProvider>,
    )
    expect(text('state')).toBe('en false')
  })

  it.each(['en.account', 'en.unsaved'])('从后退缓存回来 / 先按当时的记录 %s', (cookie) => {
    mount('zh')
    document.cookie = `blog_lang=${cookie}; Path=/`
    pageshow(true)

    expect(text('state')).toBe('en false')
  })

  it('从后退缓存回来 / 本页点过的不再盖过新答复', () => {
    mount('zh')
    follow(signedIn('zh'))
    click('en')
    pageshow(true)
    follow(SIGNED_OUT)

    expect(record()).toBeUndefined()
    expect(text('state')).toBe('zh false')
  })

  it('账号语言的应用 / 没存进账号的和账号相同时改记 .account，之后跟着账号变', () => {
    mount('en', 'en.unsaved')
    follow(signedIn('en'))
    expect(recorded()).toBe('en.account')
    expect(text('state')).toBe('en false')

    pageshow(true)
    follow(signedIn('zh'))
    expect(recorded()).toBe('zh.account')
    expect(text('state')).toBe('zh false')
    expect(save).not.toHaveBeenCalled()
  })

  it.each(['pageshow', 'pagehide'] as const)(
    '从后退缓存回来 / %s 之后才到的保存结果不改记录，之后点的照常算数',
    (type) => {
      mount('zh')
      follow(signedIn('zh'))
      click('en')
      transition(type, true)

      act(() => i18n.saved('en', numberOf(0)))
      expect(recorded()).toBe('en.unsaved')

      if (type === 'pagehide') pageshow(true)
      follow(signedIn('zh'))
      click('en')
      act(() => i18n.saved('en', numberOf(0)))
      expect(recorded()).toBe('en.unsaved')
      act(() => i18n.saved('en', numberOf(1)))
      expect(recorded()).toBe('en.account')
    },
  )

  it('从后退缓存回来 / 记录已删掉时，答复到了换回浏览器语言', () => {
    mount('zh')
    follow(signedIn('en'))
    clearCookie()
    pageshow(true)
    follow(SIGNED_OUT)

    expect(text('state')).toBe('zh false')
  })

  it('从后退缓存回来 / 答复前点的按没问到算，问到后补存', () => {
    mount('zh')
    follow(signedIn('zh'))
    pageshow(true)
    click('en')
    expect(recorded()).toBe('en')
    expect(save).not.toHaveBeenCalled()

    follow(signedIn('zh'))
    expect(asked()).toEqual([['en', 'en.unsaved']])
  })

  /** A browser that refuses cookies: nothing is kept, nothing can be read. */
  function blockCookies() {
    vi.spyOn(document, 'cookie', 'get').mockReturnValue('')
    vi.spyOn(document, 'cookie', 'set').mockImplementation(() => {
      throw new DOMException('denied', 'SecurityError')
    })
  }

  it('浏览器禁用 Cookie / 点过的语言在后退缓存回来、答复未登录后还在', () => {
    blockCookies()
    mount('zh')
    click('en')
    pageshow(true)
    follow(SIGNED_OUT)

    expect(text('state')).toBe('en false')
  })

  it('浏览器禁用 Cookie / 账号语言在退出登录后仍换回浏览器语言', () => {
    blockCookies()
    mount('zh')
    follow(signedIn('en'))
    pageshow(true)
    follow(SIGNED_OUT)

    expect(text('state')).toBe('zh false')
  })

  it('界面语言的决定 / 没有记录、没登录时不改服务器选的语言', () => {
    mount('en')
    follow(SIGNED_OUT)

    expect(text('state')).toBe('en false')
  })

  it('从后退缓存回来 / 打开时就是账号语言，记录在别处删掉后换回浏览器语言', () => {
    mount('en', 'en.account')
    clearCookie()
    pageshow(true)
    follow(SIGNED_OUT)

    expect(text('state')).toBe('zh false')
  })

  it.each([
    ['已登录时点的', true],
    ['答复前点、答复到了补存的', false],
  ])('从后退缓存回来 / %s，记录在别处删掉后换回浏览器语言', (_, answeredFirst) => {
    mount('zh')
    if (answeredFirst) follow(signedIn('zh'))
    click('en')
    if (!answeredFirst) follow(signedIn('zh'))
    clearCookie()
    pageshow(true)
    follow(SIGNED_OUT)

    expect(text('state')).toBe('zh false')
  })

  it('换语言后 follow 等函数不变，可以放进副作用的依赖', () => {
    mount('zh')
    const { follow: first, subscribeSave, saved } = i18n
    click('en')

    expect([i18n.follow, i18n.subscribeSave, i18n.saved]).toEqual([first, subscribeSave, saved])
  })
})
