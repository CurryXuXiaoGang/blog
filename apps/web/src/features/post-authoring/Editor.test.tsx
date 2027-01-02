import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AdminFailure, AdminPost, PostFields } from '@/lib/admin-api'
import { backupsOf, setBackupScope, writeBackup as store, type Backup } from './backup'
import Editor from './Editor'
// Compiled with this file, not during the first test that opens the preview: it is large.
import './Preview'
import { zh } from './messages'
import { renderIn } from './testLang'
import { CATEGORIES } from '@/lib/categories'
import type { Lang } from '@/lib/i18n/lang'

/** A copy as another page keeps it. */
const writeBackup = (id: string, data: Backup, copy = 'other') => store({ id, copy, data })
/** The one copy there is, or the last changed. */
const readBackup = (id: string) => backupsOf(id)[0]?.data ?? null
/** The keys that hold backups; what else the pages remember is not counted. */
const backupKeys = () =>
  Object.keys(localStorage).filter((key) => key.startsWith('cx-write:backup'))

const api = {
  get: vi.fn(),
  create: vi.fn(),
  save: vi.fn(),
  publish: vi.fn(),
  unpublish: vi.fn(),
  discard: vi.fn(),
  remove: vi.fn(),
  tags: vi.fn(),
  me: vi.fn(),
  profile: vi.fn(),
}

// 插入图片区打开时读一次用量；这些用例不管它
const images = async () => ({ ok: false })
vi.mock('@/lib/admin-api', () => ({ createAdminApi: () => ({ ...api, images }) }))

const ID = '00000000-0000-4000-8000-000000000001'
const UUID = '[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}'

function post(over: Partial<AdminPost> = {}): AdminPost {
  return {
    id: ID,
    title: '示例',
    summary: '一句话',
    slug: 'my-post',
    bodyMarkdown: '## 小标题',
    tags: [],
    status: 'draft',
    language: 'zh',
    version: 1,
    hasUnpublishedChanges: false,
    publicSlug: null,
    publicUrl: null,
    readingMinutes: 1,
    createdAt: '2026-12-20T00:00:00Z',
    publishedAt: null,
    publicUpdatedAt: null,
    savedAt: '2026-12-27T13:30:00Z',
    ...over,
  }
}

const account = (backupScope: string | null) => ({
  ok: true,
  data: { isOwner: backupScope === null, backupScope },
})
const found = (data: AdminPost) => ({ ok: true, data })
const failed = (failure: AdminFailure) => ({ ok: false, failure })

const address = () => window.location.pathname + window.location.search
const field = (name: string) => screen.getByRole<HTMLInputElement>('textbox', { name })
const status = () => screen.getByRole('status')
const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))

async function open(id: string | null, isNew = false, copy?: string) {
  window.history.replaceState(
    null,
    '',
    id
      ? `/write/edit?id=${id}${isNew ? '&new=1' : ''}${copy ? `&copy=${copy}` : ''}`
      : '/write/edit',
  )
  const view = render(<Editor authUrl="https://curryxu.com" />)
  await pass(0)
  return view
}

const type = (name: string, value: string) => fireEvent.change(field(name), { target: { value } })

/** What a browser does for a keystroke: the text and the caret change, then `input` fires. */
function keystroke(element: HTMLInputElement, value: string, caret: number) {
  const prototype = Object.getPrototypeOf(element) as object
  Object.getOwnPropertyDescriptor(prototype, 'value')!.set!.call(element, value)
  element.setSelectionRange(caret, caret)
  fireEvent.input(element)
}

/** The answer to the question that is open. */
const answer = (name: string) =>
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name }))

const paste = (element: HTMLElement, text: string) =>
  fireEvent.paste(element, { clipboardData: { getData: () => text } })

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-12-27T14:00:00Z') })
  vi.resetAllMocks()
  localStorage.clear()
  setBackupScope(null)
  api.me.mockResolvedValue(account(null))
  // 开关关闭：编辑页与现在一致
  api.profile.mockResolvedValue(failed({ kind: 'profiles_off' }))
  api.tags.mockResolvedValue({ ok: true, data: { items: [] } })
  api.get.mockResolvedValue(failed({ kind: 'not_found' }))
  api.create.mockImplementation(async (id: string, fields: PostFields) => ({
    ok: true,
    data: { ...post({ id, ...fields }), existing: false },
  }))
  api.save.mockImplementation(async (id: string, version: number, fields: PostFields) =>
    found(post({ id, ...fields, version: version + 1 })),
  )
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('编辑页的新建与载入', () => {
  it('编辑页的新建与载入 / 打开新文章：地址栏立即带编号与标记，四个输入框为空', async () => {
    await open(null)

    expect(address()).toMatch(new RegExp(`^/write/edit\\?id=${UUID}&new=1$`))
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('编辑文章')
    for (const name of ['标题', '摘要', '地址', '正文（Markdown）']) {
      expect(field(name)).toHaveValue('')
    }
    expect(field('地址')).toHaveAttribute('autocapitalize', 'none')
    expect(field('地址')).toHaveAttribute('spellcheck', 'false')
    expect(status()).toHaveTextContent('尚未保存')
  })

  it('编辑页的新建与载入 / 首次保存后去掉标记，编号不变', async () => {
    await open(null)
    const id = new URLSearchParams(window.location.search).get('id')
    type('标题', '开头')
    await pass(3000)

    expect(api.create).toHaveBeenCalledWith(id, {
      title: '开头',
      summary: '',
      slug: '',
      bodyMarkdown: '',
    })
    expect(address()).toBe(`/write/edit?id=${id}`)
    expect(field('标题')).toHaveValue('开头')
  })

  it('编辑页的新建与载入 / 带标记刷新且还没建成：空白新文章，编号不变', async () => {
    api.get.mockResolvedValue(failed({ kind: 'not_found' }))

    await open(ID, true)

    expect(api.get).toHaveBeenCalledWith(ID)
    expect(field('标题')).toHaveValue('')
    expect(address()).toBe(`/write/edit?id=${ID}&new=1`)
  })

  it('编辑页的新建与载入 / 带标记但其实已建成：按已有文章处理并去掉标记', async () => {
    api.get.mockResolvedValue(found(post()))

    await open(ID, true)

    expect(field('标题')).toHaveValue('示例')
    expect(address()).toBe(`/write/edit?id=${ID}`)
  })

  it('编辑页的新建与载入 / 载入已有文章，地址下写完整形式与格式', async () => {
    api.get.mockResolvedValue(found(post()))

    await open(ID)

    expect(field('摘要')).toHaveValue('一句话')
    expect(field('正文（Markdown）')).toHaveValue('## 小标题')
    expect(field('地址')).toHaveAccessibleDescription(
      'blog.curryxu.com/posts/my-post/ · 只用小写字母、数字和连字符',
    )
    expect(status()).toHaveTextContent('已保存 21:30')
  })

  it.each<AdminFailure>([{ kind: 'not_found' }, { kind: 'validation', errors: [] }])(
    '编辑页的新建与载入 / 文章不存在：$kind',
    async (failure) => {
      api.get.mockResolvedValue(failed(failure))

      await open(ID)

      expect(screen.getByText('文章不存在')).toBeInTheDocument()
      expect(screen.getByRole('link', { name: '回到文章列表' })).toHaveAttribute('href', '/write')
      expect(screen.queryByRole('textbox')).toBeNull()
    },
  )

  it('编辑页的新建与载入 / 读不出来时可重试', async () => {
    api.get.mockResolvedValueOnce(failed({ kind: 'network' })).mockResolvedValue(found(post()))
    await open(ID)
    expect(screen.getByText('文章读不出来')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: '重试' }))
    await pass(0)

    expect(field('标题')).toHaveValue('示例')
  })

  it('编辑页的新建与载入 / 载入超过 1 秒才显示「正在读取」', async () => {
    api.get.mockReturnValue(new Promise(() => {}))
    await open(ID)
    await pass(1000)
    expect(screen.queryByText('正在读取')).toBeNull()
    await pass(1)

    expect(screen.getByText('正在读取')).toBeInTheDocument()
  })
})

describe('身份不够时的页面', () => {
  it('身份不够时的页面 / 不是作者：只有原因与回博客首页链接', async () => {
    api.get.mockResolvedValue(failed({ kind: 'not_author' }))

    await open(ID)

    expect(screen.getByText('这个账号没有写作权限')).toBeInTheDocument()
    expect(screen.queryByRole('textbox')).toBeNull()
  })

  it.each([
    ['login_required', '需要登录'],
    ['mfa_required', '需要两步验证'],
    ['not_author', '这个账号没有写作权限'],
    ['still_unauthenticated', '登录状态无法确认'],
    ['not_started', '先填一下笔名'],
    ['writing_paused', '写作暂时关闭'],
  ] as const)('身份不够时的页面 / 打开新文章时 %s：换成原因', async (kind, title) => {
    api.me.mockResolvedValue(failed({ kind }))

    await open(null)

    expect(api.get).not.toHaveBeenCalled()
    expect(screen.getByText(title)).toBeInTheDocument()
    expect(screen.queryByRole('textbox')).toBeNull()
    expect(address()).toMatch(new RegExp(`\\?id=${UUID}&new=1$`))
  })

  it('身份不够时的页面 / 打开新文章：不等查询结果就能写，写了之后不换掉', async () => {
    let answer!: (value: unknown) => void
    api.get.mockReturnValue(new Promise((resolve) => (answer = resolve)))
    api.create.mockResolvedValue(failed({ kind: 'mfa_required' }))
    await open(null)
    type('标题', '甲')

    answer(failed({ kind: 'mfa_required' }))
    await pass(0)
    expect(field('标题')).toHaveValue('甲')
    expect(screen.queryByText('需要两步验证')).toBeNull()
    await pass(3000)

    expect(field('标题')).toHaveValue('甲')
    expect(screen.getByRole('alert')).toHaveTextContent('需要两步验证')
  })

  it.each<AdminFailure>([
    { kind: 'not_found' },
    { kind: 'network' },
    { kind: 'auth_unavailable' },
    { kind: 'server', status: 500 },
  ])('身份不够时的页面 / 打开新文章时查询得 $kind：仍是空白编辑器', async (failure) => {
    api.get.mockResolvedValue(failed(failure))

    await open(null)

    expect(api.get).toHaveBeenCalledTimes(1)
    expect(field('标题')).toHaveValue('')
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('身份不够时的页面 / 编辑途中被停写：输入与本机备份都在，不再自动保存', async () => {
    api.get.mockResolvedValue(found(post()))
    api.save.mockResolvedValue(
      failed({ kind: 'writing_stopped', stoppedAt: 1799129002, canLeave: true }),
    )
    await open(ID)
    type('标题', '改过')
    await pass(3000)

    expect(field('标题')).toHaveValue('改过')
    expect(readBackup(ID)?.title).toBe('改过')
    expect(
      screen.getByText('站长在 2027-01-05 14:03:22（北京时间）停了你的写作'),
    ).toBeInTheDocument()
    expect(screen.getByRole('link', { name: '导出或退出写作' })).toHaveAttribute(
      'href',
      '/write/data',
    )

    type('标题', '又改')
    await pass(60_000)
    expect(api.save).toHaveBeenCalledTimes(1)
  })

  it('身份不够时的页面 / 编辑途中失去权限：表单与输入仍在，按钮旁给出提示', async () => {
    api.get.mockResolvedValue(found(post()))
    api.save.mockResolvedValue(failed({ kind: 'mfa_required' }))
    await open(ID)
    const title = field('标题')
    type('标题', '改过')
    await pass(3000)

    expect(field('标题')).toBe(title)
    expect(title).toHaveValue('改过')
    expect(status()).toHaveTextContent('保存失败')
    const actions = screen.getByRole('button', { name: '保存草稿' }).parentElement!
    expect(within(actions).getByText('需要两步验证')).toBeInTheDocument()
  })
})

describe('自动保存与手动保存', () => {
  it('自动保存与手动保存 / 点保存按钮立即保存', async () => {
    api.get.mockResolvedValue(found(post()))
    await open(ID)
    type('正文（Markdown）', '新的正文')
    expect(status()).toHaveTextContent('尚未保存')

    fireEvent.click(screen.getByRole('button', { name: '保存草稿' }))
    await pass(0)

    expect(api.save).toHaveBeenCalledTimes(1)
    expect(status()).toHaveTextContent('已保存 21:30')
  })

  it('自动保存与手动保存 / 离开页面后不再保存', async () => {
    api.get.mockResolvedValue(found(post()))
    const { unmount } = await open(ID)
    type('标题', '改过')
    unmount()
    await pass(60_000)

    expect(api.save).not.toHaveBeenCalled()
  })
})

describe('按文章状态提供操作', () => {
  it.each([
    ['draft', '编辑文章', '保存草稿', '停止打字几秒后会自动保存'],
    ['published', '修改已发布的文章', '保存修改', '自动保存和“保存修改”都不会让读者看到'],
    ['unpublished', '编辑文章', '保存修改', '停止打字几秒后会自动保存'],
  ] as const)('按文章状态提供操作 / %s 的标题与保存按钮', async (state, heading, button, hint) => {
    api.get.mockResolvedValue(found(post({ status: state })))

    await open(ID)

    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(heading)
    expect(screen.getByRole('button', { name: button })).toBeInTheDocument()
    expect(screen.getByText(hint)).toBeInTheDocument()
  })

  it('按文章状态提供操作 / 已发布且有未发布的修改：状态写「修改已保存」', async () => {
    api.get.mockResolvedValue(found(post({ status: 'published', hasUnpublishedChanges: true })))

    await open(ID)

    expect(status()).toHaveTextContent('修改已保存 21:30')
  })

  it('已发布文章保存后读者看不到 / 有没更新的修改才提示读者看到的是旧内容', async () => {
    const tip = '读者现在看到的还是旧内容。点“更新”后才会换成这里的内容。'
    api.get.mockResolvedValue(found(post({ status: 'published', publicSlug: 'my-post' })))
    await open(ID)
    expect(screen.queryByText(tip)).toBeNull()

    type('标题', '新')

    expect(screen.getByText(tip)).toBeInTheDocument()
  })

  it('按文章状态提供操作 / 草稿与已下线文章不提示旧内容', async () => {
    api.get.mockResolvedValue(found(post({ status: 'unpublished', hasUnpublishedChanges: true })))
    await open(ID)

    expect(screen.queryByText(/旧内容/)).toBeNull()
  })

  it('更新并改地址 / 地址下写现在的地址与更新后会怎样', async () => {
    api.get.mockResolvedValue(found(post({ status: 'published', publicSlug: 'my-post' })))
    await open(ID)
    type('地址', ' my-post ')
    expect(field('地址')).toHaveAccessibleDescription(/只用小写字母、数字和连字符/)

    type('地址', 'my-new-address')

    expect(field('地址')).toHaveAccessibleDescription(
      '现在的地址是 /posts/my-post/。点“更新”后换成新地址，旧地址自动跳过来。',
    )
  })
})

describe('下线与放弃修改的确认：编辑页的状态标签', () => {
  const badge = () => screen.queryByText('已下线')

  it('下线 / 打开已下线的文章：标题旁有「已下线」，标题文字不变', async () => {
    api.get.mockResolvedValue(found(post({ status: 'unpublished' })))
    await open(ID)

    const heading = screen.getByRole('heading', { level: 1 })
    expect(heading).toHaveTextContent(/^编辑文章$/)
    expect(heading.nextElementSibling).toBe(badge())
    expect(badge()).toBeVisible()
  })

  it.each(['draft', 'published'] as const)('下线 / %s 的文章没有「已下线」', async (state) => {
    api.get.mockResolvedValue(found(post({ status: state })))
    await open(ID)

    expect(badge()).toBeNull()
  })
})

describe('发布、下线与放弃', () => {
  const agree = async (name: string) => {
    fireEvent.click(screen.getByRole('button', { name }))
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name }))
    await pass(0)
  }

  it('首次发布 / 确认后换成已发布的样子', async () => {
    api.get.mockResolvedValue(found(post()))
    api.publish.mockResolvedValue(found(post({ status: 'published', version: 2 })))
    await open(ID)
    await agree('发布')

    expect(api.publish.mock.calls).toEqual([[ID, 1]])
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('修改已发布的文章')
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('下线 / 确认后标题旁出现「已下线」且内容仍在，再发布后消失', async () => {
    api.get.mockResolvedValue(found(post({ status: 'published' })))
    api.unpublish.mockResolvedValue(found(post({ status: 'unpublished', version: 2 })))
    api.publish.mockResolvedValue(found(post({ status: 'published', version: 3 })))
    await open(ID)
    await agree('下线')

    expect(screen.getByText('已下线')).toBeVisible()
    expect(field('正文（Markdown）')).toHaveValue('## 小标题')
    await agree('发布')
    expect(screen.queryByText('已下线')).toBeNull()
  })

  it('服务器内部错误但其实已成功 / 显示「已下线」，不显示冲突', async () => {
    api.get
      .mockResolvedValueOnce(found(post({ status: 'published' })))
      .mockResolvedValue(found(post({ status: 'unpublished', version: 2 })))
    api.unpublish.mockResolvedValue(failed({ kind: 'server', status: 500 }))
    await open(ID)
    await agree('下线')

    expect(screen.getByText('已下线')).toBeVisible()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.queryByRole('button', { name: '用本机内容覆盖' })).toBeNull()
  })

  it('字段不合格时发布 / 同时标在输入框上，改过的不再标', async () => {
    api.get.mockResolvedValue(found(post({ summary: '' })))
    api.publish.mockResolvedValue(
      failed({
        kind: 'validation',
        errors: [
          { field: 'summary', code: 'required', message: '发布前必须填写' },
          {
            field: 'slug',
            code: 'invalid_format',
            message: '只能用小写字母、数字和连字符，最多 100 个字符',
          },
        ],
      }),
    )
    await open(ID)
    await agree('发布')

    expect(field('摘要')).toHaveAttribute('aria-invalid', 'true')
    expect(field('摘要')).toHaveAccessibleDescription('发布前必须填写')
    expect(field('地址')).toHaveAttribute('aria-invalid', 'true')
    type('摘要', '写了')
    expect(field('摘要')).not.toHaveAttribute('aria-invalid')
    expect(field('地址')).toHaveAttribute('aria-invalid', 'true')
  })

  it('发布前内容已在别处改过 / 确认框开着时读到别处的版本：不发布，说明要再确认', async () => {
    api.get.mockResolvedValueOnce(found(post())).mockResolvedValueOnce(failed({ kind: 'network' }))
    api.publish.mockResolvedValue(failed({ kind: 'network' }))
    await open(ID)
    const agree = () =>
      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '发布' }))
    click('发布')
    agree()
    await pass(0)
    expect(screen.getByRole('alert')).toHaveTextContent('没确认成功，请重试')

    api.get.mockResolvedValue(found(post({ title: '别处', slug: 'addr-b', version: 2 })))
    click('发布')
    expect(screen.getByRole('dialog')).toHaveTextContent('/posts/my-post/')
    window.dispatchEvent(new Event('online'))
    await pass(0)
    expect(field('标题')).toHaveValue('别处')
    agree()
    await pass(0)

    expect(api.publish).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('alert')).toHaveTextContent('内容已在别处改过，请确认后再操作')
  })

  it('放弃修改 / 输入框回到线上内容，本机备份删掉，离开不再问', async () => {
    const online = { status: 'published', publicSlug: 'my-post' } as const
    api.get.mockResolvedValue(found(post({ ...online, hasUnpublishedChanges: true })))
    api.discard.mockResolvedValue(found(post({ ...online, title: '线上', version: 2 })))
    await open(ID)
    type('标题', '没存的')
    await pass(1000)
    expect(readBackup(ID)).toMatchObject({ title: '没存的' })
    await agree('放弃修改')
    await pass(60_000)

    expect(field('标题')).toHaveValue('线上')
    expect(backupKeys().length).toBe(0)
    expect(api.save).not.toHaveBeenCalled()
  })
})

