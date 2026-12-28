import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AdminFailure } from '@/lib/admin-api'
import type { AdminPostSummary } from '@/lib/api-client'
import PostTable from './PostTable'

const list = vi.fn()

vi.mock('@/lib/admin-api', () => ({ createAdminApi: () => ({ list }) }))

function post(n: number, over: Partial<AdminPostSummary> = {}): AdminPostSummary {
  return {
    id: `00000000-0000-4000-8000-00000000000${n}`,
    title: `示例 ${n}`,
    summary: '',
    slug: '',
    status: 'draft',
    version: 1,
    hasUnpublishedChanges: false,
    publicSlug: null,
    publicUrl: null,
    createdAt: '2026-12-20T00:00:00Z',
    publishedAt: null,
    publicUpdatedAt: null,
    savedAt: '2026-12-27T13:30:00Z',
    ...over,
  }
}

const found = (items: AdminPostSummary[], total = items.length, page = 1) => ({
  ok: true,
  data: { items, total, page, pageSize: 10 },
})
const failed = (failure: AdminFailure) => ({ ok: false, failure })

/** Renders the list and lets the answer arrive. */
async function show() {
  const view = render(<PostTable authUrl="https://curryxu.com" />)
  await act(async () => {})
  return view
}

const rows = () => screen.getAllByRole('listitem')
const newLink = () => screen.queryByRole('link', { name: '写新文章' })

beforeEach(() => {
  list.mockReset()
  window.history.replaceState(null, '', '/write')
})

afterEach(() => vi.useRealTimers())

describe('文章管理列表', () => {
  it('文章管理列表 / 三种状态：按接口顺序显示状态、时间与编辑链接', async () => {
    list.mockResolvedValue(
      found([
        post(1),
        post(2, {
          status: 'published',
          hasUnpublishedChanges: true,
          publishedAt: '2026-12-19T17:00:00Z',
        }),
        post(3, { status: 'unpublished', publishedAt: '2026-12-19T17:00:00Z' }),
      ]),
    )

    await show()

    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('写作')
    expect(newLink()).toHaveAttribute('href', '/write/edit')
    const [draft, published, unpublished] = rows()
    expect(draft).toHaveTextContent('示例 1草稿上次保存 2026-12-27 21:30')
    expect(published).toHaveTextContent('示例 2已发布有未发布的修改发布于 2026-12-20')
    expect(unpublished).toHaveTextContent('示例 3已下线读者看不到')
    expect(within(draft!).getByRole('link', { name: '继续写' })).toHaveAttribute(
      'href',
      `/write/edit?id=${post(1).id}`,
    )
    expect(within(published!).getByRole('link', { name: '编辑' })).toHaveAttribute(
      'href',
      `/write/edit?id=${post(2).id}`,
    )
    expect(within(unpublished!).getByRole('link', { name: '编辑' })).toBeInTheDocument()
  })

  it('文章管理列表 / 标题为空显示「无标题」；下线的不标未发布修改', async () => {
    list.mockResolvedValue(
      found([post(1, { title: '', status: 'unpublished', hasUnpublishedChanges: true })]),
    )

    await show()

    expect(rows()[0]).toHaveTextContent('无标题')
    expect(screen.queryByText('有未发布的修改')).toBeNull()
  })

  it('文章管理列表 / 超过一页：第一页给「下一页」链接', async () => {
    list.mockResolvedValue(found([post(1)], 11))

    await show()

    expect(list).toHaveBeenCalledWith(1)
    expect(screen.getByRole('link', { name: '下一页' })).toHaveAttribute('href', '/write?page=2')
  })

  it('文章管理列表 / 按地址里的页码读取', async () => {
    window.history.replaceState(null, '', '/write?page=2')
    list.mockResolvedValue(found([post(1)], 11, 2))

    await show()

    expect(list).toHaveBeenCalledWith(2)
    expect(screen.getByRole('link', { name: '上一页' })).toHaveAttribute('href', '/write?page=1')
  })

  it('文章管理列表 / 页码超过最后一页时显示最后一页', async () => {
    window.history.replaceState(null, '', '/write?page=9')
    list.mockResolvedValueOnce(found([], 11, 9)).mockResolvedValue(found([post(1)], 11, 2))

    await show()

    expect(list.mock.calls).toEqual([[9], [2]])
    expect(rows()).toHaveLength(1)
  })

  it('文章管理列表 / 从后退缓存回来时重新读取', async () => {
    list.mockResolvedValue(found([post(1)]))
    await show()
    list.mockResolvedValue(found([post(2)]))

    const restored = Object.assign(new Event('pageshow'), { persisted: true })
    await act(async () => {
      window.dispatchEvent(restored)
    })

    expect(rows()[0]).toHaveTextContent('示例 2')
    expect(list).toHaveBeenCalledTimes(2)
  })
})

describe('列表的空状态与读取失败', () => {
  it('列表的空状态与读取失败 / 没有文章', async () => {
    list.mockResolvedValue(found([]))

    await show()

    expect(screen.getByText('还没有文章')).toBeInTheDocument()
    expect(newLink()).toBeInTheDocument()
  })

  it.each<AdminFailure>([{ kind: 'network' }, { kind: 'server', status: 500 }])(
    '列表的空状态与读取失败 / $kind：读取失败后重试',
    async (failure) => {
      list.mockResolvedValueOnce(failed(failure)).mockResolvedValue(found([post(1)]))
      await show()

      expect(screen.getByText('文章列表读不出来')).toBeInTheDocument()
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: '重试' }))
      })

      expect(rows()).toHaveLength(1)
      expect(screen.queryByText('文章列表读不出来')).toBeNull()
    },
  )

  it('列表的空状态与读取失败 / 超过 1 秒才显示「正在读取」', async () => {
    vi.useFakeTimers()
    list.mockReturnValue(new Promise(() => {}))
    render(<PostTable authUrl="https://curryxu.com" />)

    act(() => {
      vi.advanceTimersByTime(1000)
    })
    expect(screen.queryByText('正在读取')).toBeNull()
    act(() => {
      vi.advanceTimersByTime(1)
    })
    expect(screen.getByText('正在读取')).toBeInTheDocument()
    expect(newLink()).toBeNull()
  })
})

describe('身份不够时的页面', () => {
  it.each([
    'login_required',
    'mfa_required',
    'not_author',
    'still_unauthenticated',
    'auth_unavailable',
  ] as const)('身份不够时的页面 / %s：没有文章与「写新文章」', async (kind) => {
    list.mockResolvedValue(failed({ kind }))

    await show()

    expect(screen.queryByRole('list')).toBeNull()
    expect(newLink()).toBeNull()
    expect(screen.queryByText('文章列表读不出来')).toBeNull()
  })
})
