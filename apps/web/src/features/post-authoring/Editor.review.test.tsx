/** The editing page of a writer whose posts the site owner reviews (post-review). */
import { act, fireEvent, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AdminFailure, AdminPost, PostFields } from '@/lib/admin-api'
import type { Lang } from '@/lib/i18n/lang'
import { setBackupScope, writeBackup } from './backup'
import Editor from './Editor'
import './Preview'
import { renderIn } from './testLang'

const api = {
  get: vi.fn(),
  create: vi.fn(),
  save: vi.fn(),
  submit: vi.fn(),
  withdraw: vi.fn(),
  tags: vi.fn(),
  me: vi.fn(),
}
const profile = async () => ({ ok: true, data: { handle: 'linyi', name: '林一', bio: '' } })
const images = async () => ({ ok: false })
vi.mock('@/lib/admin-api', () => ({ createAdminApi: () => ({ ...api, profile, images }) }))

const ID = '00000000-0000-4000-8000-000000000001'
const AT = '2026-12-27T13:30:00Z'
const PENDING = { state: 'pending', submittedAt: AT, reason: null } as const
const RETURNED = { state: 'returned', submittedAt: AT, reason: '请注明出处' } as const
const ONLINE = { publicSlug: 'my-post', publishedAt: '2026-12-20T00:00:00Z' }

function post(over: Partial<AdminPost> = {}): AdminPost {
  return {
    id: ID,
    title: '示例',
    summary: '一句话',
    slug: 'my-post',
    bodyMarkdown: '正文',
    tags: ['甲'],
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
    savedAt: AT,
    review: null,
    ...over,
  }
}

const found = (data: AdminPost) => ({ ok: true, data })
const failed = (failure: AdminFailure) => ({ ok: false, failure })
const account = (isOwner: boolean) => ({
  ok: true,
  data: { isOwner, backupScope: isOwner ? null : 'a' },
})

const WAITING = '正在等待审核，要修改请先撤回'
const INPUTS = ['标题', '摘要', '标签', '地址', '正文（Markdown）']
const field = (name: string) => screen.getByRole<HTMLInputElement>('textbox', { name })
const button = (name: string) => screen.getByRole('button', { name })
const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))
const type = (name: string, value: string) => fireEvent.change(field(name), { target: { value } })
async function agree(name: string) {
  fireEvent.click(button(name))
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name }))
  await pass(0)
}

async function open(from: AdminPost | null, lang: Lang = 'zh') {
  api.get.mockResolvedValue(from ? found(from) : failed({ kind: 'not_found' }))
  window.history.replaceState(null, '', from ? `/write/edit?id=${ID}` : '/write/edit')
  const view = renderIn(lang, <Editor authUrl="https://curryxu.com" />)
  await pass(0)
  return view
}

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-12-27T14:00:00Z') })
  vi.resetAllMocks()
  localStorage.clear()
  setBackupScope(null)
  api.me.mockResolvedValue(account(false))
  api.tags.mockResolvedValue({ ok: true, data: { items: ['乙'] } })
  api.save.mockImplementation(async (_: string, version: number, fields: PostFields) =>
    found(post({ ...fields, version: version + 1 })),
  )
})

afterEach(() => vi.useRealTimers())

