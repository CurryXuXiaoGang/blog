/** Proves: blog-admin / 下线任何一篇文章、恢复匿名文章 */
import { act, fireEvent, screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { renderIn } from '@/features/post-authoring/testLang'
import type { AdminFailure } from '@/lib/admin-api'
import type { SitePost } from '@/lib/api-client'
import AllPosts from './AllPosts'

const api = { site: vi.fn(), sitePosts: vi.fn(), takeDown: vi.fn(), restore: vi.fn() }
vi.mock('@/lib/admin-api', () => ({ createAdminApi: () => api }))

const post = (n: number, over: Partial<SitePost> = {}): SitePost => ({
  id: `00000000-0000-4000-8000-00000000000${n}`,
  title: `示例 ${n}`,
  penName: '林一',
  author: 'writer',
  status: 'published',
  publishedAt: '2026-12-31T20:00:00Z',
  publicUrl: `https://blog.curryxu.com/posts/p${n}/`,
  ...over,
})
const ok = <T,>(data: T) => ({ ok: true, data })
const failed = (failure: AdminFailure) => ({ ok: false, failure })
const found = (items: SitePost[], total = items.length) =>
  ok({ items, total, page: 1, pageSize: 10 })

async function show(lang: 'zh' | 'en' = 'zh') {
  const view = renderIn(lang, <AllPosts authUrl="https://curryxu.com" />)
  await act(async () => {})
  return view
}
const rows = () => within(screen.getByRole('list')).getAllByRole('listitem')
const dialog = () => within(screen.getByRole('dialog'))
const click = (element: HTMLElement) => act(async () => fireEvent.click(element))
const rowButton = (n: number, name: string) => within(rows()[n]!).getByRole('button', { name })

beforeEach(() => {
  Object.values(api).forEach((call) => call.mockReset())
  api.site.mockResolvedValue(ok({ pendingPosts: 0 }))
  api.sitePosts.mockResolvedValue(found([]))
  api.takeDown.mockResolvedValue(ok(undefined))
  api.restore.mockResolvedValue(ok(undefined))
  window.history.replaceState(null, '', '/write/admin/posts')
})

describe('全部文章', () => {
  it('全部文章 / 标题、笔名、状态、首次发布日期，以及各自能做什么', async () => {
    api.sitePosts.mockResolvedValue(
      found([
        post(1),
        post(2, { status: 'unpublished', publicUrl: null }),
        post(3, { author: 'anonymous', penName: null, status: 'unpublished', publicUrl: null }),
        post(4, { author: 'owner', penName: null }),
      ]),
    )
    await show()

    const [published, hidden, departed, own] = rows()
    for (const text of ['示例 1', '林一', '已公开', '首次发布 2027-01-01']) {
      expect(published).toHaveTextContent(text)
    }
    expect(within(published!).getByRole('link', { name: '查看' })).toHaveAttribute(
      'href',
      'https://blog.curryxu.com/posts/p1/',
    )
    expect(hidden).toHaveTextContent('已下线')
    expect(within(hidden!).queryByRole('button')).toBeNull()
    expect(within(hidden!).queryByRole('link')).toBeNull()
    expect(departed).toHaveTextContent('已注销的作者')
    expect(within(departed!).getByRole('button', { name: '恢复公开' })).toHaveAccessibleDescription(
      '示例 3',
    )
    expect(own).toHaveTextContent('未署名')
    expect(within(own!).getByRole('button', { name: '下线' })).toBeInTheDocument()
  })

  it('全部文章 / 空、失败与重试', async () => {
    api.sitePosts.mockResolvedValueOnce(failed({ kind: 'network' }))
    await show()
    expect(screen.getByText('读不出来')).toBeInTheDocument()

    await click(screen.getByRole('button', { name: '重试' }))
    expect(screen.getByText('还没有公开过的文章')).toBeInTheDocument()
  })

  it('下线别人的 / 确认框写明后果，原因必填，成功后重新读', async () => {
    api.sitePosts.mockResolvedValue(found([post(1)]))
    await show()
    await click(rowButton(0, '下线'))

    for (const line of [
      '「示例 1」会立即从博客首页和文章地址消失',
      '作者会看到「已下线」「需要修改」和你写的原因',
      '重新提交，由你通过',
      '正在等待审核的修改会一起结束',
    ]) {
      expect(screen.getByRole('dialog')).toHaveTextContent(line)
    }
    await click(dialog().getByRole('button', { name: '下线' }))
    expect(dialog().getByRole('textbox')).toHaveAccessibleDescription('要写原因')
    expect(api.takeDown).not.toHaveBeenCalled()

    fireEvent.change(dialog().getByRole('textbox'), { target: { value: '含他人电话' } })
    await click(dialog().getByRole('button', { name: '下线' }))

    expect(api.takeDown).toHaveBeenCalledWith(post(1).id, '含他人电话')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.body).toHaveTextContent('已下线「示例 1」。')
    expect(api.sitePosts).toHaveBeenCalledTimes(2)
    // 下线会结束等待中的修改，待审核的数字也重新读
    expect(api.site).toHaveBeenCalledTimes(2)
  })

  it.each([
    ['自己的', 'owner', '这是你自己的文章'],
    ['匿名的', 'anonymous', '以后可以在这里恢复公开'],
  ] as const)('下线自己的与已下线的 / %s 不用写原因', async (_name, author, line) => {
    api.sitePosts.mockResolvedValue(found([post(1, { author })]))
    await show()
    await click(rowButton(0, '下线'))

    expect(screen.getByRole('dialog')).toHaveTextContent(line)
    // 标题按中文读，英文界面下也一样
    expect(dialog().getByText('示例 1')).toHaveAttribute('lang', 'zh-CN')
    expect(dialog().queryByRole('textbox')).toBeNull()
    await click(dialog().getByRole('button', { name: '下线' }))
    expect(api.takeDown).toHaveBeenCalledWith(post(1).id, undefined)
  })

  it.each<[string, AdminFailure, string]>([
    ['忙', { kind: 'review_busy' }, '有别的操作正在处理这篇文章'],
    ['作者正在退出', { kind: 'writer_leaving' }, '这位作者正在退出或注销'],
    ['网络', { kind: 'network' }, '没有下线成功'],
  ])('下线 / 失败（%s）时原因还在', async (_name, failure, said) => {
    api.sitePosts.mockResolvedValue(found([post(1)]))
    api.takeDown.mockResolvedValue(failed(failure))
    await show()
    await click(rowButton(0, '下线'))
    fireEvent.change(dialog().getByRole('textbox'), { target: { value: '含他人电话' } })
    await click(dialog().getByRole('button', { name: '下线' }))

    expect(dialog().getByText(said, { exact: false })).toBeInTheDocument()
    expect(dialog().getByRole('textbox')).toHaveValue('含他人电话')
  })

  it('下线 / 登录续不上时，对话框里能去登录，原因还在', async () => {
    api.sitePosts.mockResolvedValue(found([post(1)]))
    api.takeDown.mockResolvedValue(failed({ kind: 'login_required' }))
    await show()
    await click(rowButton(0, '下线'))
    fireEvent.change(dialog().getByRole('textbox'), { target: { value: '含他人电话' } })
    await click(dialog().getByRole('button', { name: '下线' }))

    // 另开标签页登录，这里填的不丢
    expect(dialog().getByRole('link', { name: '去登录' })).toHaveAttribute('target', '_blank')
    expect(dialog().getByRole('textbox')).toHaveValue('含他人电话')
    expect(screen.getAllByText('需要登录')).toHaveLength(1)
  })

  it.each<[AdminFailure, string]>([
    [{ kind: 'not_published' }, '这篇文章已经下线了。'],
    [{ kind: 'not_found' }, '这篇文章已经删掉了。'],
  ])('下线 / 已经是别的样子 %o：照实说，重新读', async (failure, said) => {
    api.sitePosts.mockResolvedValue(found([post(1, { author: 'owner' })]))
    api.takeDown.mockResolvedValue(failed(failure))
    await show()
    await click(rowButton(0, '下线'))
    await click(dialog().getByRole('button', { name: '下线' }))

    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.getByText(said)).toBeInTheDocument()
    expect(api.sitePosts).toHaveBeenCalledTimes(2)
  })

  const departed = post(3, { author: 'anonymous', status: 'unpublished', publicUrl: null })

  it('恢复 / 确认后恢复公开', async () => {
    api.sitePosts.mockResolvedValue(found([departed]))
    await show()
    await click(rowButton(0, '恢复公开'))
    expect(screen.getByRole('dialog')).toHaveTextContent('内容是下线前的版本')
    expect(api.restore).not.toHaveBeenCalled()

    await click(dialog().getByRole('button', { name: '恢复公开' }))
    expect(api.restore).toHaveBeenCalledWith(departed.id)
    expect(document.body).toHaveTextContent('已恢复公开「示例 3」。')
  })

  it.each<[AdminFailure, string]>([
    [{ kind: 'not_restorable' }, '这篇文章现在不能恢复。'],
    [{ kind: 'server', status: 500 }, '没有恢复成功，请重试。'],
  ])('恢复 / 失败 %o', async (failure, said) => {
    api.sitePosts.mockResolvedValue(found([departed]))
    api.restore.mockResolvedValue(failed(failure))
    await show()
    await click(rowButton(0, '恢复公开'))
    await click(dialog().getByRole('button', { name: '恢复公开' }))

    expect(screen.getByRole('alert')).toHaveTextContent(said)
  })

  /** Both clicks arrive before the page has had a chance to disable the button. */
  const clickTwice = (element: HTMLElement) =>
    act(async () => {
      element.click()
      element.click()
    })

  it.each(['writer', 'owner'] as const)('下线 / 连点两次只发一次请求（%s）', async (author) => {
    api.sitePosts.mockResolvedValue(found([post(1, { author })]))
    api.takeDown.mockReturnValue(new Promise(() => {}))
    await show()
    await click(rowButton(0, '下线'))
    const reason = dialog().queryByRole('textbox')
    if (reason) fireEvent.change(reason, { target: { value: '含他人电话' } })
    await clickTwice(dialog().getByRole('button', { name: '下线' }))

    expect(api.takeDown).toHaveBeenCalledTimes(1)
  })

  it('恢复 / 连点两次只发一次请求', async () => {
    api.sitePosts.mockResolvedValue(found([departed]))
    api.restore.mockReturnValue(new Promise(() => {}))
    await show()
    await click(rowButton(0, '恢复公开'))
    await clickTwice(dialog().getByRole('button', { name: '恢复公开' }))

    expect(api.restore).toHaveBeenCalledTimes(1)
  })

  const LATER = [
    [
      'writer_leaving',
      '这位作者正在退出或注销，请稍后再试。',
      'This author is leaving the blog or deleting their account. Try again in a moment.',
    ],
    [
      'review_busy',
      '有别的操作正在处理这篇文章，请稍后再试。',
      'Something else is being done with this post. Try again in a moment.',
    ],
  ] as const

  it.each(LATER)('下线 / 要稍后再试（%s）：原因还在，能再点一次', async (kind, zh, en) => {
    api.sitePosts.mockResolvedValue(found([post(1)]))
    api.takeDown.mockResolvedValue(failed({ kind }))
    const view = await show()
    await click(rowButton(0, '下线'))
    fireEvent.change(dialog().getByRole('textbox'), { target: { value: '含他人电话' } })
    await click(dialog().getByRole('button', { name: '下线' }))

    expect(dialog().getByRole('alert')).toHaveTextContent(zh)
    view.switchTo('en')
    expect(dialog().getByRole('alert')).toHaveTextContent(en)
    expect(dialog().getByRole('textbox')).toHaveValue('含他人电话')
    await click(dialog().getByRole('button', { name: 'Take offline' }))
    expect(api.takeDown).toHaveBeenCalledTimes(2)
  })

  it.each(LATER)('下线不用写原因的 / 要稍后再试（%s）：能再点一次', async (kind, zh, en) => {
    api.sitePosts.mockResolvedValue(found([post(1, { author: 'owner' })]))
    api.takeDown.mockResolvedValue(failed({ kind }))
    const view = await show()
    await click(rowButton(0, '下线'))
    await click(dialog().getByRole('button', { name: '下线' }))

    // 读屏要能听到
    expect(dialog().getByRole('alert')).toHaveTextContent(zh)
    view.switchTo('en')
    expect(dialog().getByRole('alert')).toHaveTextContent(en)
    await click(dialog().getByRole('button', { name: 'Take offline' }))
    expect(api.takeDown).toHaveBeenCalledTimes(2)
  })

  it.each(LATER)('恢复 / 要稍后再试（%s）：两种语言都照实说，能再点一次', async (kind, zh, en) => {
    api.sitePosts.mockResolvedValue(found([departed]))
    api.restore.mockResolvedValue(failed({ kind }))
    const view = await show()
    await click(rowButton(0, '恢复公开'))
    await click(dialog().getByRole('button', { name: '恢复公开' }))

    expect(screen.getByRole('alert')).toHaveTextContent(zh)
    view.switchTo('en')
    expect(screen.getByRole('alert')).toHaveTextContent(en)
    await click(rowButton(0, 'Restore'))
    await click(dialog().getByRole('button', { name: 'Restore' }))
    expect(api.restore).toHaveBeenCalledTimes(2)
  })

  it('全部文章 / 最后一页的最后一篇没有了，重读后停在新的最后一页', async () => {
    window.history.replaceState(null, '', '/write/admin/posts?page=2')
    const page = (items: SitePost[], total: number, number: number) =>
      ok({ items, total, page: number, pageSize: 10 })
    api.sitePosts.mockResolvedValueOnce(page([post(1, { author: 'owner' })], 11, 2))
    api.takeDown.mockResolvedValue(failed({ kind: 'not_found' }))
    await show()
    api.sitePosts
      .mockResolvedValueOnce(page([], 10, 2))
      .mockResolvedValueOnce(page([post(2)], 10, 1))

    await click(rowButton(0, '下线'))
    await click(dialog().getByRole('button', { name: '下线' }))

    expect(api.sitePosts).toHaveBeenLastCalledWith(1)
    expect(rows()[0]).toHaveTextContent('示例 2')
    expect(screen.queryByText('还没有公开过的文章')).toBeNull()
  })

  it('全部文章 / 超过一页时分页，两头的链接带页码', async () => {
    window.history.replaceState(null, '', '/write/admin/posts?page=2')
    api.sitePosts.mockResolvedValue(ok({ items: [post(1)], total: 21, page: 2, pageSize: 10 }))
    await show()

    expect(api.sitePosts).toHaveBeenCalledWith(2)
    for (const [name, page] of [
      ['上一页', 1],
      ['下一页', 3],
    ] as const) {
      expect(screen.getByRole('link', { name })).toHaveAttribute(
        'href',
        `/write/admin/posts?page=${page}`,
      )
    }
  })

  it('全部文章 / 当前一栏有标记，作者写的字是纯文字', async () => {
    api.sitePosts.mockResolvedValue(found([post(1, { title: '<img src=x>' })]))
    const { container } = await show()

    expect(screen.getByRole('link', { name: '全部文章' })).toHaveAttribute('aria-current', 'page')
    expect(rows()[0]).toHaveTextContent('<img src=x>')
    expect(container.querySelector('img')).toBeNull()
  })

  it('全部文章 / 英文界面', async () => {
    api.sitePosts.mockResolvedValue(found([post(1, { author: 'anonymous', penName: null })]))
    await show('en')

    for (const text of ['Former author', 'Public', 'First published 2027-01-01']) {
      expect(rows()[0]).toHaveTextContent(text)
    }
    await click(rowButton(0, 'Take offline'))
    expect(screen.getByRole('dialog')).toHaveTextContent('Take this post offline?')
  })
})
