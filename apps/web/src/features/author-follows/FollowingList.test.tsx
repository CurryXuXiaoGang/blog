import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { listFollowedPosts } from '@/lib/api-client'
import { LanguageProvider } from '@/lib/i18n/LanguageProvider'
import type { Lang } from '@/lib/i18n/lang'
import { loginUrl } from '@/lib/login'
import FollowingList from './FollowingList'

vi.mock('@/lib/api-client', () => ({ listFollowedPosts: vi.fn() }))

const account = vi.hoisted(() => ({ entry: 'signed-in', authUrl: 'https://auth.example.test' }))
vi.mock('@/lib/account/AccountEntryProvider', () => ({ useAccountEntry: () => account }))

const read = vi.mocked(listFollowedPosts)
const ok = (data: object) => ({ data, response: new Response(null, { status: 200 }) }) as never
const refused = (status: number) =>
  ({ error: { status }, response: new Response(null, { status }) }) as never

// As the API writes it: a whole address.
const THUMBNAIL = 'https://blog.curryxu.com/media/0123456789abcdef0123456789abcdef-thumb.jpg'

const item = (slug: string, coverImageUrl: string | null = THUMBNAIL) => ({
  slug,
  title: `标题 ${slug}`,
  summary: '摘要',
  coverImageUrl,
  url: `https://blog.curryxu.com/posts/${slug}/`,
  publishedAt: '2026-12-26T17:00:00Z',
  updatedAt: '2026-12-26T17:00:00Z',
  readingMinutes: 1,
  tags: ['软件'],
  views: 3,
  likes: 1,
  author: { name: '林一', handle: 'linyi', departed: false },
  language: 'zh' as const,
})

const listed = (slugs: string[], total = slugs.length, followed = 1, page = 1) =>
  ok({ items: slugs.map((slug) => item(slug)), page, pageSize: 10, total, followed })

/** An answer given when the test says so. */
function later() {
  let give!: (answer: never) => void
  const answer = new Promise<never>((resolve) => (give = resolve))
  return { answer: answer as never, give: (value: never) => act(async () => give(value)) }
}

const tree = (lang: Lang, page: number) => (
  <LanguageProvider initialLang={lang}>
    <FollowingList page={page} />
  </LanguageProvider>
)

async function open(lang: Lang = 'zh', page = 1) {
  const view = render(tree(lang, page))
  await act(async () => {})
  return { ...view, again: () => act(async () => view.rerender(tree(lang, page))) }
}

const links = () => screen.getAllByRole('link').map((a) => [a.textContent, a.getAttribute('href')])

const restore = () =>
  act(async () => {
    window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }))
  })

beforeEach(() => {
  read.mockReset()
  account.entry = 'signed-in'
})
afterEach(() => vi.useRealTimers())

