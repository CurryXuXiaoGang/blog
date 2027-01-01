import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AdminFailure } from '@/lib/admin-api'
import type { AdminPostSummary } from '@/lib/api-client'
import { backupsOf, setBackupScope, writeBackup as store, type Backup } from './backup'
import { zh } from './messages'
import PostTable from './PostTable'
import { renderIn } from './testLang'

/** A copy as another page keeps it. */
const writeBackup = (id: string, data: Backup, copy = 'other') => store({ id, copy, data })
/** The one copy there is, or the last changed. */
const readBackup = (id: string) => backupsOf(id)[0]?.data ?? null
/** The keys that hold backups; what else the pages remember is not counted. */
const backupKeys = () =>
  Object.keys(localStorage).filter((key) => key.startsWith('cx-write:backup'))

const list = vi.fn()
const me = vi.fn()
const quota = vi.fn()
const profile = vi.fn()

vi.mock('@/lib/admin-api', () => ({ createAdminApi: () => ({ list, me, quota, profile }) }))

function post(n: number, over: Partial<AdminPostSummary> = {}): AdminPostSummary {
  return {
    id: `00000000-0000-4000-8000-00000000000${n}`,
    title: `示例 ${n}`,
    summary: '',
    slug: '',
    tags: [],
    status: 'draft',
    language: 'zh',
    version: 1,
    hasUnpublishedChanges: false,
    publicSlug: null,
    publicUrl: null,
    createdAt: '2026-12-20T00:00:00Z',
    publishedAt: null,
    publicUpdatedAt: null,
    savedAt: '2026-12-27T13:30:00Z',
    review: null,
    ...over,
  }
}

const found = (items: AdminPostSummary[], total = items.length, page = 1) => ({
  ok: true,
  data: { items, total, page, pageSize: 10 },
})
const failed = (failure: AdminFailure) => ({ ok: false, failure })

const account = (backupScope: string | null) => ({
  ok: true,
  data: { isOwner: backupScope === null, backupScope },
})

/** The answer to the question that is open. */
const answer = (name: string) =>
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name }))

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
  localStorage.clear()
  setBackupScope(null)
  me.mockReset().mockResolvedValue(account(null))
  quota.mockReset().mockResolvedValue(failed({ kind: 'network' }))
  profile.mockReset().mockResolvedValue({ ok: false, failure: { kind: 'profiles_off' } })
  window.history.replaceState(null, '', '/write')
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
})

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
    expect(screen.getByRole('link', { name: '图片' })).toHaveAttribute('href', '/write/images')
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