describe('保存状态与错误提示', () => {
  it('保存状态与错误提示 / 断网时保存：按钮旁写原因，内容仍在', async () => {
    api.get.mockResolvedValue(found(post()))
    api.save.mockResolvedValueOnce(failed({ kind: 'network' }))
    await open(ID)
    type('标题', '改过')
    fireEvent.click(screen.getByRole('button', { name: '保存草稿' }))
    await pass(0)

    expect(screen.getByRole('alert')).toHaveTextContent(
      '保存失败：网络断开了。内容还在，联网后点“保存草稿”。',
    )
    expect(status()).toHaveTextContent('保存失败')
    expect(field('标题')).toHaveValue('改过')

    window.dispatchEvent(new Event('online'))
    await pass(0)
    expect(status()).toHaveTextContent('已保存')
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('保存状态与错误提示 / 字段错误同时标在输入框上', async () => {
    api.get.mockResolvedValue(found(post()))
    api.save.mockResolvedValue(
      failed({
        kind: 'validation',
        errors: [{ field: 'summary', code: 'invalid_format', message: '含有不允许的字符' }],
      }),
    )
    await open(ID)
    type('摘要', '改过')
    await pass(3000)

    expect(screen.getByRole('alert')).toHaveTextContent('摘要：含有不允许的字符')
    expect(field('摘要')).toHaveAttribute('aria-invalid', 'true')
    expect(field('摘要')).toHaveAccessibleDescription('含有不允许的字符')
    expect(field('标题')).not.toHaveAttribute('aria-invalid', 'true')
  })

  it.each([
    ['标题', 120],
    ['摘要', 300],
    ['地址', 200],
    ['正文（Markdown）', 100_000],
  ])('保存状态与错误提示 / %s超过 %i 个字符时说明，表情算一个', async (name, limit) => {
    await open(null)
    type(name, '😀'.repeat(limit))
    expect(screen.queryByText(/个字符，最多/)).toBeNull()

    type(name, '😀'.repeat(limit + 1))

    expect(field(name)).toHaveAttribute('aria-invalid', 'true')
    expect(field(name)).toHaveAccessibleDescription(
      expect.stringContaining(`现在有 ${limit + 1} 个字符，最多 ${limit} 个`),
    )
  })
})

describe('输入内容里存不进去的字符', () => {
  it('输入内容里存不进去的字符_组字期间不改输入框', async () => {
    await open(null)
    const title = field('标题')
    fireEvent.compositionStart(title)
    keystroke(title, '甲\x07', 2)
    expect(title).toHaveValue('甲\x07')

    fireEvent.compositionEnd(title)

    expect(title).toHaveValue('甲')
  })

  it('输入内容里存不进去的字符 / 组字期间不自动保存，结束后保存清理过的内容', async () => {
    await open(null)
    const title = field('标题')
    fireEvent.compositionStart(title)
    keystroke(title, 'jia\x07', 4)
    await pass(10_000)
    expect(api.create).not.toHaveBeenCalled()
    keystroke(title, '甲\x07', 2)
    fireEvent.compositionEnd(title)
    await pass(3000)

    expect(api.create).toHaveBeenCalledWith(expect.any(String), {
      title: '甲',
      summary: '',
      slug: '',
      bodyMarkdown: '',
    })
  })

  it('输入内容里存不进去的字符 / 没有收到组字结束就失去焦点，也照常保存', async () => {
    await open(null)
    const title = field('标题')
    fireEvent.compositionStart(title)
    keystroke(title, '甲', 1)
    fireEvent.blur(title)
    await pass(3000)

    expect(api.create).toHaveBeenCalledTimes(1)
  })

  it('输入内容里存不进去的字符 / 摘要框按回车不换行，组字中的回车不拦', async () => {
    await open(null)
    const summary = field('摘要')

    // fireEvent returns false when the default was prevented.
    expect(fireEvent.keyDown(summary, { key: 'Enter' })).toBe(false)
    expect(fireEvent.keyDown(field('正文（Markdown）'), { key: 'Enter' })).toBe(true)
    fireEvent.compositionStart(summary)
    expect(fireEvent.keyDown(summary, { key: 'Enter' })).toBe(true)
  })

  it('输入内容里存不进去的字符 / 粘贴两行标题：换行成空格，光标在插入内容之后', async () => {
    await open(null)
    const title = field('标题')
    keystroke(title, '首尾', 1)

    expect(paste(title, '甲\n乙\t丙')).toBe(false)

    expect(title).toHaveValue('首甲 乙 丙尾')
    expect(title.selectionStart).toBe(6)
    expect(title.selectionEnd).toBe(6)
    // Going back to what was there before the paste is a change like any other.
    keystroke(title, '首尾', 2)
    await pass(3000)
    expect(api.create.mock.calls[0]?.[1]).toMatchObject({ title: '首尾' })
  })

  it('输入内容里存不进去的字符 / 粘贴的内容本来就干净时交给浏览器', async () => {
    await open(null)

    expect(paste(field('标题'), '甲乙')).toBe(true)
    expect(paste(field('正文（Markdown）'), '甲\n乙')).toBe(true)
  })

  it('输入内容里存不进去的字符 / 正文保留换行与制表符，只去掉 NUL', async () => {
    await open(null)
    keystroke(field('正文（Markdown）'), '甲\n\t乙\0', 5)

    expect(field('正文（Markdown）')).toHaveValue('甲\n\t乙')
  })

  it('输入内容里存不进去的字符 / 中间的控制字符被去掉后光标不跳到末尾', async () => {
    await open(null)
    const title = field('标题')
    keystroke(title, '甲乙丙', 3)

    keystroke(title, '甲\x07乙丙', 2)

    expect(title).toHaveValue('甲乙丙')
    expect(title.selectionStart).toBe(1)
  })
})

function backup(over: Partial<Backup> = {}): Backup {
  return {
    title: '没保存的标题',
    summary: '一句话',
    slug: 'my-post',
    bodyMarkdown: '## 小标题',
    baseVersion: 1,
    changedAt: '2026-12-27T14:05:00.000Z',
    ...over,
  }
}

/** As stored: readBackup leaves out what it does not know. */
function keptKeys() {
  expect(backupKeys().length).toBe(1)
  return Object.keys(JSON.parse(localStorage.getItem(backupKeys()[0]!)!) as object)
}

const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))

