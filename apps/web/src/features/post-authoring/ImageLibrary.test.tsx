import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AdminFailure } from '@/lib/admin-api'
import type { AdminMediaItem, MediaUsage } from '@/lib/api-client'
import ImageLibrary from './ImageLibrary'
import { renderIn } from './testLang'

const images = vi.fn()
const removeImage = vi.fn()
const restoreImage = vi.fn()

vi.mock('@/lib/admin-api', () => ({
  createAdminApi: () => ({ images, removeImage, restoreImage }),
}))

const USAGE: MediaUsage = {
  totalBytes: 120 * 1024 ** 2,
  totalLimitBytes: 2 * 1024 ** 3,
  todayCount: 1,
  dailyLimit: 50,
}

function image(n: number, over: Partial<AdminMediaItem> = {}): AdminMediaItem {
  return {
    id: `00000000-0000-4000-8000-00000000000${n}`,
    url: `/media/0000000000004000800000000000000${n}-1600x1200.png`,
    width: 1600,
    height: 1200,
    sizeBytes: 320 * 1024,
    createdAt: '2026-12-28T17:00:00Z',
    deletedAt: null,
    alt: `示例图 ${n}`,
    altLanguage: 'zh',
    posts: [],
    ...over,
  }
}

const use = (n: number, title: string, published: boolean) => ({
  id: `10000000-0000-4000-8000-00000000000${n}`,
  title,
  published,
  language: 'zh' as const,
})

const found = (items: AdminMediaItem[], usage = USAGE, total = items.length, page = 1) => ({
  ok: true,
  data: { items, total, page, pageSize: 10, usage },
})
const ok = { ok: true, data: undefined }
const failed = (failure: AdminFailure) => ({ ok: false, failure })

async function show() {
  const view = render(<ImageLibrary authUrl="https://curryxu.com" />)
  await act(async () => {})
  return view
}

const cards = () =>
  within(screen.getByRole('list', { name: '图片' }))
    .getAllByRole('listitem')
    .filter((each) => each.parentElement?.getAttribute('aria-label') === '图片')
const press = async (name: string, within_: HTMLElement = document.body) => {
  await act(async () => {
    fireEvent.click(within(within_).getByRole('button', { name }))
  })
}
const dialog = () => screen.getByRole('dialog')