describe('文章管理列表：审核状态', () => {
  const at = '2026-12-27T13:30:00Z'
  const pending = { state: 'pending', submittedAt: at, reason: null } as const
  const returned = {
    state: 'returned',
    submittedAt: at,
    reason: '请注明出处\n<b>第二行</b>',
  } as const
  const online = {
    status: 'published',
    hasUnpublishedChanges: true,
    publishedAt: '2026-12-19T17:00:00Z',
  } as const
  const posts = [
    post(1, { review: pending }),
    post(2, { review: returned }),
    post(3, { ...online, review: pending }),
    post(4, { ...online, review: returned }),
    post(5, { status: 'unpublished', review: pending }),
  ]

  it('文章管理列表 / 审核状态：等待审核、需要修改加原因、已发布加修改的状态', async () => {
    list.mockResolvedValue(found(posts))

    await show()

    expect(rows().map((row) => row.textContent)).toEqual([
      '示例 1等待审核上次保存 2026-12-27 21:30查看',
      '示例 2需要修改上次保存 2026-12-27 21:30请注明出处\n<b>第二行</b>继续写',
      '示例 3已发布修改等待审核发布于 2026-12-20查看',
      '示例 4已发布修改需要再改发布于 2026-12-20请注明出处\n<b>第二行</b>编辑',
      '示例 5已下线等待审核读者看不到查看',
    ])
    expect(within(rows()[1]!).getByText(/请注明出处/)).not.toHaveAttribute('lang')
  })

  it('文章管理列表 / 审核状态：英文界面', async () => {
    list.mockResolvedValue(found(posts))

    renderIn('en', <PostTable authUrl="https://curryxu.com" />)
    await act(async () => {})

    for (const [n, badge] of [
      'Waiting for review',
      'Changes needed',
      'Changes waiting for review',
      'Changes need more work',
      'Waiting for review',
    ].entries()) {
      expect(within(rows()[n]!).getByText(badge)).toBeInTheDocument()
    }
    expect(screen.getAllByRole('link', { name: 'View' })).toHaveLength(3)
    expect(screen.getByRole('link', { name: 'Keep writing' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Edit' })).toBeInTheDocument()
  })
})

describe('给其他作者的话也用在列表上', () => {
  const extra = { newPostForWriters: '作者的「写新文章」', editForWriters: '作者的「编辑」' }
  beforeEach(() => void Object.assign(zh, extra))
  afterEach(() => {
    for (const key of Object.keys(extra)) Reflect.deleteProperty(zh, key)
  })

  it.each([
    ['其他作者', account('a'), Object.values(extra)],
    ['站长', account(null), ['写新文章', '编辑']],
  ])('文章管理列表 / 以后加了给其他作者的话：%s看到自己那一句', async (_, who, names) => {
    me.mockResolvedValue(who)
    list.mockResolvedValue(
      found([post(1, { status: 'published', publishedAt: '2026-12-20T00:00:00Z' })]),
    )
    await show()

    for (const name of names) expect(screen.getByRole('link', { name })).toBeInTheDocument()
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

describe('从列表找回本机内容', () => {
  const backup = (over: Partial<Backup> = {}): Backup => ({
    title: '路上写的',
    summary: '',
    slug: '',
    bodyMarkdown: '正文',
    baseVersion: 3,
    changedAt: '2026-12-27T14:05:00.000Z',
    ...over,
  })
  const block = () => screen.queryByRole('region', { name: '这台设备上没保存的内容' })

  it('从列表找回本机内容 / 列表上方列出标题与时间，没建过的链接带标记', async () => {
    writeBackup(post(1).id, backup())
    writeBackup(
      post(2).id,
      backup({ title: ' ', baseVersion: null, changedAt: '2026-12-27T13:00:00.000Z' }),
    )
    list.mockResolvedValue(found([post(3)]))
    await show()

    const [known, unknown] = within(block()!).getAllByRole('listitem')
    expect(known).toHaveTextContent('路上写的')
    expect(known).toHaveTextContent('2026-12-27 22:05')
    expect(within(known!).getByRole('link')).toHaveAttribute(
      'href',
      `/write/edit?id=${post(1).id}&copy=other`,
    )
    expect(within(known!).getByRole('link')).toHaveAccessibleDescription('路上写的')
    expect(unknown).toHaveTextContent('无标题')
    expect(within(unknown!).getByRole('link')).toHaveAttribute(
      'href',
      `/write/edit?id=${post(2).id}&new=1&copy=other`,
    )
    expect(rows()[2]).toHaveTextContent('示例 3')
  })

  it('从列表找回本机内容 / 可以丢弃，丢完就不显示这一块', async () => {
    writeBackup(post(1).id, backup())
    writeBackup(post(2).id, backup({ title: '另一篇' }))
    list.mockResolvedValue(found([]))
    await show()
    // Above the list, also when that is only a sentence.
    expect(
      screen.getByText('还没有文章').compareDocumentPosition(block()!) &
        Node.DOCUMENT_POSITION_PRECEDING,
    ).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: '丢弃', description: '路上写的' }))
    answer('丢弃')
    expect(readBackup(post(1).id)).toBeNull()
    expect(block()).toHaveTextContent('另一篇')
    expect(block()).not.toHaveTextContent('路上写的')
    fireEvent.click(screen.getByRole('button', { name: '丢弃' }))
    answer('丢弃')

    expect(block()).toBeNull()
    expect(screen.getByText('还没有文章')).toBeInTheDocument()
  })

  it('两个标签页编辑同一篇 / 同一篇的两份都列出，丢弃一份留着另一份', async () => {
    writeBackup(post(1).id, backup({ title: '第一页写的' }))
    writeBackup(
      post(1).id,
      backup({ title: '第二页写的', changedAt: '2026-12-27T14:10:00.000Z' }),
      'second',
    )
    list.mockResolvedValue(found([]))
    await show()

    const items = within(block()!).getAllByRole('listitem')
    expect(items).toHaveLength(2)
    expect(items[0]).toHaveTextContent('第二页写的最后改动 2026-12-27 22:10')
    expect(items[1]).toHaveTextContent('第一页写的最后改动 2026-12-27 22:05')
    for (const [index, title] of ['第二页写的', '第一页写的'].entries()) {
      const link = within(items[index]!).getByRole('link')
      const copy = ['second', 'other'][index]
      expect(link).toHaveAttribute('href', `/write/edit?id=${post(1).id}&copy=${copy}`)
      expect(link).toHaveAccessibleDescription(title)
    }

    fireEvent.click(screen.getByRole('button', { name: '丢弃', description: '第二页写的' }))
    answer('丢弃')
    expect(block()).not.toHaveTextContent('第二页写的')
    expect(block()).toHaveTextContent('第一页写的')
    expect(backupKeys().length).toBe(1)
  })

  it('丢弃前先核对 / 已不是显示的那份：不删，改为显示现在的', async () => {
    writeBackup(post(1).id, backup())
    list.mockResolvedValue(found([]))
    await show()
    const newer = backup({ title: '又写了', changedAt: '2026-12-27T15:00:00.000Z' })
    writeBackup(post(1).id, newer)
    fireEvent.click(screen.getByRole('button', { name: '丢弃' }))
    answer('丢弃')

    expect(readBackup(post(1).id)).toEqual(newer)
    expect(block()).toHaveTextContent('又写了最后改动 2026-12-27 23:00')
    fireEvent.click(screen.getByRole('button', { name: '丢弃' }))
    answer('丢弃')
    expect(block()).toBeNull()
  })

  it('丢弃前确认 / 列表：写明是哪一份，点「先不丢弃」什么都不变', async () => {
    writeBackup(post(1).id, backup())
    writeBackup(post(2).id, backup({ title: ' ' }))
    list.mockResolvedValue(found([]))
    await show()
    fireEvent.click(screen.getByRole('button', { name: '丢弃', description: '无标题' }))
    expect(screen.getByRole('dialog', { name: '丢弃没保存的内容？' })).toHaveTextContent(
      '“无标题”丢弃后找不回来。',
    )
    answer('先不丢弃')

    expect(screen.queryByRole('dialog')).toBeNull()
    expect(backupKeys().length).toBe(2)
    expect(within(block()!).getAllByRole('listitem')).toHaveLength(2)
  })

  it('从列表找回本机内容 / 没有备份时不显示这一块', async () => {
    list.mockResolvedValue(found([post(1)]))
    await show()

    expect(block()).toBeNull()
  })

  it.each<AdminFailure>([
    { kind: 'login_required' },
    { kind: 'mfa_required' },
    { kind: 'not_author' },
    { kind: 'still_unauthenticated' },
    { kind: 'auth_unavailable' },
    { kind: 'network' },
  ])('未登录 / 列表得 $kind：不读也不显示备份', async (failure) => {
    writeBackup(post(1).id, backup())
    const read = vi.spyOn(Storage.prototype, 'getItem')
    list.mockResolvedValue(failed(failure))
    const { container } = await show()

    expect(container).not.toHaveTextContent('路上写的')
    expect(read).not.toHaveBeenCalled()
  })
})

describe('按钮消失后焦点在标题上', () => {
  const heading = () => screen.getByRole('heading', { level: 1 })
  const press = (name: string) => {
    screen.getByRole('button', { name }).focus()
    fireEvent.click(screen.getByRole('button', { name }))
  }

  it.each<AdminFailure>([{ kind: 'network' }, { kind: 'auth_unavailable' }])(
    '按钮消失后焦点在标题上 / 列表重试：$kind',
    async (failure) => {
      list.mockResolvedValueOnce(failed(failure)).mockResolvedValue(found([post(1)]))
      await show()

      press('重试')
      await act(async () => {})

      expect(rows()).toHaveLength(1)
      expect(heading()).toHaveFocus()
      expect(heading()).toHaveAttribute('tabindex', '-1')
    },
  )

  it('按钮消失后焦点在标题上 / 列表里的丢弃', async () => {
    list.mockResolvedValue(found([]))
    writeBackup(post(1).id, {
      title: '没保存的',
      summary: '',
      slug: '',
      bodyMarkdown: '',
      baseVersion: 1,
      changedAt: '2026-12-27T13:00:00Z',
    })
    await show()

    press('丢弃')
    answer('丢弃')

    expect(screen.queryByText('没保存的')).toBeNull()
    expect(heading()).toHaveFocus()
  })

  it('按钮消失后焦点在标题上 / 浏览器后退回来时不动焦点', async () => {
    list.mockResolvedValue(found([post(1)]))
    await show()

    fireEvent(window, Object.assign(new Event('pageshow'), { persisted: true }))
    await act(async () => {})

    expect(document.body).toHaveFocus()
  })
})

describe('写作页面的英文界面', () => {
  /** Renders the list in English and lets the answer arrive. */
  async function showEnglish() {
    const view = renderIn('en', <PostTable authUrl="https://curryxu.com" />)
    await act(async () => {})
    return view
  }

  it('写作页面的英文界面 / 列表与编辑页：列表的标题、状态、时间与链接', async () => {
    writeBackup(post(1).id, {
      title: '',
      summary: '',
      slug: '',
      bodyMarkdown: '',
      baseVersion: 1,
      changedAt: '2026-12-27T14:05:00.000Z',
    })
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

    const { container } = await showEnglish()

    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Write')
    expect(screen.getByRole('link', { name: 'Images' })).toHaveAttribute('href', '/write/images')
    expect(screen.getByRole('link', { name: 'New post' })).toHaveAttribute('href', '/write/edit')
    const backups = screen.getByRole('region', { name: 'Unsaved work on this device' })
    expect(backups).toHaveTextContent('UntitledLast changed 2026-12-27 22:05')
    expect(within(backups).getByRole('link', { name: 'Keep writing' })).toBeInTheDocument()
    expect(within(backups).getByRole('button', { name: 'Discard' })).toBeInTheDocument()
    const [, draft, published, unpublished] = rows()
    expect(draft).toHaveTextContent('DraftLast saved 2026-12-27 21:30')
    expect(published).toHaveTextContent('PublishedUnpublished changesPublished 2026-12-20')
    expect(unpublished).toHaveTextContent('UnpublishedHidden from readers')
    expect(within(draft!).getByRole('link', { name: 'Keep writing' })).toBeInTheDocument()
    expect(within(published!).getByRole('link', { name: 'Edit' })).toBeInTheDocument()
    // Only what the author wrote may still be Chinese.
    const chrome = container.cloneNode(true) as HTMLElement
    chrome.querySelectorAll('[lang="zh-CN"]').forEach((node) => node.remove())
    expect(chrome.textContent).not.toMatch(/[\u3000-\u303f\u4e00-\u9fff\uff00-\uffef]/)
  })

  it('作者写的内容不翻译 / 没有标题：Untitled 是界面的字，写过的标题标 zh-CN', async () => {
    const data = {
      summary: '',
      slug: '',
      bodyMarkdown: '',
      baseVersion: 1,
      changedAt: '2026-12-27T14:05:00.000Z',
    }
    writeBackup(post(3).id, { ...data, title: '路上写的' })
    writeBackup(post(4).id, { ...data, title: ' ', changedAt: '2026-12-27T13:00:00.000Z' })
    list.mockResolvedValue(found([post(1), post(2, { title: ' ' })]))

    await showEnglish()

    expect(screen.getByText('示例 1')).toHaveAttribute('lang', 'zh-CN')
    expect(screen.getByText('路上写的')).toHaveAttribute('lang', 'zh-CN')
    const untitled = screen.getAllByText('Untitled')
    expect(untitled).toHaveLength(2)
    for (const node of untitled) expect(node.closest('[lang="zh-CN"]')).toBeNull()
    for (const node of untitled) expect(node.closest('[lang]')).toHaveAttribute('lang', 'en')
  })

  it('写作页面的英文界面 / 空状态与读取失败：没有文章', async () => {
    list.mockResolvedValue(found([]))

    await showEnglish()

    expect(screen.getByText('No posts yet')).toBeInTheDocument()
  })

  it('写作页面的英文界面 / 空状态与读取失败：读不到列表', async () => {
    list.mockResolvedValue(failed({ kind: 'network' }))

    await showEnglish()

    expect(screen.getByText('The post list can’t be loaded')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument()
  })

  it('写作页面的英文界面 / 空状态与读取失败：正在读取', () => {
    vi.useFakeTimers()
    list.mockReturnValue(new Promise(() => {}))
    renderIn('en', <PostTable authUrl="https://curryxu.com" />)

    act(() => {
      vi.advanceTimersByTime(1001)
    })

    expect(screen.getByText('Loading…')).toBeInTheDocument()
  })

  it.each([
    ['login_required', 'Sign-in required'],
    ['not_author', 'This account can’t write posts'],
  ] as const)('写作页面的英文界面 / 没有权限：%s', async (kind, text) => {
    list.mockResolvedValue(failed({ kind }))

    await showEnglish()

    expect(screen.getByText(text)).toBeInTheDocument()
    expect(screen.queryByRole('list')).toBeNull()
  })

  it('切换语言不影响稿子 / 列表换语言只换字，不重新读取', async () => {
    list.mockResolvedValue(found([post(1)]))
    const view = await showEnglish()
    const [row] = rows()

    view.switchTo('zh')

    expect(rows()[0]).toBe(row)
    expect(row).toHaveTextContent('草稿上次保存 2026-12-27 21:30')
    expect(list).toHaveBeenCalledTimes(1)
  })
})

describe('作者写的内容不翻译：列表与本机备份按各自的语言', () => {
  const data = {
    summary: '',
    slug: '',
    bodyMarkdown: '',
    baseVersion: 1,
    changedAt: '2026-12-27T14:05:00.000Z',
  }

  it('作者写的内容不翻译 / 列表、本机备份与丢弃确认框里的标题', async () => {
    writeBackup(post(3).id, { ...data, title: 'Kept here', language: 'en' })
    writeBackup(post(4).id, { ...data, title: '路上写的', changedAt: '2026-12-27T13:00:00.000Z' })
    const unreported: Partial<AdminPostSummary> = post(5)
    delete unreported.language
    list.mockResolvedValue(
      found([
        post(1),
        post(2, { title: 'Sample', language: 'en' }),
        unreported as AdminPostSummary,
      ]),
    )

    await show()

    expect(screen.getByText('示例 1')).toHaveAttribute('lang', 'zh-CN')
    expect(screen.getByText('Sample')).toHaveAttribute('lang', 'en')
    expect(screen.getByText('示例 5')).toHaveAttribute('lang', 'zh-CN')
    expect(screen.getByText('Kept here')).toHaveAttribute('lang', 'en')
    expect(screen.getByText('路上写的')).toHaveAttribute('lang', 'zh-CN')
    fireEvent.click(screen.getAllByRole('button', { name: '丢弃' })[0]!)
    expect(within(screen.getByRole('dialog')).getByText('Kept here')).toHaveAttribute('lang', 'en')
  })
})

describe('本机备份按账号分开', () => {
  /** A backup the account `a` left in this browser. */
  function leftByA() {
    setBackupScope('a')
    writeBackup(post(1).id, {
      title: '甲没保存的',
      summary: '',
      slug: '',
      bodyMarkdown: '',
      baseVersion: null,
      changedAt: '2026-12-27T13:30:00Z',
    })
    setBackupScope(null)
  }

  it.each([
    ['b', false],
    ['a', true],
  ])('本机备份按账号分开 同一台浏览器换账号：%s', async (scope, shown) => {
    leftByA()
    list.mockResolvedValue(found([]))
    me.mockResolvedValue(account(scope))

    await show()

    expect(screen.queryByText('甲没保存的') !== null).toBe(shown)
  })

  it('本机备份按账号分开 记住的是甲、问账号超时而列表成功：不显示任何备份', async () => {
    leftByA()
    localStorage.setItem('cx-write:scope', 'a')
    list.mockResolvedValue(found([post(1)]))
    me.mockResolvedValue(failed({ kind: 'network' }))

    await show()

    expect(rows()).toHaveLength(1)
    expect(screen.queryByText('甲没保存的')).toBeNull()
    expect(screen.queryByText('这台设备上没保存的内容')).toBeNull()
  })

  it('本机备份按账号分开 账号还没问到：列表照常显示，问到后才列备份', async () => {
    leftByA()
    list.mockResolvedValue(found([post(1)]))
    let answer!: (value: unknown) => void
    me.mockReturnValue(new Promise((resolve) => (answer = resolve)))

    await show()
    expect(rows()).toHaveLength(1)
    expect(screen.queryByText('甲没保存的')).toBeNull()
    await act(async () => answer(account('a')))

    expect(screen.getByText('甲没保存的')).toBeInTheDocument()
  })

  it('本机备份按账号分开 重新读取时先清掉上一个账号的备份', async () => {
    leftByA()
    list.mockResolvedValue(found([post(1)]))
    me.mockResolvedValue(account('a'))
    await show()
    expect(screen.getByText('甲没保存的')).toBeInTheDocument()

    me.mockReturnValue(new Promise(() => {}))
    await act(async () => {
      window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }))
    })

    expect(screen.getByText('示例 1')).toBeInTheDocument()
    expect(screen.queryByText('甲没保存的')).toBeNull()
  })
})

describe('写作页显示我的额度', () => {
  const card = () => screen.queryByRole('region', { name: '我的额度' })

  it('写作页显示我的额度 / 显示与提示：受邀作者的页面有额度卡', async () => {
    list.mockResolvedValue(found([post(1)]))
    me.mockResolvedValue(account('a'))

    await show()

    expect(card()).toBeInTheDocument()
  })

  it.each([
    ['站长', account(null)],
    ['问账号失败', failed({ kind: 'network' })],
    ['旧接口没有账号地址', failed({ kind: 'not_found' })],
  ])('写作页显示我的额度 / %s：不请求也不显示额度', async (_, answered) => {
    list.mockResolvedValue(found([post(1)]))
    me.mockResolvedValue(answered)

    await show()

    expect(card()).toBeNull()
    expect(quota).not.toHaveBeenCalled()
  })

  it('写作页显示我的额度 / 额度读取失败：文章列表照常', async () => {
    list.mockResolvedValue(found([post(1)]))
    me.mockResolvedValue(account('a'))

    await show()

    expect(card()).toHaveTextContent('额度暂时读不出来')
    expect(screen.getByText('示例 1')).toBeInTheDocument()
    expect(newLink()).toBeInTheDocument()
  })
})

describe('维护自己的资料', () => {
  const entry = () => screen.queryByRole('link', { name: '我的主页' })

  it('维护自己的资料 / 写作页有「我的主页」入口', async () => {
    list.mockResolvedValue(found([]))
    profile.mockResolvedValue({ ok: true, data: { handle: 'curry', name: 'curry', bio: '' } })

    await show()

    expect(entry()).toHaveAttribute('href', '/write/profile')
  })

  it.each<AdminFailure>([
    { kind: 'profiles_off' },
    { kind: 'profile_missing' },
    { kind: 'network' },
  ])('维护自己的资料 / 没读到资料（$kind）：没有入口', async (failure) => {
    list.mockResolvedValue(found([]))
    profile.mockResolvedValue(failed(failure))

    await show()

    expect(profile).toHaveBeenCalled()
    expect(entry()).toBeNull()
  })

  it('维护自己的资料 / 列表因身份被拒时不再读资料', async () => {
    list.mockResolvedValue(failed({ kind: 'not_author' }))

    await show()

    expect(profile).not.toHaveBeenCalled()
  })
})

describe('导出与退出写作的入口', () => {
  const entry = (name: string) => screen.queryByRole('link', { name })

  it('退出写作__受邀作者的入口是「导出或退出写作」', async () => {
    list.mockResolvedValue(found([]))
    me.mockResolvedValue(account('a1'))

    await show()

    expect(entry('导出或退出写作')).toHaveAttribute('href', '/write/data')
    expect(entry('导出')).toBeNull()
  })

  it('导出自己的内容__站长的入口是「导出」', async () => {
    list.mockResolvedValue(found([]))

    await show()

    expect(entry('导出')).toHaveAttribute('href', '/write/data')
    expect(entry('导出或退出写作')).toBeNull()
  })

  it('导出自己的内容__me() 不成功时没有入口', async () => {
    list.mockResolvedValue(found([]))
    me.mockResolvedValue(failed({ kind: 'network' }))

    await show()

    expect(entry('导出')).toBeNull()
    expect(entry('导出或退出写作')).toBeNull()
  })

  it('退出写作__入口的英文', async () => {
    list.mockResolvedValue(found([]))
    me.mockResolvedValue(account('a1'))

    renderIn('en', <PostTable authUrl="https://curryxu.com" />)
    await act(async () => {})

    expect(entry('Export or leave')).toHaveAttribute('href', '/write/data')
  })
})

describe('从写作页进后台', () => {
  const entry = <a href="/write/admin">后台入口</a>

  it.each([
    ['站长', null, 1],
    ['别人', 'writer-1', 0],
  ])('站长与别人 / %s', async (_who, scope, links) => {
    list.mockResolvedValue(found([]))
    me.mockResolvedValue(account(scope))
    profile.mockResolvedValue(failed({ kind: 'profiles_off' }))
    quota.mockResolvedValue(failed({ kind: 'not_found' }))
    await act(async () => {
      renderIn('zh', <PostTable authUrl="https://curryxu.com" ownerEntry={entry} />)
    })

    expect(screen.queryAllByRole('link', { name: '后台入口' })).toHaveLength(links)
  })
})