describe('未保存内容的本机备份', () => {
  it('未保存内容的本机备份 / 与服务器不同：先选，选之前不可改、不保存', async () => {
    writeBackup(ID, backup())
    api.get.mockResolvedValue(found(post()))
    await open(ID)

    expect(screen.getByRole('alert')).toHaveTextContent('2026-12-27 22:05')
    expect(field('标题')).toHaveValue('示例')
    for (const name of ['标题', '摘要', '地址', '正文（Markdown）']) {
      expect(field(name)).toHaveAttribute('readonly')
    }
    expect(screen.getByRole('button', { name: '保存草稿' })).toBeDisabled()
    // The page handles a paste with line breaks itself, so read-only must hold there too.
    paste(field('标题'), '甲\n乙')
    expect(field('标题')).toHaveValue('示例')
    window.dispatchEvent(new Event('pagehide'))
    await pass(60_000)

    expect(api.save).not.toHaveBeenCalled()
    expect(readBackup(ID)).toEqual(backup())
  })

  it('未保存内容的本机备份 / 恢复：换成备份的内容，自动保存后删掉备份', async () => {
    writeBackup(ID, backup())
    api.get.mockResolvedValue(found(post()))
    await open(ID)
    click('恢复')

    expect(field('标题')).toHaveValue('没保存的标题')
    expect(field('标题')).not.toHaveAttribute('readonly')
    expect(screen.queryByRole('button', { name: '恢复' })).toBeNull()
    await pass(1000)
    expect(readBackup(ID)).toEqual(backup({ tags: [], language: 'zh' }))
    await pass(2000)

    expect(api.save.mock.calls).toEqual([
      [ID, 1, expect.objectContaining({ title: '没保存的标题' })],
    ])
    expect(status()).toHaveTextContent('已保存')
    expect(backupKeys().length).toBe(0)
  })

  it('未保存内容的本机备份 / 丢弃：留服务器的内容，删掉备份，可以接着写', async () => {
    writeBackup(ID, backup())
    api.get.mockResolvedValue(found(post()))
    await open(ID)
    click('丢弃')
    answer('丢弃')

    expect(backupKeys().length).toBe(0)
    expect(field('标题')).toHaveValue('示例')
    expect(screen.queryByRole('button', { name: '恢复' })).toBeNull()
    type('标题', '接着写')
    await pass(1000)

    expect(readBackup(ID)).toMatchObject({ title: '接着写', baseVersion: 1 })
  })

  describe('两个标签页编辑同一篇', () => {
    const LATER = { title: '第二页写的', changedAt: '2026-12-27T14:10:00.000Z' }

    async function openWithTwo() {
      writeBackup(ID, backup({ title: '第一页写的' }))
      writeBackup(ID, backup(LATER), 'second')
      api.get.mockResolvedValue(found(post()))
      await open(ID)
    }

    /** The buttons for the copy last changed at that time. */
    const clickFor = (time: string, name: string) =>
      fireEvent.click(screen.getByRole('button', { name, description: new RegExp(time) }))

    it('两个标签页编辑同一篇 / 每一份各有「恢复」「丢弃」，新的在前', async () => {
      await openWithTwo()

      const [first, second, ...more] = screen.getAllByRole('alert')
      expect(more).toEqual([])
      expect(first).toHaveTextContent('最后改动于 2026-12-27 22:10')
      expect(second).toHaveTextContent('最后改动于 2026-12-27 22:05')
      expect(screen.getAllByRole('button', { name: '恢复' })).toHaveLength(2)
      expect(screen.getAllByRole('button', { name: '丢弃' })).toHaveLength(2)
    })

    it.each([
      ['22:10', '第二页写的', '第一页写的'],
      ['22:05', '第一页写的', '第二页写的'],
    ])('恢复其中一份 / %s 的：存上后只删它，另一份留到下次', async (time, chosen, left) => {
      await openWithTwo()
      clickFor(time, '恢复')
      expect(field('标题')).toHaveValue(chosen)
      expect(screen.queryByRole('button', { name: '恢复' })).toBeNull()
      await pass(1000)
      expect(backupKeys().length).toBe(2)
      await pass(2000)
      expect(status()).toHaveTextContent('已保存')
      expect(backupKeys().length).toBe(1)

      cleanup()
      api.get.mockResolvedValue(found(post({ title: chosen, version: 2 })))
      await open(ID)
      click('恢复')
      expect(field('标题')).toHaveValue(left)
    })

    it('丢弃其中一份 / 另一份仍在、仍要先选', async () => {
      await openWithTwo()
      clickFor('22:10', '丢弃')
      expect(screen.getByRole('dialog')).toHaveTextContent('“第二页写的”丢弃后找不回来。')
      answer('丢弃')

      expect(backupKeys().length).toBe(1)
      expect(screen.getByRole('alert')).toHaveTextContent('22:05')
      expect(field('标题')).toHaveAttribute('readonly')
      click('丢弃')
      answer('丢弃')

      expect(backupKeys().length).toBe(0)
      expect(field('标题')).not.toHaveAttribute('readonly')
      expect(field('标题')).toHaveValue('示例')
    })

    it('丢弃前先核对 / 已不是显示的那份：不删，改为提示现在的', async () => {
      writeBackup(ID, backup())
      api.get.mockResolvedValue(found(post()))
      await open(ID)
      const newer = backup({ title: '又写了', changedAt: '2026-12-27T15:00:00.000Z' })
      writeBackup(ID, newer)
      click('丢弃')
      answer('丢弃')

      expect(readBackup(ID)).toEqual(newer)
      expect(screen.getByRole('alert')).toHaveTextContent('最后改动于 2026-12-27 23:00')
      click('恢复')
      expect(field('标题')).toHaveValue('又写了')
    })

    it('两个标签页编辑同一篇 / 其中一份与服务器相同：只提示另一份', async () => {
      writeBackup(ID, backup({ title: '示例' }))
      writeBackup(ID, backup(LATER), 'second')
      api.get.mockResolvedValue(found(post()))
      await open(ID)

      expect(screen.getByRole('alert')).toHaveTextContent('22:10')
      expect(backupKeys().length).toBe(1)
    })

    describe('从列表点进来', () => {
      const openCopy = async (copy: string) => {
        writeBackup(ID, backup({ title: '第一页写的' }), 'first')
        writeBackup(ID, backup(LATER), 'second')
        api.get.mockResolvedValue(found(post()))
        await open(ID, false, copy)
      }

      it.each([
        ['first', '22:05', '第一页写的'],
        ['second', '22:10', '第二页写的'],
      ])('从列表找回本机内容 / 点哪一份就只问哪一份：%s', async (copy, time, title) => {
        await openCopy(copy)

        expect(screen.getByRole('alert')).toHaveTextContent(time)
        click('恢复')
        expect(field('标题')).toHaveValue(title)
        // Reloading must not look for a copy that is this page's own by now.
        expect(address()).toBe(`/write/edit?id=${ID}`)
      })

      it('从列表找回本机内容 / 丢弃点进来的那份后就能写，另一份留着', async () => {
        await openCopy('first')
        click('丢弃')
        answer('丢弃')

        expect(field('标题')).not.toHaveAttribute('readonly')
        expect(screen.queryByRole('alert')).toBeNull()
        expect(readBackup(ID)).toEqual(backup(LATER))
        expect(address()).toBe(`/write/edit?id=${ID}`)
      })

      it('从列表找回本机内容 / 点进来的那份已经没有了：问其余的', async () => {
        await openCopy('gone')

        expect(screen.getAllByRole('alert')).toHaveLength(2)
      })

      it('关掉页面后再打开 / 草稿已删除：显示点进来的那份', async () => {
        writeBackup(ID, backup({ title: '第一页写的' }), 'first')
        writeBackup(ID, backup(LATER), 'second')
        await open(ID, false, 'first')

        expect(field('标题')).toHaveValue('第一页写的')
        expect(screen.getByRole('alert')).toHaveTextContent('这篇草稿已经删除')
      })
    })

    it('关掉页面后再打开 / 草稿已删除且有两份：处理完一份，再打开是另一份', async () => {
      writeBackup(ID, backup({ title: '第一页写的' }))
      writeBackup(ID, backup(LATER), 'second')
      const { unmount } = await open(ID)
      expect(field('标题')).toHaveValue('第二页写的')
      watchLeaving()
      click('丢弃本机内容')
      answer('丢弃')
      expect(backupKeys().length).toBe(1)
      unmount()
      vi.unstubAllGlobals()

      await open(ID)
      expect(field('标题')).toHaveValue('第一页写的')
      click('另存为新草稿')
      await pass(0)
      expect(backupKeys().length).toBe(0)
    })
  })

  it('丢弃前确认 / 编辑页：写明备份的标题，点「先不丢弃」什么都不变', async () => {
    writeBackup(ID, backup())
    api.get.mockResolvedValue(found(post()))
    await open(ID)
    click('丢弃')
    expect(screen.getByRole('dialog', { name: '丢弃没保存的内容？' })).toHaveTextContent(
      '“没保存的标题”丢弃后找不回来。',
    )
    answer('先不丢弃')

    expect(screen.queryByRole('dialog')).toBeNull()
    expect(readBackup(ID)).toEqual(backup())
    expect(screen.getByRole('button', { name: '恢复' })).toBeInTheDocument()
  })

  it('未保存内容的本机备份 / 与服务器相同：直接删掉，不提示', async () => {
    writeBackup(ID, backup({ title: '示例' }))
    api.get.mockResolvedValue(found(post()))
    await open(ID)

    expect(screen.queryByRole('button', { name: '恢复' })).toBeNull()
    expect(backupKeys().length).toBe(0)
  })

  it('保存成功后清除 / 再次打开没有恢复提示', async () => {
    api.get.mockResolvedValue(found(post()))
    await open(ID)
    type('标题', '改过')
    await pass(1000)
    expect(readBackup(ID)).toMatchObject({ title: '改过' })
    await pass(2000)

    expect(status()).toHaveTextContent('已保存')
    expect(backupKeys().length).toBe(0)
  })

  it('没创建成功就关掉的新文章 / 带标记打开：恢复后建成一篇', async () => {
    writeBackup(ID, backup({ baseVersion: null }))
    await open(ID, true)
    click('恢复')
    await pass(3000)

    expect(api.create.mock.calls).toEqual([
      [ID, expect.objectContaining({ title: '没保存的标题' })],
    ])
    expect(address()).toBe(`/write/edit?id=${ID}`)
    expect(backupKeys().length).toBe(0)
  })

  it('本机存储不可用 / 写明「本机备份不可用」，编辑与保存照常', async () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError')
    })
    api.get.mockResolvedValue(found(post()))
    await open(ID)
    expect(screen.queryByText('本机备份不可用')).toBeNull()
    type('标题', '改过')
    await pass(1000)
    expect(screen.getByText('本机备份不可用')).toBeInTheDocument()
    await pass(2000)

    expect(api.save).toHaveBeenCalledTimes(1)
    expect(status()).toHaveTextContent('已保存')
    expect(field('标题')).toHaveValue('改过')
  })

  it.each<AdminFailure['kind']>([
    'login_required',
    'mfa_required',
    'not_author',
    'still_unauthenticated',
    'auth_unavailable',
  ])('身份不够时的页面 / 载入得 %s：不显示也不删本机备份', async (kind) => {
    writeBackup(ID, backup())
    api.get.mockResolvedValue(failed({ kind } as AdminFailure))
    const { container } = await open(ID)

    expect(container).not.toHaveTextContent('没保存的标题')
    expect(screen.queryByRole('button', { name: '恢复' })).toBeNull()
    expect(readBackup(ID)).toEqual(backup())
  })

  it('关掉页面后再打开 / 草稿已不在服务器上时备份留着', async () => {
    writeBackup(ID, backup())
    await open(ID)

    expect(readBackup(ID)).toEqual(backup())
  })

  it.each(['保存草稿', '发布'])(
    '草稿数量上限 / 到达上限：点「%s」后提示，输入与本机备份都在',
    async (button) => {
      api.create.mockResolvedValue(failed({ kind: 'draft_limit', limit: 100 }))
      await open(ID, true)
      type('标题', '新的一篇')

      fireEvent.click(screen.getByRole('button', { name: button }))
      if (screen.queryByRole('dialog')) answer(button)
      await pass(60_000)

      expect(screen.getByRole('alert')).toHaveTextContent('草稿已达 100 篇，删掉一些再建')
      expect(field('标题').value).toBe('新的一篇')
      expect(readBackup(ID)).toMatchObject({ title: '新的一篇', baseVersion: null })
      expect(api.create).toHaveBeenCalledTimes(1)
      expect(api.publish).not.toHaveBeenCalled()
    },
  )

  it('编号被占用 / 地址栏与本机备份都改用新编号', async () => {
    api.create.mockResolvedValue(failed({ kind: 'id_in_use' }))
    await open(ID, true)
    type('标题', '甲')
    await pass(1000)
    expect(readBackup(ID)).toMatchObject({ title: '甲' })
    await pass(2000)

    const id = new URLSearchParams(window.location.search).get('id')!
    expect(id).not.toBe(ID)
    expect(readBackup(id)).toMatchObject({ title: '甲', baseVersion: null })
    expect(readBackup(ID)).toBeNull()
  })
})

describe('两处修改的冲突处理', () => {
  const CONFLICT = failed({
    kind: 'conflict',
    version: 2,
    savedAt: '2026-12-27T14:00:00Z',
    status: 'draft',
  })

  /** Another device saved 甲; this one then tries to save 乙. */
  async function meet() {
    api.get
      .mockResolvedValueOnce(found(post()))
      .mockResolvedValue(found(post({ title: '甲', version: 2 })))
    api.save.mockResolvedValueOnce(CONFLICT)
    await open(ID)
    type('标题', '乙')
    await pass(3000)
  }

  it('手机与电脑先后保存 / 显示两份内容与两个选项，按钮附近写原因，备份留着', async () => {
    await meet()

    expect(screen.getByRole('alert')).toHaveTextContent('内容已在别处改过')
    expect(screen.getAllByRole('definition').map((text) => text.textContent)).toEqual(['甲', '乙'])
    expect(screen.getByRole('button', { name: '保存草稿' })).toBeDisabled()
    expect(field('标题')).toHaveValue('乙')
    expect(status()).toHaveTextContent('保存失败')
    const actions = screen.getByRole('button', { name: '保存草稿' }).parentElement!
    expect(actions).toHaveTextContent(
      '保存失败：内容已在别处改过。请选“用本机内容覆盖”或“改用别处的版本”。',
    )
    const kept = readBackup(ID)!
    expect(kept).toMatchObject({ title: '乙', baseVersion: 1 })
    expect(keptKeys().sort()).toEqual([
      'baseVersion',
      'bodyMarkdown',
      'changedAt',
      'language',
      'slug',
      'summary',
      'tags',
      'title',
    ])
  })

  it('服务器上这篇已被改过 / 重试新建时才知道：显示两份内容与两个选项', async () => {
    api.create.mockResolvedValueOnce(failed({ kind: 'network' })).mockResolvedValue({
      ok: true,
      data: { ...post({ title: '电脑上改的', version: 2 }), existing: true },
    })
    await open(ID, true)
    type('标题', '手机上写的')
    await pass(3000)
    click('保存草稿')
    await pass(0)

    expect(screen.getByText(/^内容已在别处改过。别处版本上次保存/)).toBeInTheDocument()
    expect(
      screen
        .getAllByRole('definition')
        .slice(0, 2)
        .map((text) => text.textContent),
    ).toEqual(['电脑上改的', '手机上写的'])
    expect(screen.getByRole('button', { name: '用本机内容覆盖' })).toBeEnabled()
    expect(screen.getByRole('button', { name: '改用别处的版本' })).toBeEnabled()
    expect(field('标题')).toHaveValue('手机上写的')
    expect(api.save).not.toHaveBeenCalled()
  })

  it('两处修改的冲突处理 / 冲突中改回原文：备份留着，离开仍要问', async () => {
    const ask = vi.fn(() => false)
    vi.stubGlobal('confirm', ask)
    await meet()
    type('标题', '示例')
    await pass(1000)

    expect(readBackup(ID)).toMatchObject({ title: '示例', baseVersion: 1 })
    const link = document.body.appendChild(document.createElement('a'))
    link.href = '/'
    fireEvent.click(link)
    link.remove()
    expect(ask).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('button', { name: '用本机内容覆盖' })).toBeInTheDocument()
  })

  it('选择用本机内容 / 覆盖后显示已保存，面板与备份都没了', async () => {
    await meet()
    click('用本机内容覆盖')
    await pass(0)

    expect(api.save).toHaveBeenLastCalledWith(ID, 2, expect.objectContaining({ title: '乙' }))
    expect(status()).toHaveTextContent('已保存')
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.queryByRole('button', { name: '用本机内容覆盖' })).toBeNull()
    expect(backupKeys().length).toBe(0)
  })

  it('改用别处的版本 / 输入框换成别处的，备份删掉', async () => {
    await meet()
    click('改用别处的版本')
    await pass(60_000)

    expect(field('标题')).toHaveValue('甲')
    expect(status()).toHaveTextContent('已保存')
    expect(screen.queryByRole('button', { name: '改用别处的版本' })).toBeNull()
    expect(backupKeys().length).toBe(0)
    expect(api.save).toHaveBeenCalledTimes(1)
  })

  it.each(['用本机内容覆盖', '改用别处的版本'])(
    '两处修改的冲突处理 / 另一个标签页写的备份留着：%s',
    async (choice) => {
      await meet()
      const other = backup({ title: '另一页写的' })
      writeBackup(ID, other)
      click(choice)
      await pass(60_000)

      expect(readBackup(ID)).toEqual(other)
    },
  )

  it('两处修改的冲突处理 / 本机没有未保存内容：只刷新，说明要再确认', async () => {
    api.get
      .mockResolvedValueOnce(found(post()))
      .mockResolvedValue(found(post({ title: '甲', version: 2 })))
    let answer!: (value: unknown) => void
    api.save.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)))
    await open(ID)
    type('标题', '乙')
    await pass(3000)
    type('标题', '示例')
    answer(CONFLICT)
    await pass(0)

    expect(field('标题')).toHaveValue('甲')
    expect(status()).toHaveTextContent('已保存')
    const actions = screen.getByRole('button', { name: '保存草稿' }).parentElement!
    expect(within(actions).getByRole('alert')).toHaveTextContent('内容已在别处改过，请确认后再操作')
    expect(screen.queryByRole('button', { name: '用本机内容覆盖' })).toBeNull()

    type('标题', '甲乙')
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('保存没收到回音 / 没得到响应的那份不写进备份', async () => {
    api.get.mockResolvedValue(found(post()))
    api.save.mockResolvedValueOnce(failed({ kind: 'network' }))
    await open(ID)
    type('标题', '甲')
    await pass(3000)
    type('标题', '甲乙')
    await pass(1000)

    const kept = readBackup(ID)!
    expect(kept).toMatchObject({ title: '甲乙', baseVersion: 1 })
    expect(keptKeys()).toHaveLength(8)
  })
})