describe('喜欢', () => {
  it.each([
    ['zh', '登录后看你关注的人写的文章', '登录'],
    ['en', 'Sign in to see posts by the people you follow', 'Sign in'],
  ] as const)('喜欢 / 没登录（%s）：一句话与登录链接，不发请求', async (lang, words, signIn) => {
    account.entry = 'signed-out'
    await open(lang)

    expect(screen.getByText(words)).toBeInTheDocument()
    // The same address as the header's link, with no mark of where it was clicked.
    expect(links()).toEqual([[signIn, loginUrl(account.authUrl, window.location.href)]])
    expect(read).not.toHaveBeenCalled()
  })

  it('喜欢 / 只列关注的人：按请求的页读取，上面是人数与「管理」', async () => {
    read.mockResolvedValue(listed(['a', 'b'], 2, 2))
    await open()

    expect(read).toHaveBeenCalledTimes(1)
    expect(read).toHaveBeenCalledWith(expect.objectContaining({ query: { page: 1 } }))
    expect(screen.getByText('你关注了 2 个人')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: '管理' })).toHaveAttribute('href', '/me')
    expect(screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual([
      '标题 a',
      '标题 b',
    ])
  })

  it('喜欢 / 每项没有小图：带小图地址的条目没有图，也没有空框', async () => {
    read.mockResolvedValue(
      ok({ items: [item('a', null)], page: 1, pageSize: 10, total: 1, followed: 1 }),
    )
    const plain = await open()
    const without = plain.container.querySelector('li')!.outerHTML
    plain.unmount()
    read.mockResolvedValue(listed(['a']))
    const { container } = await open()

    expect(screen.getByRole('link', { name: '标题 a' })).toHaveAttribute('href', '/posts/a/')
    expect(container.querySelector('img, picture, source, [style*="url("]')).toBeNull()
    expect(container.innerHTML).not.toContain('/media/')
    // The same as for a post that has no picture: no box is kept for one.
    expect(container.querySelector('li')!.outerHTML).toBe(without)
  })

  it.each(['FollowingList.tsx'])(
    '打开这两页不透露关注了谁 / %s 不用 next/link、不写 prefetch',
    (file) => {
      const source = readFileSync(join(__dirname, file), 'utf8')
      expect(source).not.toContain('next/link')
      expect(source).not.toContain('prefetch=')
    },
  )

  it.each([
    ['zh', 0, '还没有关注的人。在文章页点作者旁边的「关注」', []],
    ['zh', 2, '你关注的人还没有公开的文章', [['管理', '/me']]],
    ['en', 0, 'You don’t follow anyone yet. Select “Follow” next to an author on a post', []],
    ['en', 2, 'The people you follow have no public posts yet', [['Manage', '/me']]],
  ] as const)(
    '喜欢 / 一个都没关注，或关注的人没有文章（%s，关注 %i 人）',
    async (lang, followed, words, manage) => {
      read.mockResolvedValue(listed([], 0, followed))
      await open(lang)

      expect(screen.getByText(words)).toBeInTheDocument()
      expect(screen.queryByRole('list')).not.toBeInTheDocument()
      // Nobody to count or manage when nobody is followed.
      expect(
        screen.queryAllByRole('link').map((a) => [a.textContent, a.getAttribute('href')]),
      ).toEqual(manage)
    },
  )

  it.each([
    [1, 'You follow 1 person'],
    [2, 'You follow 2 people'],
  ])('喜欢 / 英文界面：关注了 %i 人写「%s」，带「Manage」', async (followed, words) => {
    read.mockResolvedValue(listed(['a'], 1, followed))
    await open('en')

    expect(screen.getByText(words)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Manage' })).toHaveAttribute('href', '/me')
  })

  it('喜欢 / 读取失败与翻页：11 篇有「下一页」，是普通地址', async () => {
    read.mockResolvedValue(listed(['a'], 11))
    await open()

    expect(screen.getByRole('link', { name: '下一页' })).toHaveAttribute(
      'href',
      '/following?page=2',
    )
  })

  it('喜欢 / 读取失败与翻页：超过末页时有「上一页」，不说没有文章', async () => {
    read.mockResolvedValue(listed([], 10, 1, 2))
    await open('zh', 2)

    expect(read).toHaveBeenCalledWith(expect.objectContaining({ query: { page: 2 } }))
    expect(screen.getByRole('link', { name: '上一页' })).toHaveAttribute(
      'href',
      '/following?page=1',
    )
    expect(screen.queryByRole('link', { name: '下一页' })).not.toBeInTheDocument()
    expect(screen.queryByText(/还没有/)).not.toBeInTheDocument()
    expect(screen.queryByRole('list')).not.toBeInTheDocument()
  })

  it.each([
    ['zh', '暂时读不出来', '重试'],
    ['en', 'This can’t be loaded right now', 'Try again'],
  ] as const)('喜欢 / 读取失败（%s）：一句话与重试，重试后列出', async (lang, words, retry) => {
    read.mockResolvedValueOnce(refused(500)).mockResolvedValue(listed(['a']))
    await open(lang)

    expect(screen.getByText(words)).toBeInTheDocument()
    await act(async () => fireEvent.click(screen.getByRole('button', { name: retry })))
    expect(screen.getByRole('link', { name: '标题 a' })).toBeInTheDocument()
    expect(screen.queryByText(words)).not.toBeInTheDocument()
    // The retry button went; the keyboard is not sent back to the top of the page.
    expect(document.activeElement).not.toBe(document.body)
  })

  it('喜欢 / 没登录：登录过期又续不上时只说请登录', async () => {
    read.mockResolvedValue(refused(401))
    vi.spyOn(window, 'fetch').mockResolvedValue(new Response(null, { status: 401 }))
    await open()

    expect(screen.getByText('登录后看你关注的人写的文章')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: '登录' })).toBeInTheDocument()
    vi.restoreAllMocks()
  })

  it('喜欢 / 超过 1 秒才出骨架', async () => {
    vi.useFakeTimers()
    const answer = later()
    read.mockReturnValue(answer.answer)
    const { container } = await open()

    const skeleton = () => container.querySelector('[data-skeleton]')
    await act(async () => void vi.advanceTimersByTime(999))
    expect(skeleton()).toBeNull()
    await act(async () => void vi.advanceTimersByTime(1))
    expect(skeleton()).not.toBeNull()
    await answer.give(listed(['a']))
    expect(skeleton()).toBeNull()
  })

  it('喜欢 / 恢复后重读：上一位读者的列表拿掉，按现在的账号重读', async () => {
    const second = later()
    read.mockResolvedValueOnce(listed(['a'])).mockReturnValue(second.answer)
    await open()
    await restore()

    expect(read).toHaveBeenCalledTimes(2)
    expect(screen.queryByRole('link', { name: '标题 a' })).not.toBeInTheDocument()
    await second.give(listed(['b']))
    expect(screen.getByRole('link', { name: '标题 b' })).toBeInTheDocument()
  })

  it('喜欢 / 迟到的回答不算数：恢复前发出的请求后到，不盖掉新的', async () => {
    const first = later()
    read.mockReturnValueOnce(first.answer).mockResolvedValue(listed(['b']))
    await open()
    await restore()
    await first.give(listed(['a']))

    expect(screen.getByRole('link', { name: '标题 b' })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: '标题 a' })).not.toBeInTheDocument()
  })

  it('喜欢 / 账号退出：列表拿掉；迟到的回答也不显示', async () => {
    const answer = later()
    read.mockReturnValue(answer.answer)
    const view = await open()
    account.entry = 'signed-out'
    await view.again()
    await answer.give(listed(['a']))

    expect(screen.getByText('登录后看你关注的人写的文章')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: '标题 a' })).not.toBeInTheDocument()
  })

  it('喜欢 / 账号还没问到：不发请求', async () => {
    account.entry = 'pending'
    await open()

    expect(read).not.toHaveBeenCalled()
    expect(screen.queryByRole('link')).not.toBeInTheDocument()
  })
})
