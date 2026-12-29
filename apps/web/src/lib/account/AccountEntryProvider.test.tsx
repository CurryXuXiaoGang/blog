/**
 * Proves: integration-curryxu / 浏览器向登录服务询问登录状态、查到登录状态之前与查不到时；
 * site-language / 账号语言的应用、退出登录后忘掉账号语言、点过的语言记到账号
 */
import { act, fireEvent, render, screen } from '@testing-library/react'
import { StrictMode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LanguageProvider, useI18n } from '../i18n/LanguageProvider'
import { AccountEntryProvider, useAccountEntry } from './AccountEntryProvider'
import { fetchSignedIn, saveLanguage, type SignedIn } from './signedIn'

vi.mock('next/navigation', () => ({ usePathname: () => '/' }))
vi.mock('./signedIn', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./signedIn')>()),
  fetchSignedIn: vi.fn(),
  saveLanguage: vi.fn(),
}))

const AUTH = 'http://auth.test'

/** One entry per question asked, answered by the test. */
let asked: ((answer: SignedIn | null) => void)[] = []

function Probe() {
  const { entry, authUrl } = useAccountEntry()
  const { lang, setLang } = useI18n()
  return (
    <>
      <p data-testid="entry">{entry}</p>
      <p data-testid="auth">{authUrl}</p>
      <p data-testid="lang">{lang}</p>
      <button onClick={() => setLang('zh')}>zh</button>
      <button onClick={() => setLang('en')}>en</button>
    </>
  )
}

const tree = () => (
  <LanguageProvider initialLang="zh">
    <AccountEntryProvider authUrl={AUTH}>
      <Probe />
    </AccountEntryProvider>
  </LanguageProvider>
)

const text = (id: string) => screen.getByTestId(id).textContent
const click = (name: 'zh' | 'en') =>
  act(async () => {
    fireEvent.click(screen.getByRole('button', { name }))
  })
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))
const answer = (index: number, value: SignedIn | null) =>
  act(async () => {
    asked[index]!(value)
  })

async function page(type: 'pageshow' | 'pagehide', persisted = true): Promise<void> {
  await act(async () => {
    window.dispatchEvent(Object.assign(new Event(type), { persisted }))
  })
}