describe('离开前确认', () => {
  /** Whether the click got past the guard. */
  function follow(): boolean {
    const link = document.body.appendChild(document.createElement('a'))
    link.href = '/'
    // The page itself stays: jsdom cannot navigate.
    let free = false
    link.addEventListener('click', (event) => {
      free = !event.defaultPrevented
      event.preventDefault()
    })
    fireEvent.click(link)
    link.remove()
    return free
  }

  it('离开前确认 / 有未保存内容才问，保存后与离开编辑页后都不问', async () => {
    const ask = vi.fn(() => false)
    vi.stubGlobal('confirm', ask)
    api.get.mockResolvedValue(found(post()))
    const { unmount } = await open(ID)
    expect(follow()).toBe(true)

    type('标题', '改过')
    expect(follow()).toBe(false)
    expect(ask).toHaveBeenCalledTimes(1)
    expect(field('标题')).toHaveValue('改过')
    await pass(3000)
    expect(follow()).toBe(true)

    type('标题', '又改')
    unmount()
    expect(follow()).toBe(true)
    expect(ask).toHaveBeenCalledTimes(1)
    expect(readBackup(ID)).toMatchObject({ title: '又改' })
  })
})

/** jsdom cannot navigate; everything else about the address stays. */
function watchLeaving() {
  const { href, pathname, search } = window.location
  const replace = vi.fn()
  vi.stubGlobal('location', { href, pathname, search, replace })
  return replace
}

const asked = () => {
  const event = new Event('beforeunload', { cancelable: true })
  window.dispatchEvent(event)
  return event.defaultPrevented
}

describe('删除草稿的结果处理', () => {
  const agree = async () => {
    click('删除草稿')
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '删除草稿' }))
    await pass(0)
  }

  it('确认删除 / 删备份、不再问离开、回到列表，之后不写请求也不写备份', async () => {
    api.get.mockResolvedValue(found(post()))
    api.remove.mockResolvedValue({ ok: true, data: undefined })
    await open(ID)
    type('标题', '改过')
    await pass(1000)
    expect(readBackup(ID)).toMatchObject({ title: '改过' })
    const replace = watchLeaving()
    await agree()

    expect(replace.mock.calls).toEqual([['/write']])
    expect(backupKeys().length).toBe(0)
    expect(asked()).toBe(false)
    await pass(35_000)
    window.dispatchEvent(new Event('pagehide'))
    expect(backupKeys().length).toBe(0)
    expect(api.save).not.toHaveBeenCalled()
    expect(api.create).not.toHaveBeenCalled()
  })

  it('确认删除 / 删除途中「文章语言」不可点，失败后解除', async () => {
    api.get.mockResolvedValue(found(post()))
    let answer: (result: unknown) => void = () => {}
    api.remove.mockReturnValue(new Promise((resolve) => (answer = resolve)))
    await open(ID)
    await agree()

    expect(screen.getByRole('radio', { name: '中文', hidden: true })).toBeDisabled()
    expect(screen.getByRole('radio', { name: 'English', hidden: true })).toBeDisabled()

    await act(async () => answer(failed({ kind: 'server', status: 500 })))
    expect(screen.getByRole('radio', { name: '中文' })).toBeEnabled()
  })

  it('确认删除 / 删除途中输入框只读，失败后解除', async () => {
    api.get.mockResolvedValue(found(post()))
    let reply!: (value: unknown) => void
    api.remove.mockReturnValue(new Promise((resolve) => (reply = resolve)))
    await open(ID)
    await agree()
    expect(field('标题')).toHaveAttribute('readonly')
    await act(async () => reply(failed({ kind: 'network' })))

    expect(field('标题')).not.toHaveAttribute('readonly')
    expect(field('标题')).toHaveValue('示例')
    expect(screen.getByRole('alert')).toHaveTextContent('没确认删掉，请重试')
  })

  it('确认删除 / 删完之前已离开编辑页：不再跳转，备份照样删', async () => {
    api.get.mockResolvedValue(found(post()))
    let reply!: (value: unknown) => void
    api.remove.mockReturnValue(new Promise((resolve) => (reply = resolve)))
    const view = await open(ID)
    type('标题', '改过')
    await pass(1000)
    const replace = watchLeaving()
    await agree()
    view.unmount()
    await act(async () => reply({ ok: true, data: undefined }))

    expect(replace).not.toHaveBeenCalled()
    expect(backupKeys().length).toBe(0)
  })

  it('确认删除 / 另一个标签页写的备份不删', async () => {
    api.get.mockResolvedValue(found(post()))
    api.remove.mockResolvedValue({ ok: true, data: undefined })
    await open(ID)
    writeBackup(ID, backup({ title: '另一页写的' }))
    watchLeaving()
    await agree()

    expect(readBackup(ID)).toMatchObject({ title: '另一页写的' })
  })
})

describe('恢复没建过的备份', () => {
  it('恢复没建过的备份而服务器已有这篇 / 显示两份内容与两个选项，不保存', async () => {
    api.get.mockResolvedValue(found(post()))
    writeBackup(ID, {
      title: '本机写的',
      summary: '一句话',
      slug: 'my-post',
      bodyMarkdown: '## 小标题',
      baseVersion: null,
      changedAt: '2026-12-27T13:00:00Z',
    })
    await open(ID, true)
    fireEvent.click(screen.getByRole('button', { name: '恢复' }))
    await pass(60_000)

    expect(screen.getAllByRole('definition').map((text) => text.textContent)).toEqual([
      '示例',
      '本机写的',
    ])
    expect(screen.getByRole('button', { name: '用本机内容覆盖' })).toBeEnabled()
    expect(screen.getByRole('button', { name: '改用别处的版本' })).toBeEnabled()
    expect(api.save).not.toHaveBeenCalled()
    expect(api.create).not.toHaveBeenCalled()
    expect(readBackup(ID)).toMatchObject({ title: '本机写的' })
  })
})

describe('新建没收到回音后清空', () => {
  const ALL = ['标题', '摘要', '地址', '正文（Markdown）']
  async function loseCreate() {
    api.create.mockResolvedValueOnce(failed({ kind: 'server', status: 500 }))
    await open(null)
    type('标题', '甲')
    await pass(3000)
    expect(status()).toHaveTextContent('保存失败')
    for (const name of ALL) type(name, '')
  }

  it('空白文章点保存草稿 / 其实已建成：清空也存上去，不提示', async () => {
    await loseCreate()
    api.get.mockResolvedValue(found(post({ title: '甲', summary: '', slug: '', bodyMarkdown: '' })))

    fireEvent.click(screen.getByRole('button', { name: '保存草稿' }))
    await pass(0)

    expect(api.save.mock.calls.map(([, version, fields]) => [version, fields])).toEqual([
      [1, { title: '', summary: '', slug: '', bodyMarkdown: '' }],
    ])
    expect(status()).toHaveTextContent('已保存')
    expect(screen.queryByText('先写点内容再保存')).toBeNull()
  })

  it('空白文章点保存草稿 / 其实没建成：不建空草稿，提示先写内容', async () => {
    await loseCreate()

    fireEvent.click(screen.getByRole('button', { name: '保存草稿' }))
    await pass(0)

    expect(screen.getByText('先写点内容再保存')).toBeInTheDocument()
    expect(api.create).toHaveBeenCalledTimes(1)
    expect(api.save).not.toHaveBeenCalled()
  })

  it('空白文章点保存草稿 / 写了又删掉、什么都没发过：提示，不发请求', async () => {
    await open(null)
    api.get.mockClear()
    type('标题', '甲')
    type('标题', '')

    fireEvent.click(screen.getByRole('button', { name: '保存草稿' }))
    await pass(60_000)

    expect(screen.getByText('先写点内容再保存')).toBeInTheDocument()
    expect(api.get).not.toHaveBeenCalled()
    expect(api.create).not.toHaveBeenCalled()
  })
})

describe('正在编辑的草稿已被删除', () => {
  it('另一台设备删掉后另存 / 选之前备份留着，另存后换新编号并删旧备份', async () => {
    api.get.mockResolvedValue(found(post()))
    api.save.mockResolvedValue(failed({ kind: 'not_found' }))
    await open(ID)
    type('标题', '手机上写的')
    await pass(60_000)
    expect(screen.getByRole('alert')).toHaveTextContent('这篇草稿已经删除')
    expect(readBackup(ID)).toMatchObject({ title: '手机上写的' })
    expect(api.create).not.toHaveBeenCalled()

    api.create.mockResolvedValueOnce(failed({ kind: 'network' }))
    click('另存为新草稿')
    await pass(0)
    expect(
      screen.getByText('保存失败：网络断开了。内容还在，联网后点“另存为新草稿”。'),
    ).toBeVisible()
    expect(readBackup(ID)).toMatchObject({ title: '手机上写的' })
    expect(address()).toBe(`/write/edit?id=${ID}`)
    click('另存为新草稿')
    await pass(0)

    const id = new URLSearchParams(window.location.search).get('id')!
    expect(id).not.toBe(ID)
    expect(address()).toBe(`/write/edit?id=${id}`)
    expect(api.create).toHaveBeenLastCalledWith(
      id,
      expect.objectContaining({ title: '手机上写的' }),
    )
    expect(status()).toHaveTextContent('已保存')
    expect(screen.queryByRole('alert')).toBeNull()
    expect(backupKeys().length).toBe(0)
  })

  it('写请求的频率上限 / 另存为新草稿太快：写明几秒后再试，不说会自动再保存', async () => {
    api.get.mockResolvedValue(found(post()))
    api.save.mockResolvedValue(failed({ kind: 'not_found' }))
    await open(ID)
    type('标题', '手机上写的')
    await pass(3000)
    api.create.mockResolvedValue(failed({ kind: 'too_fast', seconds: 40 }))

    click('另存为新草稿')
    await pass(0)

    expect(screen.getByText('保存失败：操作太快，40 秒后再试')).toBeVisible()
    expect(field('标题').value).toBe('手机上写的')
  })

  it('丢弃 / 删掉本机备份，回到列表，不再问', async () => {
    api.get.mockResolvedValue(found(post()))
    api.save.mockResolvedValue(failed({ kind: 'not_found' }))
    await open(ID)
    type('标题', '手机上写的')
    await pass(3000)
    expect(asked()).toBe(true)
    const replace = watchLeaving()
    click('丢弃本机内容')
    answer('丢弃')

    expect(replace.mock.calls).toEqual([['/write']])
    expect(backupKeys().length).toBe(0)
    expect(asked()).toBe(false)
    expect(api.create).not.toHaveBeenCalled()
  })

  it('丢弃前确认 / 「丢弃本机内容」：写明标题，点「先不丢弃」留在原处', async () => {
    writeBackup(ID, backup())
    await open(ID)
    const replace = watchLeaving()
    click('丢弃本机内容')
    expect(screen.getByRole('dialog')).toHaveTextContent('“没保存的标题”丢弃后找不回来。')
    answer('先不丢弃')

    expect(replace).not.toHaveBeenCalled()
    expect(readBackup(ID)).toEqual(backup())
    expect(field('标题')).toHaveValue('没保存的标题')
  })

  it('关掉页面后再打开 / 仍显示备份内容与两个选项，不自动重建', async () => {
    writeBackup(ID, backup())
    await open(ID)
    await pass(60_000)

    expect(screen.getByRole('alert')).toHaveTextContent('这篇草稿已经删除')
    expect(field('标题')).toHaveValue('没保存的标题')
    expect(screen.queryByText('文章不存在')).toBeNull()
    expect(screen.queryByRole('button', { name: '恢复' })).toBeNull()
    expect(api.create).not.toHaveBeenCalled()
    expect(readBackup(ID)).toEqual(backup({ tags: [], language: 'zh' }))

    click('另存为新草稿')
    await pass(0)
    expect(api.create).toHaveBeenCalledTimes(1)
    expect(backupKeys().length).toBe(0)
  })

  it('正在编辑的草稿已被删除 / 全空时点「另存为新草稿」：提示先写内容，不建草稿', async () => {
    api.get.mockResolvedValue(found(post()))
    api.save.mockResolvedValue(failed({ kind: 'not_found' }))
    await open(ID)
    for (const name of ['标题', '摘要', '地址', '正文（Markdown）']) type(name, '')
    await pass(3000)
    click('另存为新草稿')
    await pass(0)

    expect(screen.getByText('先写点内容再保存')).toBeInTheDocument()
    expect(api.create).not.toHaveBeenCalled()
    type('标题', '写了')
    expect(screen.queryByText('先写点内容再保存')).toBeNull()
    click('另存为新草稿')
    await pass(0)
    expect(api.create).toHaveBeenCalledTimes(1)
  })

  it('正在编辑的草稿已被删除 / 从没改动过、发布时才得知：内容也备份下来', async () => {
    api.get.mockResolvedValue(found(post()))
    api.publish.mockResolvedValue(failed({ kind: 'not_found' }))
    await open(ID)
    click('发布')
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '发布' }))
    await pass(1000)

    expect(readBackup(ID)).toMatchObject({ title: '示例', baseVersion: 1 })
  })
})

