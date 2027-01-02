/** Proves: blog-admin / 后台的栏目（待审核、空与失败、站长没过两步验证） */
import { act, fireEvent, screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { renderIn } from '@/features/post-authoring/testLang'
import type { AdminFailure } from '@/lib/admin-api'
import type { PendingReview } from '@/lib/api-client'
import Pending from './Pending'

const reviews = vi.fn()
const site = vi.fn()
const profileReviews = vi.fn()
vi.mock('@/lib/admin-api', () => ({ createAdminApi: () => ({ reviews, site, profileReviews }) }))

const AUTH = 'https://curryxu.com'

const item = (n: number, over: Partial<PendingReview> = {}): PendingReview => ({
  submissionId: `00000000-0000-4000-8000-00000000000${n}`,
  title: `示例 ${n}`,
  penName: '林一',
  submittedAt: '2027-01-01T03:00:00Z',
  isUpdate: false,
  ...over,
})
const found = (items: PendingReview[], total = items.length) => ({
  ok: true,
  data: { items, total, page: 1, pageSize: 10 },
})
const failed = (failure: AdminFailure) => ({ ok: false, failure })

async function show(lang: 'zh' | 'en' = 'zh') {
  const view = renderIn(lang, <Pending authUrl={AUTH} />)
  await act(async () => {})
  return view
}
const rows = () => within(screen.getByRole('list')).getAllByRole('listitem')

beforeEach(() => {
  reviews.mockReset().mockResolvedValue(found([]))
  profileReviews.mockReset().mockResolvedValue(found([]))
  site.mockReset().mockResolvedValue({ ok: true, data: { pendingPosts: 0 } })
  window.history.replaceState(null, '', '/write/admin')
})

describe('待审核', () => {
  it('待审核 / 按接口给的先后列出，写明笔名、时间与是新是改', async () => {
    reviews.mockResolvedValue(
      found([
        item(1),
        item(2, { isUpdate: true, penName: null, submittedAt: '2027-01-01T04:30:00Z' }),
      ]),
    )
    site.mockResolvedValue({ ok: true, data: { pendingPosts: 2 } })
    await show()

    const [first, second] = rows()
    for (const text of ['示例 1', '新文章', '林一', '提交于 2027-01-01 11:00']) {
      expect(first).toHaveTextContent(text)
    }
    for (const text of ['示例 2', '改了已发布的文章', '未署名', '提交于 2027-01-01 12:30']) {
      expect(second).toHaveTextContent(text)
    }
    const link = within(first!).getByRole('link', { name: '审核' })
    expect(link).toHaveAttribute('href', `/write/admin/review?id=${item(1).submissionId}`)
    expect(link).toHaveAccessibleDescription('示例 1')
  })

  it('待审核 / 三栏是链接，当前一栏有程序可读的标记，总数能被读屏读到', async () => {
    site.mockResolvedValue({ ok: true, data: { pendingPosts: 3 } })
    await show()

    const nav = within(screen.getByRole('navigation', { name: '后台栏目' }))
    const pending = nav.getByRole('link', { name: /待审核/ })
    expect(pending).toHaveAttribute('aria-current', 'page')
    expect(pending).toHaveAttribute('href', '/write/admin')
    expect(within(pending).getByRole('status')).toHaveTextContent('3')
    const posts = nav.getByRole('link', { name: '全部文章' })
    expect(posts).toHaveAttribute('href', '/write/admin/posts')
    expect(posts).not.toHaveAttribute('aria-current')
    const authors = nav.getByRole('link', { name: '作者' })
    expect(authors).toHaveAttribute('href', '/write/admin/authors')
    expect(authors).not.toHaveAttribute('aria-current')
    expect(nav.getAllByRole('link')).toHaveLength(3)
  })

  it('空与失败 / 没有待审核', async () => {
    await show()
    expect(screen.getByText('没有待审核的内容')).toBeInTheDocument()
  })

  it('空与失败 / 接口失败能重试', async () => {
    reviews.mockResolvedValueOnce(failed({ kind: 'server', status: 500 }))
    await show()
    expect(screen.getByText('读不出来')).toBeInTheDocument()

    await act(async () => fireEvent.click(screen.getByRole('button', { name: '重试' })))
    expect(screen.getByText('没有待审核的内容')).toBeInTheDocument()
  })

  it('站长没过两步验证 / 显示需要两步验证与链接，没有标题和数字', async () => {
    reviews.mockResolvedValue(failed({ kind: 'mfa_required' }))
    site.mockResolvedValue(failed({ kind: 'mfa_required' }))
    await show()

    expect(screen.getByText('需要两步验证')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: '去用两步验证登录' })).toBeInTheDocument()
    expect(screen.queryByRole('list', { name: '待审核' })).toBeNull()
    expect(screen.queryByText(/\d/)).toBeNull()
  })

  /** As many as are asked for, out of `total` that wait. */
  const serve = (total: number) =>
    reviews.mockImplementation(async (page: number, pageSize: number) => {
      const all = Array.from({ length: total }, (_, n) => item(0, { title: `第 ${n + 1} 项` }))
      all.forEach((post, n) => (post.submissionId = `post-${n}`))
      const items = all.slice((page - 1) * pageSize, page * pageSize)
      return { ok: true, data: { items, total, page, pageSize } }
    })

  it('待审核 / 超过一页时分页，地址里的页码照读', async () => {
    window.history.replaceState(null, '', '/write/admin?page=2')
    serve(21)
    await show()

    expect(rows()).toHaveLength(10)
    expect(rows()[0]).toHaveTextContent('第 11 项')
    expect(screen.getByRole('link', { name: '上一页' })).toHaveAttribute(
      'href',
      '/write/admin?page=1',
    )
    expect(screen.getByRole('link', { name: '下一页' })).toHaveAttribute(
      'href',
      '/write/admin?page=3',
    )
  })

  it('待审核 / 最后一页的最后一项处理掉以后，回来时停在新的最后一页', async () => {
    window.history.replaceState(null, '', '/write/admin?page=2')
    serve(11)
    await show()
    expect(rows()[0]).toHaveTextContent('第 11 项')

    // The last one was decided on; the browser's back button brings this page back.
    serve(10)
    await act(async () => {
      window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }))
    })

    expect(rows()).toHaveLength(10)
    expect(rows()[0]).toHaveTextContent('第 1 项')
    expect(screen.queryByText('没有待审核的内容')).toBeNull()
  })

  it('待审核 / 作者写的字当纯文字显示', async () => {
    reviews.mockResolvedValue(
      found([item(1, { title: '<img src=x onerror=alert(1)>', penName: '<b>甲</b>' })]),
    )
    const { container } = await show()

    expect(rows()[0]).toHaveTextContent('<img src=x onerror=alert(1)>')
    expect(rows()[0]).toHaveTextContent('<b>甲</b>')
    expect(container.querySelector('img, b')).toBeNull()
  })

  it('待审核 / 英文界面', async () => {
    reviews.mockResolvedValue(found([item(1, { penName: null })]))
    await show('en')

    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Blog admin')
    for (const text of ['New post', 'Unsigned', 'Submitted 2027-01-01 11:00']) {
      expect(rows()[0]).toHaveTextContent(text)
    }
    expect(screen.getByRole('link', { name: 'Review' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'All posts' })).toBeInTheDocument()
  })
})