beforeEach(() => {
  vi.useFakeTimers()
  asked = []
  vi.mocked(fetchSignedIn)
    .mockReset()
    .mockImplementation(() => new Promise((resolve) => asked.push(resolve)))
  vi.mocked(saveLanguage).mockReset().mockResolvedValue(true)
  document.cookie = 'blog_lang=; Path=/; Max-Age=0'
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('账号状态上下文', () => {
  it('没有 Provider 时按答复之前渲染', () => {
    render(<Probe />)

    expect(text('entry')).toBe('pending')
    expect(text('auth')).toBe('https://curryxu.com')
    expect(fetchSignedIn).not.toHaveBeenCalled()
  })

  it('StrictMode 下也只问一次', async () => {
    render(<StrictMode>{tree()}</StrictMode>)

    expect(fetchSignedIn).toHaveBeenCalledExactlyOnceWith(AUTH)
    expect(text('auth')).toBe(AUTH)
    await answer(0, { signedIn: true, language: 'en' })
    expect(text('entry')).toBe('signed-in')
    expect(text('lang')).toBe('en')
  })

  it('1 秒没答复显示没登录，之后到的答复仍生效', async () => {
    render(tree())
    expect(text('entry')).toBe('pending')

    await wait(999)
    expect(text('entry')).toBe('pending')
    await wait(1)
    expect(text('entry')).toBe('signed-out')

    await answer(0, { signedIn: true, language: 'en' })
    expect(text('entry')).toBe('signed-in')
    expect(text('lang')).toBe('en')
    expect(document.cookie).toBe('blog_lang=en.account')
  })

  it('问不到时显示没登录，语言和记录不动', async () => {
    document.cookie = 'blog_lang=en.account; Path=/'
    render(tree())

    await answer(0, null)

    expect(text('entry')).toBe('signed-out')
    expect(document.cookie).toBe('blog_lang=en.account')
  })

  it('没登录的答复也交给语言上下文：删掉账号语言', async () => {
    document.cookie = 'blog_lang=en.account; Path=/'
    render(tree())

    await answer(0, { signedIn: false, language: null })

    expect(text('entry')).toBe('signed-out')
    expect(document.cookie).toBe('')
  })

  it('从后退缓存回来再问一次，答复前保持原值', async () => {
    render(tree())
    await answer(0, { signedIn: true, language: null })

    await page('pageshow')
    expect(fetchSignedIn).toHaveBeenCalledTimes(2)
    await wait(1000)
    expect(text('entry')).toBe('signed-in')

    await answer(1, { signedIn: false, language: null })
    expect(text('entry')).toBe('signed-out')
  })

  it('从后退缓存回来后答复很慢，答复前一直保持原值', async () => {
    render(tree())
    await answer(0, { signedIn: true, language: null })

    await page('pagehide')
    await page('pageshow')
    for (let waited = 0; waited < 3000; waited += 500) {
      expect(text('entry')).toBe('signed-in')
      await wait(500)
    }
    expect(text('entry')).toBe('signed-in')

    await answer(1, { signedIn: false, language: null })
    expect(text('entry')).toBe('signed-out')
  })

  it('不是从后退缓存回来的 pageshow 不重问', async () => {
    render(tree())

    await page('pageshow', false)

    expect(fetchSignedIn).toHaveBeenCalledTimes(1)
  })

  it('两次恢复后，旧答复后到被丢弃', async () => {
    render(tree())
    await page('pageshow')
    await page('pageshow')
    expect(fetchSignedIn).toHaveBeenCalledTimes(3)

    await answer(2, { signedIn: false, language: null })
    await answer(0, { signedIn: true, language: 'en' })
    await answer(1, { signedIn: true, language: 'en' })

    expect(text('entry')).toBe('signed-out')
    expect(text('lang')).toBe('zh')
    expect(document.cookie).toBe('')
  })

  it('进后退缓存前发出的问题，答复先于 pageshow 到也丢弃', async () => {
    render(tree())

    await page('pagehide')
    await answer(0, { signedIn: true, language: 'en' })

    expect(text('entry')).not.toBe('signed-in')
    expect(document.cookie).toBe('')
    await page('pageshow')
    await answer(1, { signedIn: false, language: null })
    expect(text('entry')).toBe('signed-out')
  })

  it.each([
    [true, 'blog_lang=en.account'],
    [false, 'blog_lang=en.unsaved'],
  ])('已登录时点语言存一次，结果 %s 时记录为 %s', async (ok, cookie) => {
    vi.mocked(saveLanguage).mockResolvedValue(ok)
    render(tree())
    await answer(0, { signedIn: true, language: null })

    await click('en')

    expect(saveLanguage).toHaveBeenCalledExactlyOnceWith(AUTH, 'en')
    expect(document.cookie).toBe(cookie)
  })

  it('没登录时点语言不发请求', async () => {
    render(tree())
    await answer(0, { signedIn: false, language: null })

    await click('en')

    expect(saveLanguage).not.toHaveBeenCalled()
  })

  it('答复前点的：答复为已登录后补存最后一次，不被账号旧语言盖掉', async () => {
    render(tree())
    await click('en')
    await click('zh')
    await click('en')
    expect(saveLanguage).not.toHaveBeenCalled()

    await answer(0, { signedIn: true, language: 'zh' })

    expect(saveLanguage).toHaveBeenCalledExactlyOnceWith(AUTH, 'en')
    expect(text('lang')).toBe('en')
    expect(document.cookie).toBe('blog_lang=en.account')
  })
})

/** The real queue, with the login service's answers to the saves given by the test. */
describe('保存与离开页面', () => {
  let posts: { language: string; answer: (status: number) => Promise<void> }[] = []

  beforeEach(async () => {
    posts = []
    vi.stubGlobal(
      'fetch',
      vi.fn(
        (_: string, init: RequestInit) =>
          new Promise<Response>((resolve) => {
            const { language } = JSON.parse(String(init.body)) as { language: string }
            const answer = (status: number) =>
              act(async () => resolve(new Response('{}', { status })))
            posts.push({ language, answer })
          }),
      ),
    )
    const real = await vi.importActual<typeof import('./signedIn')>('./signedIn')
    vi.mocked(saveLanguage).mockImplementation(real.saveLanguage)
  })

  // The queue outlives a test: answer what is left, and what that lets out.
  afterEach(async () => {
    for (const post of posts) await post.answer(500)
  })

  const sent = () => posts.map((post) => post.language)

  it('进后退缓存时还没发出的保存不再发出，已发出的结果不改记录，之后点的照常保存', async () => {
    render(tree())
    await answer(0, { signedIn: true, language: 'zh' })
    await click('en')
    await click('zh')
    await click('en')
    expect(sent()).toEqual(['en'])

    await page('pagehide')
    await page('pageshow')
    await posts[0]!.answer(200)
    await wait(0)
    expect(sent()).toEqual(['en'])
    expect(document.cookie).toBe('blog_lang=en.unsaved')

    await answer(1, { signedIn: true, language: 'zh' })
    expect(text('lang')).toBe('en')
    expect(document.cookie).toBe('blog_lang=en.unsaved')
    await click('zh')
    expect(sent()).toEqual(['en', 'zh'])
    await posts[1]!.answer(200)
    expect(document.cookie).toBe('blog_lang=zh.account')
  })

  it('恢复后点的排在还没答复的那次后面，照常保存', async () => {
    render(tree())
    await answer(0, { signedIn: true, language: null })
    await click('en')
    await click('zh')
    await page('pagehide')
    await page('pageshow')
    await answer(1, { signedIn: true, language: null })
    await click('en')
    expect(sent()).toEqual(['en'])

    await posts[0]!.answer(200)
    expect(document.cookie).toBe('blog_lang=en.unsaved')
    expect(sent()).toEqual(['en', 'en'])
    await posts[1]!.answer(200)
    expect(document.cookie).toBe('blog_lang=en.account')
  })

  it('不进后退缓存的 pagehide 不丢排队的保存', async () => {
    render(tree())
    await answer(0, { signedIn: true, language: null })
    await click('en')
    await click('zh')
    await page('pagehide', false)

    await posts[0]!.answer(200)
    expect(sent()).toEqual(['en', 'zh'])
    await posts[1]!.answer(200)
    expect(document.cookie).toBe('blog_lang=zh.account')
  })
})