describe('预览', () => {
  const heading = () => screen.getAllByRole('heading', { level: 1 }).map((h) => h.textContent)
  const bodyShown = () => document.querySelector('[data-post-body]')
  const card = () => screen.getByRole('button', { name: /^保存/ }).parentElement!
  /** The one in the card of buttons; a narrow screen shows the switch at the top instead. */
  const cardPreview = () => within(card()).getByRole('button', { name: '预览' })
  const pressed = () =>
    screen
      .getAllByRole('button')
      .filter((each) => each.getAttribute('aria-pressed') === 'true')
      .map((each) => each.textContent)

  async function preview() {
    fireEvent.click(cardPreview())
    await vi.dynamicImportSettled()
    await pass(0)
  }

  it('按文章状态提供操作 / 「预览」排在主要按钮之后', async () => {
    api.get.mockResolvedValue(found(post()))
    await open(ID)

    expect(
      within(card())
        .getAllByRole('button')
        .map((each) => each.textContent),
    ).toEqual(['发布', '预览', '保存草稿', '删除草稿'])
  })

  it('预览 / 先保存再显示，阅读时长取自保存结果；返回后输入框还是原来那个', async () => {
    api.get.mockResolvedValue(found(post()))
    api.save.mockImplementation(async (id: string, version: number, fields: PostFields) =>
      found(post({ id, ...fields, version: version + 1, readingMinutes: 7 })),
    )
    await open(ID)
    type('标题', '改过的')
    const input = field('标题')
    expect(pressed()).toEqual(['编辑'])
    await preview()

    expect(api.save).toHaveBeenCalledTimes(1)
    expect(heading()).toEqual(['改过的'])
    expect(document.body).toHaveTextContent('约 7 分钟读完')
    expect(screen.queryByText('尚未保存')).toBeNull()
    expect(input).not.toBeVisible()
    expect(pressed()).toEqual(['预览'])

    click('返回编辑')
    expect(heading()).toEqual(['编辑文章'])
    expect(field('标题')).toBe(input)
    expect(input).toHaveValue('改过的')
    expect(bodyShown()).toBeNull()
  })

  it('预览 / 顶部的「编辑」「预览」也能切换', async () => {
    api.get.mockResolvedValue(found(post()))
    await open(ID)
    const [top] = screen.getAllByRole('button', { name: '预览' })
    fireEvent.click(top!)
    await vi.dynamicImportSettled()
    await pass(0)
    expect(heading()).toEqual(['示例'])

    click('编辑')
    expect(heading()).toEqual(['编辑文章'])
  })

  it('预览时保存失败 / 显示当前输入与「尚未保存」，不显示阅读时长，返回后内容不变', async () => {
    api.get.mockResolvedValue(found(post()))
    api.save.mockResolvedValue(failed({ kind: 'network' }))
    await open(ID)
    type('正文（Markdown）', '断网写的')
    await preview()

    expect(bodyShown()).toHaveTextContent('断网写的')
    expect(screen.getByRole('status')).toHaveTextContent('尚未保存')
    expect(document.body).not.toHaveTextContent('分钟读完')

    click('返回编辑')
    expect(field('正文（Markdown）')).toHaveValue('断网写的')
    expect(screen.getByRole('alert')).toHaveTextContent('网络断开了')
  })

  it('预览 / 内容已在别处改过、还没选：仍显示这里的内容', async () => {
    api.get.mockResolvedValueOnce(found(post()))
    await open(ID)
    api.get.mockResolvedValue(found(post({ bodyMarkdown: '别处的', version: 5 })))
    api.save.mockResolvedValue(
      failed({ kind: 'conflict', version: 5, savedAt: '2026-12-28T00:00:00Z', status: 'draft' }),
    )
    type('正文（Markdown）', '这里的')
    await preview()

    expect(bodyShown()).toHaveTextContent('这里的')
    expect(screen.getByRole('status')).toHaveTextContent('尚未保存')
    click('返回编辑')
    expect(screen.getByRole('button', { name: '用本机内容覆盖' })).toBeInTheDocument()
  })

  it('预览 / 空白的新文章：显示「尚未保存」，不建草稿', async () => {
    await open(null)
    await preview()

    expect(screen.getByRole('status')).toHaveTextContent('尚未保存')
    expect(bodyShown()).toBeInTheDocument()
    expect(api.create).not.toHaveBeenCalled()
  })

  it('未保存内容的本机备份 / 还没选恢复或丢弃时「预览」不可用', async () => {
    api.get.mockResolvedValue(found(post()))
    writeBackup(ID, {
      ...post({ bodyMarkdown: '本机的' }),
      baseVersion: 1,
      changedAt: '2026-12-27T14:00:00Z',
    })
    await open(ID)

    for (const each of screen.getAllByRole('button', { name: '预览' })) expect(each).toBeDisabled()
  })
})

describe('按钮消失后焦点在标题上', () => {
  const heading = () => screen.getByRole('heading', { level: 1 })
  const button = (name: string) => screen.getAllByRole('button', { name }).at(-1)!
  /** By the keyboard: the button has the focus when it is used. */
  const press = (name: string) => {
    button(name).focus()
    fireEvent.click(button(name))
  }
  const BACKUP: Backup = {
    title: '没保存的',
    summary: '',
    slug: '',
    bodyMarkdown: '',
    baseVersion: 1,
    changedAt: '2026-12-27T13:00:00Z',
  }
  const CONFLICT: AdminFailure = {
    kind: 'conflict',
    version: 5,
    savedAt: '2026-12-27T13:30:00Z',
    status: 'draft',
  }

  it('按钮消失后焦点在标题上 / 恢复', async () => {
    api.get.mockResolvedValue(found(post()))
    writeBackup(ID, BACKUP)
    await open(ID)

    press('恢复')

    expect(heading()).toHaveFocus()
    expect(heading()).toHaveAttribute('tabindex', '-1')
  })

  it('按钮消失后焦点在标题上 / 丢弃', async () => {
    api.get.mockResolvedValue(found(post()))
    writeBackup(ID, BACKUP)
    await open(ID)

    press('丢弃')
    answer('丢弃')

    expect(heading()).toHaveFocus()
  })

  it.each(['用本机内容覆盖', '改用别处的版本'])('按钮消失后焦点在标题上 / %s', async (choice) => {
    api.get.mockResolvedValueOnce(found(post())).mockResolvedValue(found(post({ version: 5 })))
    api.save.mockResolvedValueOnce(failed(CONFLICT))
    await open(ID)
    type('标题', '这里写的')
    await pass(3000)

    press(choice)
    await pass(0)

    expect(screen.queryByRole('button', { name: choice })).toBeNull()
    expect(heading()).toHaveFocus()
  })

  it('按钮消失后焦点在标题上 / 读取失败后重试：读取中与读出来之后都在', async () => {
    let arrive!: (value: unknown) => void
    api.get
      .mockResolvedValueOnce(failed({ kind: 'network' }))
      .mockReturnValue(new Promise((resolve) => (arrive = resolve)))
    await open(ID)

    press('重试')
    expect(heading()).toHaveFocus()
    arrive(found(post()))
    await pass(0)

    expect(field('标题')).toHaveValue('示例')
    expect(heading()).toHaveFocus()
  })

  it('按钮消失后焦点在标题上 / 平常打开时不动焦点', async () => {
    api.get.mockResolvedValue(found(post()))

    await open(ID)

    expect(document.body).toHaveFocus()
  })

  it('按钮消失后焦点在标题上 / 保存时身份没确认，重试', async () => {
    api.get.mockResolvedValue(found(post()))
    api.save.mockResolvedValueOnce(failed({ kind: 'auth_unavailable' }))
    await open(ID)
    type('标题', '改过')
    await pass(3000)

    press('重试')
    await pass(0)

    expect(status()).toHaveTextContent('已保存')
    expect(heading()).toHaveFocus()
  })

  it('按钮消失后焦点在标题上 / 下线', async () => {
    api.get.mockResolvedValue(found(post({ status: 'published', publicSlug: 'my-post' })))
    api.unpublish.mockResolvedValue(
      found(post({ status: 'unpublished', publicSlug: 'my-post', version: 2 })),
    )
    await open(ID)

    press('下线')
    answer('下线')
    await pass(0)

    expect(screen.queryByRole('button', { name: '下线' })).toBeNull()
    expect(heading()).toHaveFocus()
  })

  it('进出预览 / 进去在文章标题上，返回在「预览」上', async () => {
    api.get.mockResolvedValue(found(post()))
    await open(ID)

    press('预览')
    await pass(0)
    await vi.waitFor(() => expect(heading()).toHaveTextContent('示例'))
    expect(heading()).toHaveFocus()
    expect(heading()).toHaveAttribute('tabindex', '-1')

    press('返回编辑')
    expect(button('预览')).toHaveFocus()
  })

  it('进出预览 / 用顶部的切换按钮时焦点留在它上面', async () => {
    api.get.mockResolvedValue(found(post()))
    await open(ID)
    const [preview] = screen.getAllByRole('button', { name: '预览' })
    preview!.focus()
    fireEvent.click(preview!)
    await pass(0)
    await vi.waitFor(() => expect(heading()).toHaveTextContent('示例'))
    expect(preview).toHaveFocus()

    press('编辑')

    expect(screen.getByRole('button', { name: '编辑' })).toHaveFocus()
  })
})

async function openIn(lang: Lang, id: string | null = ID) {
  window.history.replaceState(null, '', id ? `/write/edit?id=${id}` : '/write/edit')
  const view = renderIn(lang, <Editor authUrl="https://curryxu.com" />)
  await pass(0)
  return view
}

describe('切换语言不影响稿子', () => {
  it('切换语言不影响稿子 / 写到一半切换：同一个正文框，内容、选区、焦点不变，不重新读取', async () => {
    api.get.mockResolvedValue(found(post()))
    const { switchTo } = await openIn('zh')
    const body = field('正文（Markdown）')
    act(() => body.focus())
    keystroke(body, '一二三四五六', 6)
    body.setSelectionRange(1, 4)

    switchTo('en')

    expect(field('Body (Markdown)')).toBe(body)
    expect(body).toHaveValue('一二三四五六')
    expect([body.selectionStart, body.selectionEnd]).toEqual([1, 4])
    expect(body).toHaveFocus()
    expect(api.get).toHaveBeenCalledTimes(1)
  })

  it('切换语言不影响稿子 / 自动保存时机不变：停打 1 秒后换语言，第 3 秒恰好保存 1 次', async () => {
    api.get.mockResolvedValue(found(post()))
    const { switchTo } = await openIn('zh')
    type('标题', '改过')
    await pass(1000)

    switchTo('en')

    await pass(1999)
    expect(api.save).not.toHaveBeenCalled()
    await pass(1)
    await pass(5000)
    expect(api.save.mock.calls).toEqual([[ID, 1, expect.objectContaining({ title: '改过' })]])
  })

  it('切换语言不影响稿子 / 冲突与恢复提示：冲突面板换语言后只读正文框还是原来那个', async () => {
    api.get
      .mockResolvedValueOnce(found(post()))
      .mockResolvedValue(found(post({ bodyMarkdown: '别处写的', version: 2 })))
    api.save.mockResolvedValueOnce(failed({ kind: 'conflict' } as AdminFailure))
    const { switchTo } = await openIn('zh')
    type('正文（Markdown）', '本机写的')
    await pass(3000)
    const theirs = screen.getByRole('textbox', { name: '正文 别处版本' })
    const mine = screen.getByRole('textbox', { name: '正文 本机内容' })

    switchTo('en')

    expect(screen.getByRole('textbox', { name: 'Body Other version' })).toBe(theirs)
    expect(screen.getByRole('textbox', { name: 'Body Mine' })).toBe(mine)
    click('Overwrite with mine')
    await pass(0)
    expect(api.save).toHaveBeenLastCalledWith(
      ID,
      2,
      expect.objectContaining({ bodyMarkdown: '本机写的' }),
    )
  })

  it('切换语言不影响稿子 / 冲突与恢复提示：恢复提示换语言后，恢复仍是那一份', async () => {
    writeBackup(ID, backup())
    api.get.mockResolvedValue(found(post()))
    const { switchTo } = await openIn('zh')

    switchTo('en')

    expect(screen.getByRole('alert')).toHaveTextContent(
      'There’s unsaved work on this device, last changed 2026-12-27 22:05. ' +
        'Restore it to keep writing. If you discard it, it can’t be recovered.',
    )
    expect(screen.getByRole('button', { name: 'Discard' })).toBeInTheDocument()
    click('Restore')
    expect(field('Title')).toHaveValue('没保存的标题')
  })
})

describe('切换语言不影响稿子：换语言后的冲突选择', () => {
  it('切换语言不影响稿子 / 冲突与恢复提示：换语言后“改用别处的版本”效果不变', async () => {
    api.get
      .mockResolvedValueOnce(found(post()))
      .mockResolvedValue(found(post({ title: '甲', version: 2 })))
    api.save.mockResolvedValueOnce(failed({ kind: 'conflict' } as AdminFailure))
    const { switchTo } = await openIn('zh')
    type('标题', '乙')
    await pass(3000)
    expect(readBackup(ID)).toMatchObject({ title: '乙' })

    switchTo('en')
    click('Use the other version')
    await pass(60_000)

    expect(field('Title')).toHaveValue('甲')
    expect(screen.queryByRole('button', { name: 'Use the other version' })).toBeNull()
    expect(backupKeys().length).toBe(0)
    expect(api.save).toHaveBeenCalledTimes(1)
  })
})

describe('切换语言不影响稿子：确认框与离开提醒', () => {
  it('写作页面的英文界面 / 离开未保存的页面：问的句子是当前语言的，保存照常', async () => {
    api.get.mockResolvedValue(found(post()))
    const ask = vi.fn(() => false)
    vi.stubGlobal('confirm', ask)
    const { switchTo } = await openIn('zh')
    type('标题', '改过')
    await pass(1000)

    switchTo('en')
    const link = document.body.appendChild(document.createElement('a'))
    link.href = '/'
    fireEvent.click(link)
    link.remove()

    expect(ask.mock.calls).toEqual([['You have unsaved work. Leave this page?']])
    await pass(2000)
    expect(api.save).toHaveBeenCalledTimes(1)
  })

  it('切换语言不影响稿子 / 确认框开着时账号答复到达：丢弃框仍开着，丢的是那一份', async () => {
    writeBackup(ID, backup({ title: '没保存的 {time}' }))
    api.get.mockResolvedValue(found(post()))
    const { switchTo } = await openIn('zh')
    click('丢弃')
    const box = screen.getByRole('dialog')

    switchTo('en')

    expect(screen.getByRole('dialog')).toBe(box)
    expect(box).toHaveAccessibleName('Discard unsaved work?')
    expect(box).toHaveTextContent('“没保存的 {time}” can’t be recovered after it’s discarded.')
    expect(within(box).getByText('没保存的 {time}')).toHaveAttribute('lang', 'zh-CN')
    expect(readBackup(ID)).not.toBeNull()
    fireEvent.click(within(box).getByRole('button', { name: 'Discard' }))
    await pass(0)
    expect(readBackup(ID)).toBeNull()
  })
})

