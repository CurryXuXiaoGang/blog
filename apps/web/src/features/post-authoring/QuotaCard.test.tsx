import { act, fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AdminApi } from '@/lib/admin-api'
import type { AdminQuota } from '@/lib/api-client'
import QuotaCard from './QuotaCard'
import { renderIn } from './testLang'

const MB = 1024 ** 2
const quota = vi.fn()
const api = { quota } as unknown as AdminApi

const used = (over: Partial<AdminQuota> = {}) => ({
  ok: true,
  data: {
    isOwner: false,
    imageBytes: 24 * MB,
    imageBytesLimit: 200 * MB,
    uploadsToday: 16,
    uploadsLimit: 20,
    drafts: 3,
    draftsLimit: 100,
    pendingReviews: 0,
    pendingReviewsLimit: 3,
    ...over,
  },
})

async function show() {
  const view = render(<QuotaCard api={api} />)
  await act(async () => {})
  return view
}

const bar = (name: string) => screen.getByRole('progressbar', { name })

beforeEach(() => {
  quota.mockReset().mockResolvedValue(used())
})

describe('写作页显示我的额度', () => {
  it('写作页显示我的额度 / 显示与提示：四项的已用与上限，八成另有提示', async () => {
    await show()

    expect(screen.getByRole('region', { name: '我的额度' })).toBeInTheDocument()
    for (const [name, text, value, max] of [
      ['图片总量', '24 / 200 MB', 24 * MB, 200 * MB],
      ['今天上传', '16 / 20 张', 16, 20],
      ['草稿', '3 / 100 篇', 3, 100],
      ['等待审核', '0 / 3 篇', 0, 3],
    ] as const) {
      expect(screen.getByText(text)).toBeInTheDocument()
      expect(bar(name)).toHaveAttribute('value', String(value))
      expect(bar(name)).toHaveAttribute('max', String(max))
      expect(bar(name)).toHaveAttribute('aria-valuetext', text)
    }
    expect(screen.getByRole('status')).toHaveTextContent(/^今天上传接近上限$/)
  })

  it('写作页显示我的额度 / 显示与提示：刚到八成才提示，满了写已达上限', async () => {
    quota.mockResolvedValue(
      used({ imageBytes: 160 * MB, uploadsToday: 15, drafts: 79, pendingReviews: 3 }),
    )

    await show()

    expect(screen.getByRole('status')).toHaveTextContent(
      /^图片总量接近上限删掉不用的图片，30 天后腾出空间等待审核已达上限撤回一篇，或者等站长处理$/,
    )
  })

  it.each([
    ['接近', 160 * MB, 80],
    ['已满', 200 * MB, 100],
  ])(
    '写作页显示我的额度 / 显示与提示：图片与草稿%s时写明怎么腾出',
    async (_, imageBytes, drafts) => {
      quota.mockResolvedValue(used({ imageBytes, drafts, uploadsToday: 0 }))

      await show()

      const status = screen.getByRole('status')
      expect(status).toHaveTextContent('删掉不用的图片，30 天后腾出空间')
      expect(status).toHaveTextContent('删掉一些草稿再建')
    },
  )

  it.each([
    [8, '等待审核接近上限'],
    [10, '等待审核已达上限撤回一篇，或者等站长处理'],
    [11, '等待审核已达上限撤回一篇，或者等站长处理'],
  ])('写作页显示我的额度 / 等待审核到上限：10 篇里用了 %i，到了才写怎么腾出', async (n, text) => {
    quota.mockResolvedValue(used({ uploadsToday: 0, pendingReviews: n, pendingReviewsLimit: 10 }))

    await show()

    expect(screen.getByRole('status').textContent).toBe(text)
  })

  it('写作页显示我的额度 / 等待审核到上限：英文界面', async () => {
    quota.mockResolvedValue(used({ uploadsToday: 0, pendingReviews: 3 }))

    renderIn('en', <QuotaCard api={api} />)
    await act(async () => {})

    expect(screen.getByRole('status').textContent).toBe(
      'Waiting for review: limit reachedWithdraw a post, or wait for the site owner to decide',
    )
  })

  it('写作页显示我的额度 / 显示与提示：不到 1 MB 照写', async () => {
    quota.mockResolvedValue(used({ imageBytes: 1024 }))

    await show()

    expect(screen.getByText('不到 1 MB / 200 MB')).toBeInTheDocument()
  })

  it('写作页显示我的额度 / 显示与提示：写明何时重新计数，图片总量含可恢复的', async () => {
    await show()

    // Only uploads are counted by the day; what waits for review goes down as it is decided on.
    expect(screen.getAllByText('明天 00:00 后重新计数')).toHaveLength(1)
    expect(screen.getByText('含删除后仍可恢复的图片')).toBeInTheDocument()
  })

  it('写作页显示我的额度 / 额度读取失败：写明读不出来，可重试', async () => {
    quota.mockResolvedValueOnce({ ok: false, failure: { kind: 'network' } })

    await show()

    expect(screen.getByRole('status')).toHaveTextContent('额度暂时读不出来')
    expect(screen.queryByRole('progressbar')).toBeNull()
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '重试' }))
    })

    expect(screen.getByText('16 / 20 张')).toBeInTheDocument()
    expect(screen.queryByText('额度暂时读不出来')).toBeNull()
    expect(screen.getByRole('heading', { level: 2, name: '我的额度' })).toHaveFocus()
  })

  it('写作页显示我的额度 / 显示与提示：英文界面写明怎么腾出', async () => {
    quota.mockResolvedValue(used({ imageBytes: 160 * MB, drafts: 80 }))

    renderIn('en', <QuotaCard api={api} />)
    await act(async () => {})

    const status = screen.getByRole('status')
    expect(status).toHaveTextContent(
      'Delete images you no longer use. The space is freed after 30 days',
    )
    expect(status).toHaveTextContent('Delete some drafts before starting a new one')
  })

  it('写作页显示我的额度 / 旧接口还没有等待审核的数：不显示这一项，其余照常', async () => {
    const older: Partial<AdminQuota> = { ...used().data }
    delete older.pendingReviews
    delete older.pendingReviewsLimit
    quota.mockResolvedValue({ ok: true, data: older })

    await show()

    expect(screen.queryByText('等待审核')).toBeNull()
    expect(screen.getAllByRole('progressbar')).toHaveLength(3)
    expect(screen.getByRole('region').textContent).not.toMatch(/[{}]/)
  })

  it('写作页显示我的额度 / 显示与提示：英文界面', async () => {
    const { container } = renderIn('en', <QuotaCard api={api} />)
    await act(async () => {})

    expect(screen.getByRole('region', { name: 'Your allowance' })).toBeInTheDocument()
    expect(bar('Uploads today')).toHaveAttribute('aria-valuetext', '16 / 20 images')
    expect(screen.getByText('24 / 200 MB')).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('Uploads today: close to the limit')
    expect(container.textContent).not.toMatch(/[\u3000-\u303f\u4e00-\u9fff\uff00-\uffef]/)
  })
})