beforeEach(() => {
  images.mockReset()
  removeImage.mockReset()
  restoreImage.mockReset()
  window.history.replaceState(null, '', '/write/images')
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe('图片页', () => {
  it('图片页 / 列出缩略图、描述、日期、尺寸、大小与用在哪里', async () => {
    images.mockResolvedValue(
      found([
        image(1, { posts: [use(1, '示例：爬山', true), use(2, '', false)] }),
        image(2, { alt: '', sizeBytes: 10, width: 1179, height: 2556 }),
      ]),
    )

    const view = await show()

    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('图片')
    expect(screen.getByRole('link', { name: '回到文章列表' })).toHaveAttribute('href', '/write')
    expect(screen.getByText('已用 120 MB / 2 GB')).toBeInTheDocument()
    const [first, second] = cards()
    expect(within(first!).getByText('示例图 1')).toBeInTheDocument()
    expect(first).toHaveTextContent('2026-12-29 上传 · 1600×1200 · 320 KB')
    expect(first).toHaveTextContent('用在：《示例：爬山》（已发布）、《无标题》')
    expect(first).not.toHaveTextContent('《无标题》（')
    expect(within(second!).getByText('没有描述')).toBeInTheDocument()
    expect(second).toHaveTextContent('2026-12-29 上传 · 1179×2556 · 1 KB')
    expect(second).toHaveTextContent('没有文章用到')
    const thumbs = [...view.container.querySelectorAll('img')].map((img) => img.getAttribute('src'))
    expect(thumbs).toEqual([
      `/api/v1/admin/media/${image(1).id}/content`,
      `/api/v1/admin/media/${image(2).id}/content`,
    ])
  })

  it('图片页 / 已删除的图片有缩略图、上传日期、用在哪里、找不回的日期与「恢复」', async () => {
    // 17:00Z is already the next day in Shanghai
    const deletedAt = '2026-12-27T17:00:00Z'
    const posts = [use(1, '甲', true)]
    images.mockResolvedValue(
      found([image(1, { deletedAt, posts }), image(2, { deletedAt, alt: '' })]),
    )

    const view = await show()

    const [card, bare] = cards()
    expect(card).toHaveTextContent(
      '已删除示例图 12026-12-29 上传 · 1600×1200 · 320 KB用在：《甲》（已发布）2026-12-28 删除，2027-01-27 以后找不回',
    )
    expect(bare).toHaveTextContent('已删除没有描述2026-12-29 上传 · 1600×1200 · 320 KB没有文章用到')
    expect(within(card!).getByRole('button', { name: '恢复' })).toBeInTheDocument()
    expect(within(card!).queryByRole('button', { name: '删除' })).not.toBeInTheDocument()
    const thumbs = [...view.container.querySelectorAll('img')].map((img) => img.getAttribute('src'))
    expect(thumbs).toEqual([
      `/api/v1/admin/media/${image(1).id}/content?deleted=true`,
      `/api/v1/admin/media/${image(2).id}/content?deleted=true`,
    ])
  })

  it('图片页 / 不到 1 MB 时「已用」后面不空格', async () => {
    images.mockResolvedValue(found([image(1)], { ...USAGE, totalBytes: 1000 }))

    await show()

    expect(screen.getByText('已用不到 1 MB / 2 GB')).toBeInTheDocument()
  })

  it('图片页只显示自己的用量 / 受邀作者的用量与上限按 MB 写', async () => {
    images.mockResolvedValue(
      found([], {
        totalBytes: 24 * 1024 ** 2,
        totalLimitBytes: 200 * 1024 ** 2,
        todayCount: 0,
        dailyLimit: 20,
      }),
    )

    await show()

    expect(screen.getByText('已用 24 MB / 200 MB')).toBeInTheDocument()
  })

  it('图片页 / 八成提示', async () => {
    images.mockResolvedValue(
      found([], { ...USAGE, totalBytes: 1.65 * 1024 ** 3 + 1024 ** 2, todayCount: 40 }),
    )

    await show()

    expect(screen.getByText('今天已传 40 张，上限 50 张')).toBeInTheDocument()
    expect(screen.getByText('图片已用 1.65 GB，上限 2 GB')).toBeInTheDocument()
  })

  it('空状态与读取失败 / 还没有图片；读不出来时重试', async () => {
    images.mockResolvedValueOnce(found([]))
    const view = await show()
    expect(screen.getByText('还没有图片')).toBeInTheDocument()
    view.unmount()

    images.mockResolvedValueOnce(failed({ kind: 'network' }))
    await show()
    expect(screen.getByText('图片列表读不出来')).toBeInTheDocument()
    images.mockResolvedValue(found([image(1)]))
    await press('重试')

    expect(cards()).toHaveLength(1)
    expect(screen.queryByText('图片列表读不出来')).not.toBeInTheDocument()
  })

  it('超过一秒才写「正在读取」', async () => {
    vi.useFakeTimers()
    images.mockReturnValue(new Promise(() => {}))
    render(<ImageLibrary authUrl="https://curryxu.com" />)
    act(() => void vi.advanceTimersByTime(1000))
    expect(screen.queryByText('正在读取')).not.toBeInTheDocument()
    act(() => void vi.advanceTimersByTime(1))
    expect(screen.getByText('正在读取')).toBeInTheDocument()
  })

  it('分页：每页的链接，超过末页时取末页', async () => {
    window.history.replaceState(null, '', '/write/images?page=9')
    images
      .mockResolvedValueOnce(found([], USAGE, 11, 9))
      .mockResolvedValue(found([image(1)], USAGE, 11, 2))

    await show()

    expect(images.mock.calls).toEqual([[9], [2]])
    expect(screen.getByRole('link', { name: '上一页' })).toHaveAttribute(
      'href',
      '/write/images?page=1',
    )
  })

  it.each([
    ['login_required', '需要登录'],
    ['not_author', '这个账号没有写作权限'],
  ] as const)('%s 时只给现有写作页的提示', async (kind, title) => {
    images.mockResolvedValue(failed({ kind }))

    await show()

    expect(screen.getByText(title)).toBeInTheDocument()
    expect(screen.queryByText('图片列表读不出来')).not.toBeInTheDocument()
    expect(screen.queryByRole('list', { name: '图片' })).not.toBeInTheDocument()
  })
})

describe('删除与恢复', () => {
  const used = image(1, { posts: [use(1, '甲', true), use(2, '乙', false)] })

  it('删除在用的图片：列出文章名，已发布的写明读者马上看不到；「先不删」不发请求', async () => {
    images.mockResolvedValue(found([used]))
    await show()

    await press('删除')

    expect(within(dialog()).getByRole('heading')).toHaveTextContent('删除这张图片？')
    expect(dialog()).toHaveTextContent('这些文章还在用它：')
    expect(
      within(dialog())
        .getAllByRole('listitem')
        .map((each) => each.textContent),
    ).toEqual(['甲（已发布，读者马上看不到这张图）', '乙'])
    expect(dialog()).toHaveTextContent('30 天内可以恢复。')
    await press('先不删', dialog())

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(removeImage).not.toHaveBeenCalled()
  })

  it('没有文章用到的图片：确认框不写「这些文章还在用它」', async () => {
    images.mockResolvedValue(found([image(1)]))
    await show()

    await press('删除')

    expect(dialog()).not.toHaveTextContent('这些文章还在用它')
    expect(within(dialog()).queryByRole('list')).not.toBeInTheDocument()
    expect(dialog()).toHaveTextContent('30 天内可以恢复。')
  })

  it('确认删除后重新读列表，键盘落回标题', async () => {
    // on opening the page, and again on 「删除」
    images.mockResolvedValueOnce(found([used])).mockResolvedValueOnce(found([used]))
    images.mockResolvedValue(found([image(1, { deletedAt: '2026-12-29T02:00:00Z' })]))
    removeImage.mockResolvedValue(ok)
    await show()

    await press('删除')
    await press('删除图片', dialog())

    expect(removeImage.mock.calls).toEqual([[used.id]])
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(cards()[0]).toHaveTextContent('已删除')
    expect(screen.getByRole('heading', { level: 1 })).toHaveFocus()
  })

  it('删除进行中两个按钮都点不了', async () => {
    images.mockResolvedValue(found([used]))
    removeImage.mockReturnValue(new Promise(() => {}))
    await show()

    await press('删除')
    await press('删除图片', dialog())

    expect(within(dialog()).getByRole('button', { name: '删除图片' })).toBeDisabled()
    expect(within(dialog()).getByRole('button', { name: '先不删' })).toBeDisabled()
  })

  it('没删成时在那一张上说明', async () => {
    images.mockResolvedValue(found([used]))
    removeImage.mockResolvedValue(failed({ kind: 'server', status: 503 }))
    await show()

    await press('删除')
    await press('删除图片', dialog())

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(within(cards()[0]!).getByRole('alert')).toHaveTextContent('没删成，请稍后再试')
  })

  it('删除时登录过期：给登录提示，不写「没删成」', async () => {
    images.mockResolvedValue(found([used]))
    removeImage.mockResolvedValue(failed({ kind: 'login_required' }))
    await show()

    await press('删除')
    await press('删除图片', dialog())

    expect(within(cards()[0]!).getByRole('link', { name: '去登录' })).toBeInTheDocument()
    expect(screen.queryByText('没删成，请稍后再试')).not.toBeInTheDocument()
  })

  const deleted = image(1, { deletedAt: '2026-12-27T02:00:00Z' })

  it('恢复后重新读列表', async () => {
    images.mockResolvedValueOnce(found([deleted]))
    images.mockResolvedValue(found([image(1)]))
    restoreImage.mockResolvedValue(ok)
    await show()

    await press('恢复')

    expect(restoreImage.mock.calls).toEqual([[deleted.id]])
    expect(cards()[0]).toHaveTextContent('示例图 1')
    expect(screen.getByRole('heading', { level: 1 })).toHaveFocus()
  })

  it.each([
    [{ kind: 'refused', code: 'media_gone' }, '这张图片已经找不回'],
    [{ kind: 'network' }, '没恢复成，请稍后再试'],
    // image_busy and image_change_timeout
    [{ kind: 'server', status: 429 }, '没恢复成，请稍后再试'],
    [{ kind: 'too_fast', seconds: 40 }, '操作太快，40 秒后再试'],
  ] as const)('恢复失败：%o', async (failure, message) => {
    images.mockResolvedValue(found([deleted]))
    restoreImage.mockResolvedValue(failed(failure))
    await show()

    await press('恢复')

    expect(within(cards()[0]!).getByRole('alert')).toHaveTextContent(message)
    expect(within(cards()[0]!).getByRole('button', { name: '恢复' })).toBeEnabled()
  })

  it('点「删除」时重新读列表：期间发布的文章也列出来', async () => {
    images.mockResolvedValueOnce(found([image(1)]))
    images.mockResolvedValue(found([image(1, { posts: [use(1, '刚发布的', true)] })]))
    await show()

    await press('删除')

    expect(dialog()).toHaveTextContent('刚发布的（已发布，读者马上看不到这张图）')
  })

  it('重新读列表时按钮点不了；读完焦点回到「删除」再开确认框', async () => {
    images.mockResolvedValueOnce(found([image(1), image(2)]))
    let arrive!: (value: unknown) => void
    images.mockReturnValue(new Promise((resolve) => (arrive = resolve)))
    await show()
    const [button, other] = screen.getAllByRole('button', { name: '删除' })
    button!.focus()

    await press('删除', cards()[0]!)

    expect(button).toBeDisabled()
    expect(other).toBeDisabled()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    // a browser takes the focus off a button that is disabled
    button!.blur()
    await act(async () => arrive(found([image(1), image(2)])))

    expect(button).toHaveFocus()
    expect(dialog()).toBeInTheDocument()
    expect(within(cards()[1]!).getByRole('button', { name: '删除' })).toBeEnabled()
  })

  it.each([
    [{ kind: 'network' }, () => screen.getByRole('alert'), '没删成，请稍后再试'],
    [{ kind: 'login_required' }, () => screen.getByRole('link', { name: '去登录' }), '去登录'],
  ] as const)('重新读列表失败：%o，不给确认框', async (failure, shown, text) => {
    images.mockResolvedValueOnce(found([image(1)]))
    images.mockResolvedValue(failed(failure))
    await show()

    await press('删除')

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(shown()).toHaveTextContent(text)
    expect(cards()).toHaveLength(1)
    expect(removeImage).not.toHaveBeenCalled()
  })

  it.each([
    ['已经删掉', [image(1, { deletedAt: '2026-12-29T02:00:00Z' })], '已删除'],
    ['不在了', [image(2)], '示例图 2'],
  ])('重新读到这张图%s：只显示新列表', async (_, items, text) => {
    images.mockResolvedValueOnce(found([image(1)]))
    images.mockResolvedValue(found(items))
    await show()

    await press('删除')

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(cards()[0]).toHaveTextContent(text)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('页面被后退键带回来时，开着的确认框收起', async () => {
    images.mockResolvedValue(found([image(1)]))
    await show()
    await press('删除')

    await act(async () => {
      window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }))
    })

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })
})

describe('写作页面的英文界面', () => {
  async function showEn() {
    const view = renderIn('en', <ImageLibrary authUrl="https://curryxu.com" />)
    await act(async () => {})
    return view
  }
  const enCards = () =>
    within(screen.getByRole('list', { name: 'Images' }))
      .getAllByRole('listitem')
      .filter((each) => each.parentElement?.getAttribute('aria-label') === 'Images')
  const deletedAt = '2026-12-27T17:00:00Z'
  const used = image(1, { posts: [use(1, '示例：爬山', true), use(2, '', false)] })

  it('写作页面的英文界面 / 图片页：卡片、用量与用在哪里', async () => {
    images.mockResolvedValue(
      found([used, image(2, { alt: '' })], { ...USAGE, totalBytes: 1000, todayCount: 40 }),
    )

    await showEn()

    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Images')
    expect(screen.getByRole('link', { name: 'Back to posts' })).toHaveAttribute('href', '/write')
    expect(screen.getByText('under 1 MB of 2 GB used')).toBeInTheDocument()
    expect(screen.getByText('40 of 50 uploads used today')).toBeInTheDocument()
    const [first, second] = enCards()
    expect(first).toHaveTextContent('Uploaded 2026-12-29 · 1600×1200 · 320 KB')
    expect(first).toHaveTextContent('Used in: “示例：爬山” (published), “Untitled”')
    expect(within(first!).getByRole('button', { name: 'Delete' })).toBeInTheDocument()
    expect(within(second!).getByText('No description')).not.toHaveAttribute('lang')
    expect(second).toHaveTextContent('Not used in any post')
  })

  it('作者写的内容不翻译 / 图片描述与用在哪里的标题标为中文', async () => {
    images.mockResolvedValue(found([used, image(2, { deletedAt })]))

    await showEn()

    expect(screen.getByText('示例图 1')).toHaveAttribute('lang', 'zh-CN')
    expect(screen.getByText('示例图 2')).toHaveAttribute('lang', 'zh-CN')
    expect(screen.getByText('示例：爬山')).toHaveAttribute('lang', 'zh-CN')
    const marked = [...document.querySelectorAll('[lang="zh-CN"]')].map((each) => each.textContent)
    expect(marked).not.toContain('Untitled')
    expect(screen.getByText('Deleted')).not.toHaveAttribute('lang')
  })

  it('写作页面的英文界面 / 图片页：已删除的图片', async () => {
    images.mockResolvedValue(found([image(1, { deletedAt })]))

    await showEn()

    expect(enCards()[0]).toHaveTextContent('Deleted 2026-12-28. Can’t be restored after 2027-01-27')
    expect(screen.getByRole('button', { name: 'Restore' })).toBeInTheDocument()
  })

  it('写作页面的英文界面 / 图片页：删除确认框，标题标为中文', async () => {
    images.mockResolvedValue(found([used]))
    await showEn()

    await press('Delete')

    expect(within(dialog()).getByRole('heading')).toHaveTextContent('Delete this image?')
    expect(dialog()).toHaveTextContent('These posts still use it:')
    expect(
      within(dialog())
        .getAllByRole('listitem')
        .map((each) => each.textContent),
    ).toEqual([
      '示例：爬山 (published; readers will stop seeing this image right away)',
      'Untitled',
    ])
    expect(within(dialog()).getByText('示例：爬山')).toHaveAttribute('lang', 'zh-CN')
    expect(within(dialog()).getByText('Untitled').closest('[lang]')).toBe(document.documentElement)
    expect(dialog()).toHaveTextContent('You can restore it within 30 days.')
    expect(within(dialog()).getByRole('button', { name: 'Cancel' })).toBeInTheDocument()
    expect(within(dialog()).getByRole('button', { name: 'Delete image' })).toBeInTheDocument()
  })

  it('切换语言不影响稿子 / 删除进行中换语言：框不关，两个按钮仍不可点', async () => {
    images.mockResolvedValue(found([used]))
    removeImage.mockReturnValue(new Promise(() => {}))
    const view = renderIn('zh', <ImageLibrary authUrl="https://curryxu.com" />)
    await act(async () => {})
    await press('删除')
    await press('删除图片', dialog())
    const open = dialog()
    const reads = images.mock.calls.length

    view.switchTo('en')

    expect(dialog()).toBe(open)
    expect(within(open).getByRole('heading')).toHaveTextContent('Delete this image?')
    expect(within(open).getByRole('button', { name: 'Cancel' })).toBeDisabled()
    expect(within(open).getByRole('button', { name: 'Delete image' })).toBeDisabled()
    expect(removeImage).toHaveBeenCalledTimes(1)
    expect(images).toHaveBeenCalledTimes(reads)
  })

  it.each([
    [{ kind: 'network' }, 'Delete', 'Couldn’t delete it. Try again later'],
    [{ kind: 'network' }, 'Restore', 'Couldn’t restore it. Try again later'],
    [{ kind: 'refused', code: 'media_gone' }, 'Restore', 'This image can no longer be recovered'],
    [{ kind: 'server', status: 429 }, 'Delete', 'Couldn’t delete it. Try again later'],
    [{ kind: 'too_fast', seconds: 40 }, 'Delete', 'Too many changes at once. Try again in 40 s'],
  ] as const)('服务器原因用界面语言 / 图片页：%o %s', async (failure, action, message) => {
    images.mockResolvedValue(found([image(1, action === 'Restore' ? { deletedAt } : {})]))
    removeImage.mockResolvedValue(failed(failure))
    restoreImage.mockResolvedValue(failed(failure))
    await showEn()

    await press(action)
    if (action === 'Delete') await press('Delete image', dialog())

    expect(within(enCards()[0]!).getByRole('alert')).toHaveTextContent(message)
  })

  it('服务器原因用界面语言 / 已经显示的原因跟着换', async () => {
    images.mockResolvedValue(found([image(1, { deletedAt })]))
    restoreImage.mockResolvedValue(failed({ kind: 'refused', code: 'media_gone' }))
    const view = renderIn('zh', <ImageLibrary authUrl="https://curryxu.com" />)
    await act(async () => {})
    await press('恢复')

    view.switchTo('en')

    expect(screen.getByRole('alert')).toHaveTextContent('This image can no longer be recovered')
    expect(restoreImage).toHaveBeenCalledTimes(1)
  })

  it('写作页面的英文界面 / 空状态与读取失败', async () => {
    images.mockResolvedValueOnce(found([]))
    const view = await showEn()
    expect(screen.getByText('No images yet')).toBeInTheDocument()
    view.unmount()

    images.mockResolvedValueOnce(failed({ kind: 'network' }))
    await showEn()
    expect(screen.getByText('The image list can’t be loaded')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument()
  })

  it('写作页面的英文界面 / 图片页：超过一秒的读取中', () => {
    vi.useFakeTimers()
    images.mockReturnValue(new Promise(() => {}))
    renderIn('en', <ImageLibrary authUrl="https://curryxu.com" />)
    act(() => void vi.advanceTimersByTime(1001))
    expect(screen.getByText('Loading…')).toBeInTheDocument()
  })
})

describe('作者写的内容不翻译：图片页按各自的语言', () => {
  const english = image(1, {
    alt: 'A sample picture',
    altLanguage: 'en',
    posts: [{ ...use(1, 'Sample post', true), language: 'en' }],
  })

  it('作者写的内容不翻译 / 图片页：英文文章的描述与标题是 en，界面文字跟界面', async () => {
    images.mockResolvedValue(found([english]))
    renderIn('zh', <ImageLibrary authUrl="https://curryxu.com" />)
    await act(async () => {})

    expect(screen.getByText('A sample picture')).toHaveAttribute('lang', 'en')
    expect(screen.getByText('Sample post')).toHaveAttribute('lang', 'en')
    expect(screen.getByText(/上传/).closest('[lang]')).toBe(document.documentElement)
    expect(document.documentElement.lang).toBe('zh-CN')
    await press('删除')
    expect(within(dialog()).getByText('Sample post')).toHaveAttribute('lang', 'en')
  })

  it('作者写的内容不翻译 / 图片页：回应没有语言时标 zh-CN', async () => {
    const old: Partial<AdminMediaItem> = image(1, { posts: [use(1, '示例：爬山', true)] })
    delete old.altLanguage
    delete (old.posts![0] as Partial<AdminMediaItem['posts'][number]>).language
    images.mockResolvedValue(found([old as AdminMediaItem]))
    await show()

    expect(screen.getByText('示例图 1')).toHaveAttribute('lang', 'zh-CN')
    expect(screen.getByText('示例：爬山')).toHaveAttribute('lang', 'zh-CN')
  })
})