describe('写作页面的英文界面', () => {
  it('写作页面的英文界面 / 列表与编辑页：标题、输入框、提示与按钮', async () => {
    api.get.mockResolvedValue(
      found(post({ status: 'published', publicSlug: 'my-post', hasUnpublishedChanges: true })),
    )
    await openIn('en')

    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Edit published post')
    for (const name of ['Title', 'Summary', 'Address', 'Body (Markdown)']) {
      expect(field(name)).toHaveAttribute('lang', 'zh-CN')
    }
    for (const name of [
      'Edit',
      'Preview',
      'Save changes',
      'Update',
      'Discard changes',
      'Unpublish',
    ]) {
      expect(screen.getAllByRole('button', { name }).length).toBeGreaterThan(0)
    }
    expect(field('Address')).toHaveAccessibleDescription(
      'blog.curryxu.com/posts/my-post/ · lowercase letters, numbers and hyphens only',
    )
    expect(
      screen.getByText(
        'Readers still see the old version. Select “Update” to replace it with what’s here.',
      ),
    ).toBeInTheDocument()
    type('Address', 'new-one')
    expect(field('Address')).toHaveAccessibleDescription(
      'The current address is /posts/my-post/. “Update” switches to the new one, and the old one redirects to it.',
    )
  })

  it('写作页面的英文界面 / 没填地址时的示例地址', async () => {
    await openIn('en', null)

    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Edit post')
    expect(field('Address')).toHaveAccessibleDescription(
      'blog.curryxu.com/posts/your-address/ · lowercase letters, numbers and hyphens only',
    )
  })

  it('写作页面的英文界面 / 超长的说明随语言换', async () => {
    api.get.mockResolvedValue(found(post()))
    const { switchTo } = await openIn('zh')
    type('标题', '长'.repeat(121))
    expect(field('标题')).toHaveAccessibleDescription('现在有 121 个字符，最多 120 个')

    switchTo('en')

    expect(field('Title')).toHaveAccessibleDescription('121 characters; the limit is 120')
  })

  it('写作页面的英文界面 / 正文超长：英文上限写 100,000，实际字数与中文不加分隔', async () => {
    api.get.mockResolvedValue(found(post()))
    const { switchTo } = await openIn('en')
    type('Body (Markdown)', 'a'.repeat(100_001))

    expect(field('Body (Markdown)')).toHaveAccessibleDescription(
      '100001 characters; the limit is 100,000',
    )
    switchTo('zh')
    expect(field('正文（Markdown）')).toHaveAccessibleDescription(
      '现在有 100001 个字符，最多 100000 个',
    )
  })

  it.each([
    [{ kind: 'not_found' } as const, 'Post not found', 'Back to posts', 'link'],
    [{ kind: 'network' } as const, 'This post can’t be loaded', 'Try again', 'button'],
  ])('写作页面的英文界面 / 读不到文章：%o', async (failure, text, name, role) => {
    api.get.mockResolvedValue(failed(failure))

    await openIn('en')

    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Edit post')
    expect(screen.getByText(text)).toBeInTheDocument()
    expect(screen.getByRole(role, { name })).toBeInTheDocument()
  })

  it('写作页面的英文界面 / 正在读取', async () => {
    api.get.mockReturnValue(new Promise(() => {}))
    await openIn('en')
    await pass(1001)

    expect(screen.getByText('Loading…')).toBeInTheDocument()
  })

  it('写作页面的英文界面 / 另存空白内容时的提示', async () => {
    writeBackup(ID, backup({ title: '', summary: '', slug: '', bodyMarkdown: '' }))
    await openIn('en')
    click('Save as a new draft')

    expect(screen.getByText('Write something before saving')).toBeInTheDocument()
  })
})

describe('服务器原因用界面语言', () => {
  it('服务器原因用界面语言 / 显示后再切换：字段下与按钮旁一起换，没有新请求', async () => {
    api.get.mockResolvedValue(found(post()))
    api.save.mockResolvedValue(
      failed({
        kind: 'validation',
        errors: [{ field: 'slug', code: 'slug_taken', message: '这个地址已被使用' }],
      }),
    )
    const { switchTo } = await openIn('zh')
    type('地址', 'taken')
    await pass(3000)
    expect(screen.getByText('地址：这个地址已被使用')).toBeInTheDocument()
    expect(field('地址')).toHaveAccessibleDescription(/这个地址已被使用/)
    const requests = [api.get.mock.calls.length, api.save.mock.calls.length]

    switchTo('en')

    expect(screen.getByText('Address: This address is already taken')).toBeInTheDocument()
    expect(field('Address')).toHaveAccessibleDescription(/^This address is already taken /)
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Couldn’t save: Some fields need fixing. It will save again once you fix them.',
    )
    expect([api.get.mock.calls.length, api.save.mock.calls.length]).toEqual(requests)
  })
})

describe('预览用作者的界面语言', () => {
  const BODY = '## 一\n\n## 二\n\n## 三\n\n```bash\nexit 0\n```'

  it('预览用作者的界面语言 / 英文预览与预览中切换；作者写的内容不翻译 / 英文界面编辑中文文章', async () => {
    api.get.mockResolvedValue(found(post({ bodyMarkdown: BODY })))
    const { switchTo } = await openIn('en')
    fireEvent.click(screen.getAllByRole('button', { name: 'Preview' })[0]!)
    await vi.dynamicImportSettled()
    await pass(0)

    const body = document.querySelector<HTMLElement>('[data-post-body]')!
    const title = screen.getByRole('heading', { level: 1, name: '示例' })
    const section = within(body).getByRole('heading', { name: '一' })
    const code = body.querySelector('code')!
    expect(screen.getByRole('navigation', { name: 'Contents' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Copy' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Back to editing' })).toBeInTheDocument()
    expect(screen.getByText(/^This is a preview only you can see\./)).toBeInTheDocument()
    expect([title.lang, body.lang, code.lang]).toEqual(['zh-CN', 'zh-CN', 'zh-CN'])

    switchTo('zh')

    expect(screen.getByRole('navigation', { name: '目录' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '复制' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '返回编辑' })).toBeInTheDocument()
    expect(screen.getByText(/^这是预览，只有你看得到。/)).toBeInTheDocument()
    expect(document.querySelector('[data-post-body]')).toBe(body)
    expect(within(body).getByRole('heading', { name: '一' })).toBe(section)
    expect(body.querySelector('code')).toBe(code)
    expect(code).toHaveTextContent('exit 0')
    expect(api.get).toHaveBeenCalledTimes(1)
    expect(api.save).not.toHaveBeenCalled()
  })
})

describe('恢复标签', () => {
  it('恢复标签 / 没有 tags 的旧备份与服务器其余相同：静默丢弃', async () => {
    const server = post({ tags: ['示例'] })
    const { title, summary, slug, bodyMarkdown } = server
    writeBackup(ID, backup({ title, summary, slug, bodyMarkdown }))
    api.get.mockResolvedValue(found(server))
    await open(ID)

    expect(screen.queryByRole('button', { name: '恢复' })).not.toBeInTheDocument()
    expect(backupKeys()).toEqual([])
  })

  it('恢复标签 / 恢复没有 tags 的旧备份：保存不清掉当前标签', async () => {
    api.get.mockResolvedValue(found(post({ tags: ['示例'] })))
    api.save.mockImplementation(async (_, version, fields) =>
      found(post({ ...fields, tags: ['示例'], version: version + 1 })),
    )
    writeBackup(ID, backup())
    await open(ID)
    click('恢复')
    await pass(3000)

    expect(api.save).toHaveBeenCalledTimes(1)
    expect(Object.keys(api.save.mock.calls[0]![2])).not.toContain('tags')
    expect(backupKeys()).toEqual([])
  })

  it('恢复标签 / 带标签的备份恢复后带标签保存', async () => {
    api.get.mockResolvedValue(found(post()))
    api.save.mockImplementation(async (_, version, fields) =>
      found(post({ ...fields, version: version + 1 })),
    )
    writeBackup(ID, backup({ tags: ['示例'] }))
    await open(ID)
    click('恢复')
    await pass(3000)

    expect(api.save.mock.calls[0]![2]).toMatchObject({ tags: ['示例'] })
  })
})

describe('回应里没有标签时的备份', () => {
  it.each([
    ['带着标签', ['示例']],
    ['标签删空了', []],
  ])('I4 备份%s、服务器没报标签：不当成一样丢掉', async (_, tags) => {
    const { title, summary, slug, bodyMarkdown } = post()
    writeBackup(ID, backup({ title, summary, slug, bodyMarkdown, tags }))
    const unreported = post()
    delete unreported.tags
    api.get.mockResolvedValue(found(unreported))
    await open(ID)

    expect(screen.getByRole('button', { name: '恢复' })).toBeInTheDocument()
    expect(readBackup(ID)?.tags).toEqual(tags)
  })
})

describe('编辑页里的标签', () => {
  const tagBox = () => screen.getByRole<HTMLInputElement>('textbox', { name: '标签' })
  const focus = (element: HTMLElement) => act(() => element.focus())
  function typeTag(value: string) {
    focus(tagBox())
    fireEvent.change(tagBox(), { target: { value } })
  }
  const confirm = () =>
    fireEvent.click(within(screen.getByRole('dialog')).getAllByRole('button')[1]!)
  const published = post({
    status: 'published',
    publicSlug: 'my-post',
    hasUnpublishedChanges: true,
  })

  it('编辑标签 / 标签在摘要与地址之间', async () => {
    api.get.mockResolvedValue(found(post()))
    await open(ID)

    const inOrder = screen.getAllByRole('textbox').map((box) => box.id)
    const at = (element: HTMLElement) => inOrder.indexOf(element.id)
    expect(at(tagBox())).toBe(at(field('摘要')) + 1)
    expect(at(field('地址'))).toBe(at(tagBox()) + 1)
  })

  it('编辑标签 / 加上的标签随自动保存发出，删掉后同样', async () => {
    api.get.mockResolvedValue(found(post()))
    await open(ID)

    typeTag('示例')
    fireEvent.keyDown(tagBox(), { key: 'Enter' })
    await pass(3000)
    expect(api.save).toHaveBeenLastCalledWith(ID, 1, expect.objectContaining({ tags: ['示例'] }))

    fireEvent.click(screen.getByRole('button', { name: '删除标签 示例' }))
    await pass(3000)
    expect(api.save).toHaveBeenLastCalledWith(ID, 2, expect.objectContaining({ tags: [] }))
  })

  it.each([
    ['发布', '焦点移到按钮上', post(), true],
    ['发布', '焦点没有移走', post(), false],
    ['更新', '焦点移到按钮上', published, true],
    ['更新', '焦点没有移走', published, false],
  ])('编辑标签 / 没添加的文字直接点「%s」（%s）也发出去', async (name, _, opened, moves) => {
    api.get.mockResolvedValue(found(opened))
    api.save.mockImplementation(async (id: string, version: number, fields: PostFields) =>
      found({ ...opened, id, ...fields, version: version + 1 }),
    )
    api.publish.mockResolvedValue(found(post({ status: 'published', version: 3 })))
    await open(ID)

    typeTag('示例')
    const clicked = screen.getByRole('button', { name })
    if (moves) focus(clicked)
    fireEvent.click(clicked)
    confirm()
    await pass(0)

    expect(api.save).toHaveBeenCalledWith(ID, 1, expect.objectContaining({ tags: ['示例'] }))
    expect(api.publish).toHaveBeenCalledWith(ID, 2)
    expect(api.save.mock.invocationCallOrder[0]!).toBeLessThan(
      api.publish.mock.invocationCallOrder[0]!,
    )
  })

  it('用过的标签只给作者 / 进编辑页读一次，点选后加上', async () => {
    api.get.mockResolvedValue(found(post()))
    api.tags.mockResolvedValue({ ok: true, data: { items: ['FastAPI'] } })
    await open(ID)

    fireEvent.click(screen.getByRole('button', { name: 'FastAPI' }))
    await pass(3000)

    expect(screen.getByRole('button', { name: '删除标签 FastAPI' })).toBeInTheDocument()
    expect(api.tags).toHaveBeenCalledTimes(1)
  })

  it('用过的标签只给作者 / 列表读不到时照常添加', async () => {
    api.get.mockResolvedValue(found(post()))
    api.tags.mockResolvedValue(failed({ kind: 'network' }))
    await open(ID)

    typeTag('示例')
    fireEvent.keyDown(tagBox(), { key: 'Enter' })

    expect(screen.getByRole('button', { name: '删除标签 示例' })).toBeInTheDocument()
    expect(screen.getByText('用过的标签读不出来')).toBeInTheDocument()
  })

  it('编辑标签 / 还在读用过的标签时不说读不出来', async () => {
    api.get.mockResolvedValue(found(post()))
    api.tags.mockReturnValue(new Promise(() => {}))
    await open(ID)

    expect(screen.queryByText('用过的标签读不出来')).toBeNull()
  })

  it('编辑标签 / 有没处理的本机备份时不能改标签', async () => {
    api.get.mockResolvedValue(found(post()))
    writeBackup(ID, {
      title: '没保存的话',
      summary: '一句话',
      slug: 'my-post',
      bodyMarkdown: '## 小标题',
      baseVersion: 1,
      changedAt: '2026-12-27T13:00:00Z',
    })
    await open(ID)

    expect(tagBox()).toHaveAttribute('readonly')
  })

  const clean = post({ status: 'published', publicSlug: 'my-post' })
  async function openClean(tags: string[] = []) {
    const opened = { ...clean, tags }
    api.get.mockResolvedValue(found(opened))
    api.save.mockImplementation(async (id: string, version: number, fields: PostFields) =>
      found({ ...opened, id, ...fields, version: version + 1, hasUnpublishedChanges: true }),
    )
    api.publish.mockResolvedValue(found({ ...opened, version: 3 }))
    await open(ID)
  }
  const update = () => screen.getByRole('button', { name: '更新' })

  it.each([
    ['焦点移到按钮上', true],
    ['焦点没有移走', false],
  ])('编辑标签 / 没有未更新的修改时打了标签也能直接点「更新」（%s）', async (_, moves) => {
    await openClean()
    expect(update()).toBeDisabled()

    typeTag('示例')
    expect(update()).toBeEnabled()
    if (moves) focus(update())
    fireEvent.click(update())
    confirm()
    await pass(0)

    expect(api.save).toHaveBeenCalledWith(ID, 1, expect.objectContaining({ tags: ['示例'] }))
    expect(api.publish).toHaveBeenCalledWith(ID, 2)
  })

  it.each([
    ['重复', ['示例'], '示例'],
    ['超长', [], 'a'.repeat(31)],
    ['第六个', ['1', '2', '3', '4', '5'], '6'],
  ])('编辑标签 / 放不进的文字（%s）不让「更新」可点', async (_, tags, value) => {
    await openClean(tags)

    typeTag(value)
    expect(update()).toBeDisabled()
    fireEvent.click(update())

    expect(screen.queryByRole('dialog')).toBeNull()
    expect(tagBox()).toHaveValue(value)
  })

  it('编辑标签 / 组字中直接点「更新」而焦点没走，不弹确认', async () => {
    await openClean()
    focus(tagBox())
    fireEvent.compositionStart(tagBox())
    fireEvent.change(tagBox(), { target: { value: 'biaoq' } })

    fireEvent.click(update())

    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('编辑标签 / 按下「更新」到松开之间页面不动', async () => {
    await openClean()
    typeTag('示例')

    fireEvent.mouseDown(update())
    focus(update())

    expect(screen.queryByRole('button', { name: '删除标签 示例' })).toBeNull()
    expect(screen.queryByText(zh.oldContentShown)).toBeNull()
    fireEvent.mouseUp(update())
    fireEvent.click(update())
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    // Added now, so the tip that must not move the button during the press is there.
    expect(screen.getByText(zh.oldContentShown)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '删除标签 示例', hidden: true })).toBeInTheDocument()
  })

  it('编辑标签 / 没添加的文字也让离开前先问', async () => {
    api.get.mockResolvedValue(found(post()))
    await open(ID)
    const leaving = () => {
      const event = new Event('beforeunload', { cancelable: true })
      window.dispatchEvent(event)
      return event.defaultPrevented
    }
    expect(leaving()).toBe(false)

    typeTag('示例')

    expect(leaving()).toBe(true)
  })

  it('编辑标签 / 页面转入后台时添加，并写进本机备份', async () => {
    api.get.mockResolvedValue(found(post()))
    await open(ID)
    typeTag('示例')

    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    act(() => void document.dispatchEvent(new Event('visibilitychange', { bubbles: true })))

    expect(readBackup(ID)?.tags).toEqual(['示例'])
  })

  it('编辑标签 / 服务器拒绝标签时原因写在标签下', async () => {
    api.get.mockResolvedValue(found(post()))
    api.save.mockResolvedValue(
      failed({ kind: 'validation', errors: [{ field: 'tags', code: 'too_long' }] as never }),
    )
    await open(ID)

    typeTag('示例')
    fireEvent.keyDown(tagBox(), { key: 'Enter' })
    await pass(3000)

    expect(tagBox()).toHaveAccessibleDescription('最多 30 个字符')
    // The hint by the input is no live region: the alert by the buttons reads the reason out.
    expect(screen.getByRole('alert')).toHaveTextContent('标签：最多 30 个字符')
  })
})