describe('按文章状态提供操作', () => {
  it.each([
    ['草稿', post()],
    ['新文章', null],
  ])('其他作者的草稿 / %s：有「提交审核」「预览」「保存草稿」，没有「发布」', async (_, from) => {
    await open(from)

    for (const name of ['提交审核', '保存草稿']) expect(button(name)).toBeEnabled()
    expect(screen.getAllByRole('button', { name: '预览' })[0]).toBeEnabled()
    expect(screen.queryByRole('button', { name: '发布' })).toBeNull()
  })

  it.each([
    ['接口说是站长', account(true)],
    ['旧接口没有这个地址', failed({ kind: 'not_found' })],
  ])('按文章状态提供操作 / %s：仍是「发布」', async (_, me) => {
    api.me.mockResolvedValue(me)
    await open(post())

    expect(button('发布')).toBeEnabled()
    expect(screen.queryByRole('button', { name: '提交审核' })).toBeNull()
  })

  it('等待审核时 / 写明要先撤回；输入框、标签、语言与图片都只读，预览可用', async () => {
    await open(post({ review: PENDING }))

    expect(screen.getByText(WAITING)).toBeInTheDocument()
    for (const name of INPUTS) expect(field(name)).toHaveAttribute('readonly')
    for (const radio of screen.getAllByRole('radio')) expect(radio).toBeDisabled()
    for (const name of ['插入图片', '添加', '删除标签 甲', '乙']) {
      expect(button(name)).toBeDisabled()
    }
    fireEvent.click(screen.getAllByRole('button', { name: '预览' })[0]!)
    await pass(0)
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('示例')
  })

  it('等待审核时 / 撤回并确认后可以修改', async () => {
    api.withdraw.mockResolvedValue(found(post()))
    await open(post({ review: PENDING }))
    await agree('撤回')

    expect(api.withdraw.mock.calls).toEqual([[ID, 1]])
    expect(screen.queryByText(WAITING)).toBeNull()
    expect(screen.getByText('已撤回，现在可以修改。')).toBeInTheDocument()
    for (const name of INPUTS) expect(field(name)).not.toHaveAttribute('readonly')
    for (const radio of screen.getAllByRole('radio')) expect(radio).toBeEnabled()
    expect(button('插入图片')).toBeEnabled()
    type('标题', '改过')
    await pass(3000)
    expect(api.save).toHaveBeenCalledTimes(1)
  })

  it('等待审核时保存 / 恢复了没保存的字：都看得见，预览不去保存，仍能撤回', async () => {
    writeBackup({
      id: ID,
      copy: 'other',
      data: {
        ...{ title: '没保存的', summary: '一句话', slug: 'my-post', bodyMarkdown: '正文' },
        tags: ['甲'],
        language: 'zh',
        baseVersion: 1,
        changedAt: '2026-12-27T13:40:00.000Z',
      },
    })
    setBackupScope('a')
    localStorage.setItem(
      `cx-write:backup-a:${ID}:other`,
      localStorage.getItem(`cx-write:backup:${ID}:other`)!,
    )
    localStorage.removeItem(`cx-write:backup:${ID}:other`)
    await open(post({ review: PENDING }))
    fireEvent.click(button('恢复'))
    expect(field('标题')).toHaveValue('没保存的')
    expect(field('标题')).toHaveAttribute('readonly')

    fireEvent.click(screen.getAllByRole('button', { name: '预览' })[0]!)
    await pass(60_000)

    expect(api.save).not.toHaveBeenCalled()
    fireEvent.click(button('编辑'))
    expect(field('标题')).toHaveValue('没保存的')
    expect(button('撤回')).toBeEnabled()
  })

  it('被退回后 / 上方写「需要修改」与原因，可以修改并再次提交', async () => {
    api.submit.mockResolvedValue(found(post({ version: 2, title: '改过', review: PENDING })))
    await open(post({ review: RETURNED }))

    const title = screen.getByRole('heading', { level: 2, name: '需要修改' })
    const reason = screen.getByText('请注明出处')
    expect(title.compareDocumentPosition(field('标题'))).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
    expect(reason.compareDocumentPosition(field('标题'))).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
    type('标题', '改过')
    await agree('提交审核')

    expect(api.submit.mock.calls).toEqual([[ID, 2]])
    expect(screen.queryByText('请注明出处')).toBeNull()
    expect(screen.getByText(WAITING)).toBeInTheDocument()
    expect(screen.getByText('已提交，站长通过后才会公开。')).toBeInTheDocument()
  })

  it('被退回后 / 保存修改不去掉原因', async () => {
    api.save.mockImplementation(async (_: string, version: number, fields: PostFields) =>
      found(post({ ...fields, version: version + 1, review: RETURNED })),
    )
    await open(post({ review: RETURNED }))
    type('标题', '改过')
    await pass(3000)

    expect(api.save).toHaveBeenCalledTimes(1)
    expect(screen.getByText('请注明出处')).toBeInTheDocument()
  })
})

describe('写给其他作者的话不提发布与更新', () => {
  const online = { ...ONLINE, status: 'published' as const, hasUnpublishedChanges: true }

  it('已发布文章保存后读者看不到 / 提示站长通过后才换', async () => {
    await open(post(online))

    expect(
      screen.getByText('读者现在看到的还是旧内容。站长通过后才会换成这里的内容。'),
    ).toBeInTheDocument()
  })

  it('改地址 / 写站长通过后才换成新地址', async () => {
    await open(post({ ...online, slug: 'moved' }))

    expect(field('地址')).toHaveAccessibleDescription(
      '现在的地址是 /posts/my-post/。站长通过后换成新地址，旧地址自动跳过来。',
    )
  })

  it('缺字段 / 输入框旁写提交审核前必须填写', async () => {
    api.submit.mockResolvedValue(
      failed({
        kind: 'validation',
        errors: [{ field: 'summary', code: 'required', message: '发布前必须填写' }],
      }),
    )
    await open(post({ summary: '' }))
    await agree('提交审核')

    expect(field('摘要')).toHaveAccessibleDescription('提交审核前必须填写')
  })

  it('预览 / 说明写公开后', async () => {
    await open(post())
    fireEvent.click(screen.getAllByRole('button', { name: '预览' })[0]!)
    await pass(0)

    expect(screen.getByText(/^这是预览，读者看不到。公开后，/)).toBeInTheDocument()
  })

  it('写作页面的英文界面 / 等待审核与被退回的编辑页', async () => {
    const view = await open(post({ ...online, slug: 'moved', review: RETURNED }), 'en')
    expect(screen.getByRole('heading', { name: 'Changes needed' })).toBeInTheDocument()

    const chrome = view.container.cloneNode(true) as HTMLElement
    chrome.querySelectorAll('[lang^="zh"]').forEach((node) => node.remove())
    const text = chrome.textContent!.replace('请注明出处', '').replace('林一', '')
    expect(text).not.toMatch(/[\u3000-\u303f\u4e00-\u9fff\uff00-\uffef]/)
    expect(text).not.toMatch(/“Update”|Publish\b/)
  })
})
