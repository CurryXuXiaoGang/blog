/**
 * Proves: blog-admin / 审核陌生人的内容不伤到站长（作者写的字改不了我们自己句子的方向）
 */
import { act, cleanup, fireEvent, screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { renderIn } from '@/features/post-authoring/testLang'
import AllPosts from './AllPosts'
import { adminText } from './messages'
import Pending from './Pending'
import Review from './Review'

const api = {
  site: vi.fn(),
  reviews: vi.fn(),
  profileReviews: vi.fn(),
  review: vi.fn(),
  approve: vi.fn(),
  sitePosts: vi.fn(),
  takeDown: vi.fn(),
  restore: vi.fn(),
}
vi.mock('@/lib/admin-api', () => ({ createAdminApi: () => api }))

/** U+202E turns what follows it around. */
const TITLE = '甲\u202e题目'
const NAME = '乙\u202e笔名'
const BIO = '丙\u202e简介'
const OLD_BIO = '丁\u202e旧简介'
const ID = '00000000-0000-4000-8000-000000000001'
const AUTH = 'https://curryxu.com'
const ok = <T,>(data: T) => ({ ok: true, data })
const paged = <T,>(items: T[]) => ok({ items, total: items.length, page: 1, pageSize: 10 })
const post = {
  id: ID,
  title: TITLE,
  penName: NAME,
  author: 'writer' as const,
  status: 'published' as const,
  publishedAt: '2026-12-31T20:00:00Z',
  publicUrl: 'https://blog.curryxu.com/posts/sample/',
}
const waiting = {
  submissionId: ID,
  title: TITLE,
  penName: NAME,
  submittedAt: '2027-01-01T03:00:00Z',
  isUpdate: false,
}

/** Each place `words` stand, but the article's own heading and source, is set apart. */
function setApart(words: string, within_: Element = document.body) {
  const walker = document.createTreeWalker(within_, NodeFilter.SHOW_TEXT)
  const places: Element[] = []
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const parent = node.parentElement!
    if (node.textContent!.includes(words) && !parent.closest('h1, pre')) places.push(parent)
  }
  expect(places.length, words).toBeGreaterThan(0)
  for (const place of places) {
    expect(place.tagName, place.parentElement!.textContent!).toBe('BDI')
    expect(place.textContent).toBe(words)
  }
}

async function show(ui: React.ReactElement, lang: 'zh' | 'en') {
  renderIn(lang, ui)
  await act(async () => {})
  await act(() => new Promise((resolve) => setTimeout(resolve, 20)))
}
const click = (element: HTMLElement) => act(async () => fireEvent.click(element))

beforeEach(() => {
  cleanup()
  Object.values(api).forEach((call) => call.mockReset())
  api.profileReviews.mockResolvedValue(paged([]))
  api.site.mockResolvedValue(ok({ pendingPosts: 1 }))
  api.reviews.mockResolvedValue(paged([waiting]))
  api.sitePosts.mockResolvedValue(paged([post]))
  api.review.mockResolvedValue(
    ok({
      ...waiting,
      summary: '示例摘要',
      slug: 'sample',
      tags: [],
      language: 'zh',
      bodyMarkdown: '示例正文',
      readingMinutes: 1,
      images: [],
      publicUrl: null,
      changed: [],
      profile: {
        handle: 'sample-writer',
        name: NAME,
        bio: BIO,
        current: { name: NAME, bio: OLD_BIO },
        seen: 'seen',
        changed: true,
        first: false,
        mixedScripts: false,
        uncommonLetters: false,
      },
    }),
  )
  api.approve.mockResolvedValue(ok({ publicUrl: post.publicUrl }))
  api.takeDown.mockResolvedValue(ok(undefined))
  api.restore.mockResolvedValue(ok(undefined))
  window.history.replaceState(null, '', `/write/admin/review?id=${ID}`)
})

describe.each(['zh', 'en'] as const)('作者写的字自成一段（%s）', (lang) => {
  const t = (key: Parameters<typeof adminText>[1]) => adminText(lang, key)
  const press = (name: string, within_ = screen.getByRole('main', { hidden: true })) =>
    click(within(within_).getByRole('button', { name }))
  const inDialog = (name: string) =>
    click(within(screen.getByRole('dialog')).getByRole('button', { name }))
  const main = (ui: React.ReactElement) => <main>{ui}</main>

  it('列表：待审核与全部文章', async () => {
    await show(<Pending authUrl={AUTH} />, lang)
    setApart(TITLE)
    setApart(NAME)
    cleanup()
    await show(<AllPosts authUrl={AUTH} />, lang)
    setApart(TITLE)
    setApart(NAME)
  })

  it('审核页与通过的确认框', async () => {
    await show(main(<Review authUrl={AUTH} />), lang)
    setApart(NAME)
    setApart(BIO)
    setApart(OLD_BIO)
    await press(t('approve'))
    const dialog = screen.getByRole('dialog')
    setApart(TITLE, dialog)
    setApart(NAME, dialog)
  })

  it('下线的确认框与成功以后那句', async () => {
    await show(main(<AllPosts authUrl={AUTH} />), lang)
    await press(t('takeDown'))
    setApart(TITLE, screen.getByRole('dialog'))
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'x' } })
    await inDialog(t('takeDown'))
    const said = screen.getByText((_, el) => el?.getAttribute('tabindex') === '-1')
    setApart(TITLE, said)
  })

  it('恢复的确认框与成功以后那句', async () => {
    api.sitePosts.mockResolvedValue(
      paged([{ ...post, author: 'anonymous', penName: null, status: 'unpublished' }]),
    )
    await show(main(<AllPosts authUrl={AUTH} />), lang)
    await press(t('restore'))
    setApart(TITLE, screen.getByRole('dialog'))
    await inDialog(t('restore'))
    setApart(
      TITLE,
      screen.getByText((_, el) => el?.getAttribute('tabindex') === '-1'),
    )
  })
})
