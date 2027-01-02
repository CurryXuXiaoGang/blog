import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { act, render, screen, within } from '@testing-library/react'
import { cookies, headers } from 'next/headers'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { listPosts } from '@/lib/api-client'
import { LanguageProvider } from '@/lib/i18n/LanguageProvider'
import FollowingPage, { generateMetadata } from './page'

vi.mock('@/lib/api-client', () => ({ listPosts: vi.fn(), listFollowedPosts: vi.fn() }))
vi.mock('next/headers', () => ({ cookies: vi.fn(), headers: vi.fn() }))
vi.mock('next/navigation', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  usePathname: () => '/following',
}))

const listPostsMock = vi.mocked(listPosts)
const props = (page?: string) => ({ searchParams: Promise.resolve(page ? { page } : {}) })
const NOT_FOUND = { digest: expect.stringContaining('404') }

function given(following: boolean | undefined, sorts = ['latest', 'likes']) {
  listPostsMock.mockResolvedValue({
    data: { items: [], page: 1, pageSize: 10, total: 0, sorts, following },
  } as never)
}

async function open(lang: 'zh' | 'en' = 'zh', page?: string) {
  const view = render(
    <LanguageProvider initialLang={lang}>{await FollowingPage(props(page))}</LanguageProvider>,
  )
  await act(async () => {})
  return view
}

const tabs = (name = '排序') =>
  within(screen.getByRole('navigation', { name }))
    .getAllByRole('link')
    .map((a) => [a.textContent, a.getAttribute('href'), a.getAttribute('aria-current')])

beforeEach(() => {
  listPostsMock.mockReset()
  vi.mocked(cookies).mockResolvedValue({ get: () => undefined } as never)
  vi.mocked(headers).mockResolvedValue({ get: () => 'zh-CN' } as never)
  vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
  document.title = ''
})
afterEach(() => vi.restoreAllMocks())

describe('/following', () => {
  it.each([false, undefined])(
    '关注默认关闭 / following 为 %s：与不存在的地址一样是 404，不设自己的元信息',
    async (following) => {
      given(following)

      await expect(FollowingPage(props())).rejects.toMatchObject(NOT_FOUND)
      expect(await generateMetadata(props())).toEqual({})
    },
  )

  it.each(['0', 'abc'])('喜欢 / page=%s 是 404', async (page) => {
    given(true)

    await expect(FollowingPage(props(page))).rejects.toMatchObject(NOT_FOUND)
    expect(await generateMetadata(props(page))).toEqual({})
  })

  it('喜欢 / 页面不被收录：noindex，没有 canonical，标签标题「喜欢 · curryxu」', async () => {
    given(true)

    expect(await generateMetadata(props())).toEqual({
      title: '喜欢 · curryxu',
      robots: { index: false },
    })
    await open()
    expect(document.title).toBe('喜欢 · curryxu')
  })

  it('喜欢 / 英文界面：标签标题是「Following · curryxu」', async () => {
    given(true)
    vi.mocked(headers).mockResolvedValue({ get: () => 'en-US' } as never)

    expect((await generateMetadata(props())).title).toBe('Following · curryxu')
    await open('en')
    expect(document.title).toBe('Following · curryxu')
    expect(tabs('Sort').at(-1)).toEqual(['Following', '/following', 'page'])
  })

  it('喜欢页签 / 三个都有：「喜欢」与左边的「综合」是当前项', async () => {
    given(true)
    await open()

    expect(tabs()).toEqual([
      ['最新', '/', null],
      ['最热', '/?sort=hot', null],
      ['喜欢', '/following', 'page'],
    ])
    const category = within(screen.getByRole('navigation', { name: '分类' }))
    expect(category.getByRole('link', { name: '综合' })).toHaveAttribute('aria-current', 'page')
    // Only the first page of the public list is asked for: nothing about the reader.
    expect(listPostsMock).toHaveBeenCalledWith(expect.objectContaining({ query: { page: 1 } }))
    expect(screen.getByRole('heading', { level: 2, name: '喜欢' }).className).toMatch(/srOnly/)
  })

  it('喜欢页签 / 只开关注：页签只有「最新」「喜欢」', async () => {
    given(true, ['latest'])
    await open()

    expect(tabs().map(([text]) => text)).toEqual(['最新', '喜欢'])
  })

  it.each([
    ['zh', 'zh-CN', undefined, '文章暂时读不出来，请稍后重试', '重试', '/following'],
    ['en', 'en-US', '2', 'This can’t be loaded right now.', 'Try again', '/following?page=2'],
  ] as const)(
    '关注默认关闭 / 公开列表读不到（%s）：200、noindex、没有页签，整页不提喜欢与关注',
    async (lang, accept, page, failed, retry, href) => {
      listPostsMock.mockResolvedValue({ error: new TypeError('fetch failed') } as never)
      vi.mocked(headers).mockResolvedValue({ get: () => accept } as never)
      const view = await open(lang, page)

      expect(view.container.textContent).not.toMatch(/喜欢|关注|Following|Follow/i)
      expect(screen.getByText(failed, { exact: false })).toBeInTheDocument()
      expect(screen.getByRole('link', { name: retry })).toHaveAttribute('href', href)
      expect(screen.queryByRole('navigation', { name: /排序|Sort/ })).not.toBeInTheDocument()
      expect(screen.queryByRole('heading', { level: 2 })).not.toBeInTheDocument()
      // Not mounted: it reads from the same API, and it names what may be switched off.
      expect(view.container.querySelector('[role="status"]')).toBeNull()
      expect(await generateMetadata(props(page))).toEqual({ robots: { index: false } })
      expect(document.title).toBe('')
    },
  )

  it('喜欢页签 / 英文的窄间距只用在有「喜欢」的页签上', async () => {
    given(true)
    await open()

    expect(screen.getByRole('navigation', { name: '排序' }).className).toContain('withFollowing')
    const css = readFileSync(
      join(__dirname, '../../features/post-listing/SortTabs.module.css'),
      'utf8',
    )
    expect(css).toContain('.withFollowing:lang(en)')
    expect(css).not.toContain('.tabs:lang(en)')
  })

  it('打开这两页不透露关注了谁 / 页面源码不用 next/link', () => {
    const source = readFileSync(join(__dirname, 'page.tsx'), 'utf8')
    expect(source).not.toContain('next/link')
  })
})