describe('未保存内容的本机备份：文章语言', () => {
  const same = ({ title, summary, slug, bodyMarkdown, tags }: AdminPost) => ({
    ...{ title, summary, slug, bodyMarkdown, tags: tags! },
    ...{ baseVersion: 1, changedAt: '2026-12-27T13:00:00.000Z' },
  })
  const offered = () => screen.queryByRole('button', { name: '恢复' }) !== null
  const restore = () => fireEvent.click(screen.getByRole('button', { name: '恢复' }))

  it('旧的本机备份 / 没有语言而其余与英文文章相同：静默丢弃', async () => {
    const server = post({ language: 'en' })
    writeBackup(ID, same(server))
    api.get.mockResolvedValue(found(server))
    await open(ID)

    expect(offered()).toBe(false)
    expect(readBackup(ID)).toBeNull()
  })

  it('恢复文章语言 / 只差语言的备份：让作者选，恢复后带英文保存', async () => {
    writeBackup(ID, { ...same(post()), language: 'en' })
    api.get.mockResolvedValue(found(post()))
    await open(ID)
    restore()
    await pass(3000)

    expect(api.save.mock.calls[0]![2]).toMatchObject({ language: 'en' })
    expect(readBackup(ID)).toBeNull()
  })

  it.each(['zh', 'en'] as const)(
    '回应里没有语言 / 备份带着 %s：不当成一样丢掉',
    async (language) => {
      writeBackup(ID, { ...same(post()), language })
      const unreported = post()
      delete unreported.language
      api.get.mockResolvedValue(found(unreported))
      await open(ID)

      expect(offered()).toBe(true)
      expect(readBackup(ID)?.language).toBe(language)
    },
  )
})

describe('编辑页里的文章语言', () => {
  const radio = (name: string) => screen.getByRole<HTMLInputElement>('radio', { name })
  const choose = (name: string) => fireEvent.click(radio(name))
  const neither = () => {
    expect(radio('中文')).not.toBeChecked()
    expect(radio('English')).not.toBeChecked()
  }
  /** As an API from before the language answers. */
  function silent(over: Partial<AdminPost> = {}) {
    const answer = post(over)
    delete answer.language
    return answer
  }
  const panel = () => screen.getByRole('heading', { level: 2, name: '文章语言' }).parentElement!
  const values = () =>
    within(panel())
      .getAllByRole('definition')
      .map((value) => [value.textContent, value.getAttribute('lang')])

  it('选择文章语言 / 新文章默认中文', async () => {
    await open(null)

    expect(radio('中文')).toBeChecked()
    type('标题', '示例')
    await pass(3000)

    expect(radio('中文')).toBeChecked()
    // Left out when zh: that is what the server gives a new post which says nothing.
    expect(api.create.mock.calls[0]![1]).not.toHaveProperty('language')
  })

  it('选择文章语言 / 单选在标题之上', async () => {
    await open(null)

    expect(radio('English').compareDocumentPosition(field('标题'))).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    )
  })

  it('选择文章语言 / 空白新文章只改语言', async () => {
    await open(null)
    choose('English')
    await pass(5000)

    expect(radio('English')).toBeChecked()
    expect(api.create).not.toHaveBeenCalled()
  })

  it('语言参与自动保存与冲突处理 / 改选后自动保存带上语言', async () => {
    api.get.mockResolvedValue(found(post()))
    await open(ID)
    choose('English')
    await pass(3000)

    expect(api.save).toHaveBeenLastCalledWith(ID, 1, expect.objectContaining({ language: 'en' }))
    expect(radio('English')).toBeChecked()
  })

  it('语言随草稿与发布版本走 / 放弃修改', async () => {
    const online = { status: 'published', publicSlug: 'my-post' } as const
    api.get.mockResolvedValue(
      found(post({ ...online, language: 'en', hasUnpublishedChanges: true })),
    )
    api.discard.mockResolvedValue(found(post({ ...online, language: 'zh', version: 2 })))
    await open(ID)
    expect(radio('English')).toBeChecked()

    click('放弃修改')
    answer('放弃修改')
    await pass(60_000)

    expect(radio('中文')).toBeChecked()
    expect(api.save).not.toHaveBeenCalled()
  })

  it('语言参与自动保存与冲突处理 / 两处改语言', async () => {
    api.get
      .mockResolvedValueOnce(found(post({ version: 3 })))
      .mockResolvedValue(found(post({ language: 'en', version: 4 })))
    api.save.mockResolvedValueOnce(
      failed({ kind: 'conflict', version: 4, savedAt: '2026-12-27T14:00:00Z', status: 'draft' }),
    )
    await open(ID)
    type('标题', '乙改的标题')
    await pass(3000)

    expect(values()).toEqual([
      ['English', 'en'],
      ['中文', 'zh-CN'],
    ])
  })

  it('未保存内容的本机备份 / 恢复文章语言', async () => {
    api.get.mockResolvedValue(found(post()))
    writeBackup(ID, backup({ language: 'en' }))
    await open(ID)
    expect(radio('中文')).toBeDisabled()
    expect(radio('English')).toBeDisabled()
    click('恢复')

    expect(radio('English')).toBeChecked()
    expect(radio('English')).toBeEnabled()
  })

  it('未保存内容的本机备份 / 旧的本机备份', async () => {
    api.get.mockResolvedValue(found(post({ language: 'en' })))
    writeBackup(ID, backup())
    await open(ID)
    click('恢复')

    expect(radio('English')).toBeChecked()
  })

  it('上线期间新旧版本混用仍能写作 / 回应里没有语言', async () => {
    api.get.mockResolvedValue(found(silent()))
    api.save.mockImplementation(async (_: string, version: number, fields: PostFields) =>
      found(silent({ ...fields, version: version + 1 })),
    )
    await open(ID)
    neither()
    type('标题', '只改标题')
    await pass(3000)

    expect(api.save).toHaveBeenCalledTimes(1)
    expect(api.save.mock.calls[0]![2]).not.toHaveProperty('language')
    neither()
  })

  it('上线期间新旧版本混用仍能写作 / 语言未知时选「中文」，服务器是英文：两边都显示', async () => {
    api.get
      .mockResolvedValueOnce(found(silent()))
      .mockResolvedValue(found(post({ language: 'en' })))
    await open(ID)
    choose('中文')
    expect(radio('中文')).toBeChecked()
    await pass(3000)

    expect(api.save).not.toHaveBeenCalled()
    expect(values()).toEqual([
      ['English', 'en'],
      ['中文', 'zh-CN'],
    ])
  })

  it('语言参与自动保存与冲突处理 / 不合法的值：错误标在单选上', async () => {
    api.get.mockResolvedValue(found(post()))
    api.save.mockResolvedValue(
      failed({
        kind: 'validation',
        errors: [{ field: 'language', code: 'invalid_format', message: '格式不正确' }],
      }),
    )
    await open(ID)
    choose('English')
    await pass(3000)

    expect(screen.getByRole('group', { name: '文章语言' })).toHaveAccessibleDescription(
      /^服务器出了问题 /,
    )
  })
})

describe('语言与正文明显不符时提醒', () => {
  const english = 'word '.repeat(50)
  const LOOKS_ENGLISH = '正文看起来是英文，文章语言选的是中文'
  const ask = () => fireEvent.click(screen.getByRole('button', { name: '发布' }))
  const reminders = () => within(screen.getByRole('dialog')).queryAllByText(/正文看起来是/)

  async function publishing(from: AdminPost) {
    api.get.mockResolvedValue(found(from))
    api.publish.mockResolvedValue(found({ ...from, status: 'published', version: 2 }))
    await open(ID)
    ask()
  }

  async function publish() {
    answer('发布')
    await pass(0)
    expect(api.publish.mock.calls).toEqual([[ID, 1]])
    expect(api.save).not.toHaveBeenCalled()
  }

  it('语言与正文明显不符时提醒 / 英文正文选着中文：提醒，发布后仍是中文', async () => {
    await publishing(post({ bodyMarkdown: english }))

    expect(reminders().map((line) => line.textContent)).toEqual([LOOKS_ENGLISH])
    await publish()
    expect(screen.getByRole('radio', { name: '中文' })).toBeChecked()
  })

  it('语言与正文明显不符时提醒 / 中文正文夹英文代码与术语：不提醒', async () => {
    const bodyMarkdown = `${'字'.repeat(200)} ${'term '.repeat(20)}\n\n\`\`\`js\n${'const value = other\n'.repeat(100)}\`\`\``
    await publishing(post({ bodyMarkdown }))

    expect(screen.getByRole('dialog')).toHaveTextContent('发布这篇文章？')
    expect(reminders()).toEqual([])
    await publish()
  })

  it('语言与正文明显不符时提醒 / 反过来：中文正文选着英文', async () => {
    await publishing(post({ language: 'en', bodyMarkdown: '字'.repeat(300) }))

    expect(reminders().map((line) => line.textContent)).toEqual([
      '正文看起来是中文，文章语言选的是 English',
    ])
    await publish()
    expect(screen.getByRole('radio', { name: 'English' })).toBeChecked()
  })

  it('语言与正文明显不符时提醒 / 回应里没有语言：不当作中文提醒', async () => {
    const unreported = post({ bodyMarkdown: english })
    delete unreported.language
    await publishing(unreported)

    expect(screen.getByRole('dialog')).toHaveTextContent('发布这篇文章？')
    expect(reminders()).toEqual([])
  })
})

describe('作者写的内容不翻译：标注跟文章语言', () => {
  const NAMES = ['标题', '摘要', '地址', '正文（Markdown）']
  const langs = (names: string[]) => names.map((name) => field(name).lang)

  it('作者写的内容不翻译 / 英文界面编辑中文文章：输入框标 zh-CN，html 是 en', async () => {
    api.get.mockResolvedValue(found(post({ title: '示例文章' })))
    await openIn('en')

    expect(field('Title')).toHaveValue('示例文章')
    expect(langs(['Title', 'Summary', 'Address', 'Body (Markdown)'])).toEqual(
      Array(4).fill('zh-CN'),
    )
    expect(document.documentElement.lang).toBe('en')
  })

  it('作者写的内容不翻译 / 改选后输入框跟着变：立即是 en，文字不变', async () => {
    api.get.mockResolvedValue(found(post()))
    await open(ID)
    const values = () => NAMES.map((name) => field(name).value)
    const before = values()

    fireEvent.click(screen.getByRole('radio', { name: 'English' }))

    expect(langs(NAMES)).toEqual(Array(4).fill('en'))
    expect(values()).toEqual(before)
    expect(api.save).not.toHaveBeenCalled()
  })

  it('作者写的内容不翻译 / 回应没有语言：输入框标 zh-CN', async () => {
    const unreported = post()
    delete unreported.language
    api.get.mockResolvedValue(found(unreported))
    await open(ID)

    expect(langs(NAMES)).toEqual(Array(4).fill('zh-CN'))
  })

  it('作者写的内容不翻译 / 改选后预览按所选语言标记，不等保存', async () => {
    api.get.mockResolvedValue(found(post()))
    // Never answered, so that the post still says 中文.
    api.save.mockReturnValue(new Promise(() => {}))
    await open(ID)
    fireEvent.click(screen.getByRole('radio', { name: 'English' }))
    fireEvent.click(screen.getAllByRole('button', { name: '预览' })[0]!)
    await vi.dynamicImportSettled()
    await pass(0)

    expect(document.querySelector<HTMLElement>('[data-post-body]')!.lang).toBe('en')
    expect(screen.getByRole('heading', { level: 1, name: '示例' }).lang).toBe('en')
  })

  it.each([
    ['备份带着语言，按备份的', 'en', 'zh', 'en'],
    ['备份没带语言，按这篇文章的', undefined, 'en', 'en'],
  ] as const)(
    '作者写的内容不翻译 / 丢弃备份的确认框标题：%s',
    async (_, kept, server, expected) => {
      writeBackup(ID, backup({ title: '没保存的', ...(kept && { language: kept }) }))
      api.get.mockResolvedValue(found(post({ language: server })))
      await open(ID)
      fireEvent.click(screen.getByRole('button', { name: '丢弃' }))

      expect(within(screen.getByRole('dialog')).getByText('没保存的').lang).toBe(expected)
    },
  )
})

