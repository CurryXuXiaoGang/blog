/** Proves: blog-admin / 停掉与恢复写作、后台的栏目 */
import { act, fireEvent, screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { renderIn } from '@/features/post-authoring/testLang'
import type { AdminFailure } from '@/lib/admin-api'
import type { SiteWriter } from '@/lib/api-client'
import Writers from './Writers'

const api = { site: vi.fn(), writers: vi.fn(), stopWriter: vi.fn(), resumeWriter: vi.fn() }
vi.mock('@/lib/admin-api', () => ({ createAdminApi: () => api }))

const ID = '00000000-0000-4000-8000-000000000001'
const STOPPED_AT = '2027-01-05T06:03:22Z'
const writer = (over: Partial<SiteWriter> = {}): SiteWriter => ({
  profileId: ID,
  name: '林一',
  handle: 'linyi',
  since: '2026-12-31T20:00:00Z',
  posts: 2,
  stoppedAt: null,
  ...over,
})
const ok = <T,>(data: T) => ({ ok: true, data })
const failed = (failure: AdminFailure) => ({ ok: false, failure })
const found = (
  items: SiteWriter[],
  { left = [] as string[], total = items.length, page = 1 } = {},
) =>
  ok({
    items,
    left: left.map((stoppedAt) => ({ stoppedAt })),
    total,
    limit: 200,
    page,
    pageSize: 10,
  })

async function show(lang: 'zh' | 'en' = 'zh') {
  const view = renderIn(lang, <Writers authUrl="https://curryxu.com" />)
  await act(async () => {})
  return view
}
const list = (name = '作者') => within(screen.getByRole('list', { name }))
const rows = (name?: string) => list(name).getAllByRole('listitem')
const dialog = () => within(screen.getByRole('dialog'))
const click = (element: HTMLElement) => act(async () => fireEvent.click(element))
const press = (name: string) => click(screen.getByRole('button', { name }))
const answer = (name: string) => click(dialog().getByRole('button', { name }))

beforeEach(() => {
  Object.values(api).forEach((call) => call.mockReset())
  api.site.mockResolvedValue(ok({ pendingPosts: 0 }))
  api.writers.mockResolvedValue(found([writer()]))
  api.stopWriter.mockResolvedValue(ok({ stoppedAt: STOPPED_AT }))
  api.resumeWriter.mockResolvedValue(ok(undefined))
  window.history.replaceState(null, '', '/write/admin/authors')
})

describe('停掉与恢复写作', () => {
  it('停掉与恢复写作 / 列表内容与分页：笔名、地址、开始日期、篇数、状态、人数', async () => {
    api.writers.mockResolvedValue(found([writer()], { total: 11 }))
    await show()

    for (const text of ['林一', 'linyi', '开始于 2027-01-01', '已公开 2 篇', '在写']) {
      expect(rows()[0]).toHaveTextContent(text)
    }
    expect(screen.getByText('现在 11 人，上限 200')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /下一页/ })).toHaveAttribute(
      'href',
      '/write/admin/authors?page=2',
    )
    expect(screen.getByRole('link', { name: '作者' })).toHaveAttribute('aria-current', 'page')
  })

  it('停掉与恢复写作 / 读地址里的那一页', async () => {
    window.history.replaceState(null, '', '/write/admin/authors?page=2')
    await show()

    expect(api.writers).toHaveBeenCalledWith(2)
  })

  it('停掉与恢复写作 / 没有资料的：未署名，没有停写按钮', async () => {
    api.writers.mockResolvedValue(found([writer({ profileId: null, name: null, handle: null })]))
    await show()

    expect(rows()[0]).toHaveTextContent('未署名')
    expect(within(rows()[0]!).queryByRole('button')).toBeNull()
  })

  it('停掉与恢复写作 / 停掉：确认框写明后果，停掉后重新读', async () => {
    await show()
    await press('停写')

    for (const line of [
      '「林一」马上不能写作',
      '不能保存、提交和上传',
      '已公开的文章不变',
      '已提交、在等审核的文章仍在「待审核」里',
    ]) {
      expect(screen.getByRole('dialog')).toHaveTextContent(line)
    }
    expect(api.stopWriter).not.toHaveBeenCalled()
    api.writers.mockResolvedValue(found([writer({ stoppedAt: STOPPED_AT })]))
    await answer('停写')

    expect(api.stopWriter).toHaveBeenCalledWith(ID)
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.body).toHaveTextContent('已停掉「林一」的写作。')
    expect(rows()[0]).toHaveTextContent('已停写')
    expect(rows()[0]).toHaveTextContent('停写于 2027-01-05 14:03:22')
    expect(within(rows()[0]!).getByRole('button', { name: '恢复' })).toHaveAccessibleDescription(
      '林一',
    )
  })

  it('停掉与恢复写作 / 恢复：确认后按停写时间恢复', async () => {
    api.writers.mockResolvedValue(found([writer({ stoppedAt: STOPPED_AT })]))
    await show()
    await press('恢复')
    expect(screen.getByRole('dialog')).toHaveTextContent('「林一」可以接着写')
    await answer('恢复')

    expect(api.resumeWriter).toHaveBeenCalledWith(STOPPED_AT)
    expect(document.body).toHaveTextContent('已恢复「林一」的写作。')
    expect(api.writers).toHaveBeenCalledTimes(2)
  })

  it('停掉与恢复写作 / 停写后退出的人：只有时间和「恢复」', async () => {
    api.writers.mockResolvedValue(found([], { left: [STOPPED_AT] }))
    await show()

    const [row] = rows('停写后退出的')
    expect(row!.textContent).toBe('停写于 2027-01-05 14:03:22恢复')
    await click(within(row!).getByRole('button', { name: '恢复' }))
    api.writers.mockResolvedValue(found([]))
    await answer('恢复')

    expect(api.resumeWriter).toHaveBeenCalledWith(STOPPED_AT)
    expect(screen.queryByRole('list', { name: '停写后退出的' })).toBeNull()
    expect(document.body).toHaveTextContent('已恢复。')
  })

  it.each<[string, '停写' | '恢复', AdminFailure, string]>([
    ['忙', '停写', { kind: 'writer_leaving' }, '这位作者正在退出或注销，请稍后再试。'],
    [
      '作者有操作没做完',
      '停写',
      { kind: 'writer_busy' },
      '还没有停掉：这位作者有操作没做完，请稍后再试。',
    ],
    // 不知道在等什么时不猜，只说没办成
    ['停写时别的忙', '停写', { kind: 'review_busy' }, '没有停掉，请重试。'],
    ['恢复时别的忙', '恢复', { kind: 'review_busy' }, '没有恢复成功，请重试。'],
    ['不在名单里', '停写', { kind: 'not_found' }, '这位作者已经不在名单里了。'],
    ['已经恢复过', '恢复', { kind: 'not_found' }, '已经恢复过了。'],
    ['停写出错', '停写', { kind: 'network' }, '没有停掉，请重试。'],
    ['恢复出错', '恢复', { kind: 'server', status: 500 }, '没有恢复成功，请重试。'],
  ])('停掉与恢复写作 / 忙与已经恢复过：%s', async (_name, action, failure, said) => {
    api.writers.mockResolvedValue(
      found([writer(action === '恢复' ? { stoppedAt: STOPPED_AT } : {})]),
    )
    api[action === '停写' ? 'stopWriter' : 'resumeWriter'].mockResolvedValue(failed(failure))
    await show()
    await press(action)
    await answer(action)

    expect(screen.getByRole('alert')).toHaveTextContent(said)
    expect(screen.getByRole('alert')).toHaveFocus()
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(rows()).toHaveLength(1)
    // 没停掉就还是原来的状态，按钮能再点
    if (failure.kind !== 'not_found') {
      expect(screen.getByRole('button', { name: action })).toBeEnabled()
    }
    // 已经变了的要重读，没办成的不用
    expect(api.writers).toHaveBeenCalledTimes(failure.kind === 'not_found' ? 2 : 1)
  })

  it('停掉与恢复写作 / 登录过期：提示登录', async () => {
    api.stopWriter.mockResolvedValue(failed({ kind: 'login_required' }))
    await show()
    await press('停写')
    await answer('停写')

    expect(screen.getByRole('link', { name: /登录/ })).toBeInTheDocument()
    expect(rows()).toHaveLength(1)
  })

  it('停掉与恢复写作 / 连按两次只发一次', async () => {
    api.stopWriter.mockReturnValue(new Promise(() => {}))
    await show()
    await press('停写')
    const confirm = dialog().getByRole('button', { name: '停写' })
    await click(confirm)
    await click(confirm)

    expect(api.stopWriter).toHaveBeenCalledTimes(1)
  })

  it('停掉与恢复写作 / 还没有作者与读取失败', async () => {
    api.writers.mockResolvedValueOnce(failed({ kind: 'network' }))
    await show()
    expect(screen.getByText('读不出来')).toBeInTheDocument()

    api.writers.mockResolvedValue(found([]))
    await press('重试')

    expect(screen.getByText('现在 0 人，上限 200')).toBeInTheDocument()
    expect(screen.getByText('还没有别的作者')).toBeInTheDocument()
  })
})