describe('本机备份按账号分开', () => {
  it('本机备份按账号分开 保存得 403 not_author 后，本账号的备份仍在', async () => {
    api.me.mockResolvedValue(account('a'))
    api.get.mockResolvedValue(found(post()))
    api.save.mockResolvedValue(failed({ kind: 'not_author' }))
    await open(ID)

    type('标题', '改过')
    await pass(3000)

    expect(status()).toHaveTextContent('保存失败')
    expect(backupKeys()).toEqual([expect.stringContaining(`cx-write:backup-a:${ID}:`)])
    expect(readBackup(ID)).toMatchObject({ title: '改过' })
  })

  /** `me` that answers when the test says so. */
  function askedLater() {
    let answer!: (value: unknown) => void
    api.me.mockReturnValue(new Promise((resolve) => (answer = resolve)))
    return async (value: unknown) => {
      answer(value)
      await pass(1000)
    }
  }

  it('确认身份后才能写 / 新文章：问到之前没有输入框，超过 1 秒显示「正在读取」', async () => {
    const answer = askedLater()
    await open(null)
    expect(screen.queryByRole('textbox')).toBeNull()
    expect(address()).toMatch(new RegExp(`\\?id=${UUID}&new=1$`))
    await pass(1001)
    expect(screen.getByText('正在读取')).toBeInTheDocument()

    await answer(account('a'))

    expect(field('标题')).toHaveValue('')
    type('标题', '甲的')
    await pass(3000)
    expect(api.create).toHaveBeenCalledOnce()
  })

  it.each([
    ['login_required', '需要登录'],
    ['mfa_required', '需要两步验证'],
    ['not_author', '这个账号没有写作权限'],
    ['still_unauthenticated', '登录状态无法确认'],
    ['auth_unavailable', '暂时无法确认身份'],
    ['network', '暂时无法确认身份'],
    ['server', '暂时无法确认身份'],
  ] as const)('确认身份后才能写 / 问账号得 %s：不给输入框，不写备份', async (kind, text) => {
    localStorage.setItem('cx-write:scope', 'a')
    api.me.mockResolvedValue(failed({ kind } as AdminFailure))

    for (const id of [null, ID]) {
      api.get.mockResolvedValue(found(post()))
      await open(id)
      expect(screen.getByText(text)).toBeInTheDocument()
      expect(screen.queryByRole('textbox')).toBeNull()
      cleanup()
    }
    expect(backupKeys()).toEqual([])
  })

  it('确认身份后才能写 / 问不到时点「重试」，问到了才给输入框', async () => {
    api.me.mockResolvedValueOnce(failed({ kind: 'network' })).mockResolvedValue(account(null))
    await open(null)

    fireEvent.click(screen.getByRole('button', { name: '重试' }))
    await pass(0)

    expect(field('标题')).toHaveValue('')
  })

  it('确认身份后才能写 / 旧后端没有账号接口：按站长', async () => {
    api.me.mockResolvedValue(failed({ kind: 'not_found' }))
    api.create.mockResolvedValue(failed({ kind: 'network' }))
    await open(null)
    type('标题', '站长的')
    await pass(1000)

    expect(backupKeys()).toEqual([expect.stringMatching(/^cx-write:backup:/)])
  })

  it('未保存内容的本机备份 / 已删除的文章删空后离开：上一份有内容的备份保留', async () => {
    api.me.mockResolvedValue(account('a'))
    api.get.mockResolvedValue(found(post()))
    api.save.mockResolvedValue(failed({ kind: 'deleted' }))
    await open(ID)
    type('标题', '删掉前写的')
    await pass(3000)
    for (const name of ['标题', '摘要', '地址', '正文（Markdown）']) type(name, '')

    fireEvent(document, new Event('visibilitychange'))
    fireEvent(window, new Event('pagehide'))
    await pass(2000)
    cleanup()

    expect(backupKeys()).toHaveLength(1)
    expect(localStorage.getItem(backupKeys()[0]!)).toContain('删掉前写的')
  })

  it.each([
    ['b', 0],
    ['a', 1],
  ])('本机备份按账号分开 同一台浏览器换账号：%s', async (scope, asked) => {
    setBackupScope('a')
    writeBackup(ID, {
      title: '甲没保存的',
      summary: '',
      slug: '',
      bodyMarkdown: '',
      baseVersion: 1,
      changedAt: '2026-12-27T13:30:00Z',
    })
    api.me.mockResolvedValue(account(scope))
    api.get.mockResolvedValue(found(post()))

    await open(ID)

    expect(screen.queryAllByRole('button', { name: '恢复' })).toHaveLength(asked)
  })

  it('未保存内容的本机备份 / 问不到账号时不提示已有备份', async () => {
    writeBackup(ID, {
      title: '以前的',
      summary: '',
      slug: '',
      bodyMarkdown: '',
      baseVersion: 1,
      changedAt: '2026-12-27T13:30:00Z',
    })
    api.me.mockResolvedValue(failed({ kind: 'network' }))
    api.get.mockResolvedValue(found(post()))

    await open(ID)

    expect(screen.getByText('暂时无法确认身份')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '恢复' })).toBeNull()
    expect(backupKeys()).toHaveLength(1)
  })
})

describe('编辑页说明署名', () => {
  const NOTE =
    '网站上别人看不到你的草稿，站长的管理页面里也没有。站长维护服务器和数据库，技术上能接触到存储的内容。'
  const EN_NOTE =
    'Nobody else can see your drafts on the site, and they don’t appear in the site owner’s admin pages either. The site owner maintains the server and database and can technically access what is stored.'
  const byName = found({ handle: 'linyi', name: '林一', bio: '' } as never)
  const nameLine = () => screen.queryByText(/发布后署名/)

  it('编辑页说明署名 / 打开编辑页', async () => {
    api.get.mockResolvedValue(found(post()))
    api.profile.mockResolvedValue(byName)

    await open(ID)

    expect(screen.getByText('发布后署名「林一」')).toBeInTheDocument()
    expect(screen.getByText(NOTE)).toBeInTheDocument()
  })

  it('编辑页说明署名 / 英文界面', async () => {
    api.get.mockResolvedValue(found(post()))
    api.profile.mockResolvedValue(byName)
    window.history.replaceState(null, '', `/write/edit?id=${ID}`)
    renderIn('en', <Editor authUrl="https://curryxu.com" />)
    await pass(0)

    expect(screen.getByText('Published under the name “林一”')).toBeInTheDocument()
    expect(screen.getByText(EN_NOTE)).toBeInTheDocument()
  })

  it('编辑页说明署名 / 作者资料功能开关关闭：没有署名说明', async () => {
    api.get.mockResolvedValue(found(post()))

    await open(ID)

    expect(api.profile).toHaveBeenCalled()
    expect(nameLine()).toBeNull()
    expect(screen.queryByText(NOTE)).toBeNull()
  })

  it('编辑页说明署名 / 还没有资料：不写笔名，说明仍在', async () => {
    api.get.mockResolvedValue(found(post()))
    api.profile.mockResolvedValue(failed({ kind: 'profile_missing' }))

    await open(ID)

    expect(nameLine()).toBeNull()
    expect(screen.getByText(NOTE)).toBeInTheDocument()
  })

  it.each<AdminFailure>([
    { kind: 'network' },
    { kind: 'server', status: 500 },
    { kind: 'still_unauthenticated' },
  ])('编辑页说明署名 / 资料读不出来（$kind）：自动保存照常', async (failure) => {
    api.get.mockResolvedValue(found(post()))
    api.profile.mockResolvedValue(failed(failure))

    await open(ID)
    type('正文（Markdown）', '继续写')
    await pass(3000)

    expect(nameLine()).toBeNull()
    expect(screen.getByText(NOTE)).toBeInTheDocument()
    expect(api.save).toHaveBeenCalledWith(
      ID,
      1,
      expect.objectContaining({ bodyMarkdown: '继续写' }),
    )
    expect(status()).toHaveTextContent('已保存')
  })
})

describe('编辑页里的分类', () => {
  const tagBox = () => screen.getByRole<HTMLInputElement>('textbox', { name: '标签' })
  const focus = (element: HTMLElement) => act(() => element.focus())
  function typeTag(value: string) {
    focus(tagBox())
    fireEvent.change(tagBox(), { target: { value } })
  }
  const confirm = () =>
    fireEvent.click(within(screen.getByRole('dialog')).getAllByRole('button')[1]!)
  const button = (name: string) => screen.getByRole('button', { name })
  const update = () => button('更新')
  const sentTags = () => api.save.mock.calls.map(([, , fields]) => (fields as PostFields).tags)
  const published = post({ status: 'published', publicSlug: 'my-post' })
  function serve(opened: AdminPost) {
    api.get.mockResolvedValue(found(opened))
    api.save.mockImplementation(async (id: string, version: number, fields: PostFields) =>
      found({ ...opened, id, ...fields, version: version + 1, hasUnpublishedChanges: true }),
    )
    api.publish.mockImplementation(async (_: string, version: number) =>
      found({ ...opened, status: 'published', version: version + 1 }),
    )
  }
  async function openClean(opened: AdminPost = published) {
    serve(opened)
    await open(ID)
  }
  function deferred<T>() {
    let resolve!: (value: T) => void
    const promise = new Promise<T>((done) => {
      resolve = done
    })
    return { promise, resolve }
  }

  /** Opened with 「ai」 and left alone for a while, in front and in the background. */
  async function openOld() {
    await openClean({ ...published, tags: ['ai'] })
    await pass(60_000)
    window.dispatchEvent(new Event('pagehide'))
    const visibility = vi.spyOn(document, 'visibilityState', 'get')
    for (const state of ['hidden', 'visible'] as const) {
      visibility.mockReturnValue(state)
      act(() => void document.dispatchEvent(new Event('visibilitychange', { bubbles: true })))
    }
    await pass(60_000)
  }

  it('点选分类标签 / 打开写法不同的旧文章，不点就不改', async () => {
    await openOld()

    expect(button('AI')).toHaveAttribute('aria-pressed', 'true')
    expect(api.save).not.toHaveBeenCalled()
    expect(api.publish).not.toHaveBeenCalled()
    expect(screen.queryByText(zh.oldContentShown)).toBeNull()
    expect(update()).toBeDisabled()
    expect(backupKeys()).toEqual([])
  })

  it('点选分类标签 / 点旧文章里写法不同的分类才改', async () => {
    await openOld()

    click('AI')

    expect(screen.getByText(zh.oldContentShown)).toBeInTheDocument()
    expect(update()).toBeEnabled()
    await pass(3000)
    expect(sentTags()).toEqual([[]])
  })

  it.each([
    ['发布', '焦点移到按钮上', post(), true],
    ['发布', '焦点没有移走', post(), false],
    ['更新', '焦点移到按钮上', published, true],
    ['更新', '焦点没有移走', published, false],
  ])('点选分类标签 / 点完马上点「%s」（%s）也发出去', async (name, _, opened, moves) => {
    await openClean(opened)

    click('软件')
    if (moves) focus(button(name))
    fireEvent.click(button(name))
    confirm()
    await pass(0)

    expect(sentTags()).toEqual([['软件']])
    expect(api.publish.mock.calls).toEqual([[ID, 2]])
    expect(api.save.mock.invocationCallOrder[0]!).toBeLessThan(
      api.publish.mock.invocationCallOrder[0]!,
    )
  })

  it('点选分类标签 / 没加完的字与点的分类一起发布', async () => {
    await openClean(post())

    typeTag('树莓派')
    click('软件')
    click('发布')
    confirm()
    await pass(0)

    expect(sentTags()).toEqual([['软件', '树莓派']])
    expect(api.publish.mock.calls).toEqual([[ID, 2]])
  })

  it('点选分类标签 / 保存还没回来时又点一个，马上发布带两个', async () => {
    await openClean(post())
    const first = deferred<unknown>()
    api.save.mockReturnValueOnce(first.promise)
    click('软件')
    await pass(3000)
    expect(sentTags()).toEqual([['软件']])

    click('硬件')
    click('发布')
    confirm()
    await pass(0)
    expect(api.publish).not.toHaveBeenCalled()
    first.resolve(found(post({ tags: ['软件'], version: 2 })))
    await pass(0)

    expect(sentTags()).toEqual([['软件'], ['软件', '硬件']])
    expect(api.publish.mock.calls).toEqual([[ID, 3]])
    expect(api.save.mock.invocationCallOrder[1]!).toBeLessThan(
      api.publish.mock.invocationCallOrder[0]!,
    )
  })

  /** The save that 「软件」 leads to gets no answer. */
  async function loseSave() {
    await openClean(post())
    api.save.mockResolvedValueOnce(failed({ kind: 'network' }))
    click('软件')
    await pass(3000)
    expect(screen.getByRole('alert')).toHaveTextContent('保存失败')
  }

  it('点选分类标签 / 保存失败后又点一个，手动重试带两个', async () => {
    await loseSave()

    click('硬件')
    click('保存草稿')
    await pass(0)

    expect(sentTags()).toEqual([['软件'], ['软件', '硬件']])
  })

  it('点选分类标签 / 保存失败后恢复联网，重试仍带点过的分类', async () => {
    await loseSave()

    await pass(1000)
    window.dispatchEvent(new Event('online'))
    await pass(0)

    expect(sentTags()).toEqual([['软件'], ['软件']])
    expect(button('软件')).toHaveAttribute('aria-pressed', 'true')
  })

  function expectCategories(enabled: boolean) {
    const group = screen.getByRole('group', { name: '分类' })
    const buttons = within(group).getAllByRole('button')
    expect(buttons).toHaveLength(CATEGORIES.length)
    for (const each of [...buttons, button('添加')]) {
      if (enabled) expect(each).toBeEnabled()
      else expect(each).toBeDisabled()
    }
  }

  it('点选分类标签 / 保存中照样能点', async () => {
    await openClean(post())
    api.save.mockReturnValue(new Promise(() => {}))
    click('软件')
    await pass(3000)
    expect(status()).toHaveTextContent('保存中')

    expectCategories(true)
  })

  it('点选分类标签 / 发布中照样能点，发布成功后仍是已选并保存出去', async () => {
    await openClean(post({ tags: ['软件'] }))
    const publishing = deferred<unknown>()
    api.publish.mockReturnValue(publishing.promise)
    click('发布')
    confirm()
    await pass(0)
    expect(api.publish.mock.calls).toEqual([[ID, 1]])

    // The dialog is still open and covers them in a browser; here the click reaches them.
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expectCategories(true)
    click('硬件')
    publishing.resolve(found(post({ status: 'published', tags: ['软件'], version: 2 })))
    await pass(0)

    expect(button('硬件')).toHaveAttribute('aria-pressed', 'true')
    await pass(3000)
    expect(api.save.mock.calls).toEqual([
      [ID, 2, expect.objectContaining({ tags: ['软件', '硬件'] })],
    ])
  })

  it('点选分类标签 / 有没处理的本机备份时不能点', async () => {
    writeBackup(ID, backup({ changedAt: '2026-12-27T13:00:00Z' }))
    await openClean(post())

    expectCategories(false)
  })

  /** jsdom lays nothing out: 「软件」 is `down` lower once readers see the old content. */
  async function layOut(down: number) {
    await openClean()
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: Element,
    ) {
      const below = this === button('软件') && screen.queryByText(zh.oldContentShown)
      return { top: below ? 400 + down : 400 } as DOMRect
    })
    return vi.spyOn(window, 'scrollBy').mockImplementation(() => {})
  }

  it('点选分类标签 / 上方多出一行时页面跟着滚，按钮不动', async () => {
    const scrolled = await layOut(60)

    click('软件')

    expect(screen.getByText(zh.oldContentShown)).toBeInTheDocument()
    expect(scrolled.mock.calls).toEqual([[{ top: 60, behavior: 'instant' }]])
    // Measured once for the click, not again on what renders later.
    type('标题', '改过')
    await pass(3000)
    expect(scrolled).toHaveBeenCalledTimes(1)
  })

  it.each([0, 0.4])('点选分类标签 / 按钮只移动 %s px 时页面不滚', async (down) => {
    const scrolled = await layOut(down)

    click('软件')

    expect(screen.getByText(zh.oldContentShown)).toBeInTheDocument()
    expect(scrolled).not.toHaveBeenCalled()
  })
})
