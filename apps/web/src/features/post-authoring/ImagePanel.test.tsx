/** 插入图片在整个编辑页里的行为：自动保存、离开提醒、输入法都是真的那一套。 */
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AdminFailure, PostFields } from '@/lib/admin-api'
import type { AdminPost } from '@/lib/api-client'
import Editor from './Editor'
import type { ProcessedImage } from './processImage'

const api = {
  get: vi.fn(),
  create: vi.fn(),
  save: vi.fn(),
  publish: vi.fn(),
  unpublish: vi.fn(),
  discard: vi.fn(),
  remove: vi.fn(),
  uploadImage: vi.fn(),
  images: vi.fn(),
}
vi.mock('@/lib/admin-api', () => ({ createAdminApi: () => api }))

const processImage = vi.fn<(file: File) => Promise<ProcessedImage>>()
vi.mock('./processImage', () => ({
  ACCEPT: 'image/jpeg,image/png,image/webp,image/gif',
  CANNOT_READ: '这个浏览器读不了这种图片，请换成 JPG 或 PNG',
  processImage: (file: File) => processImage(file),
}))

const ID = '00000000-0000-4000-8000-000000000001'
const URL_OF = /!\[[^\]]*\]\(\/media\/[0-9a-f]{32}-800x600\.jpg\)/
const GB = 1024 ** 3

const post = (over: Partial<AdminPost> = {}): AdminPost => ({
  id: ID,
  title: '示例',
  summary: '一句话',
  slug: 'my-post',
  bodyMarkdown: '甲',
  status: 'draft',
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
})

const usage = (todayCount = 1, totalBytes = 1000) => ({
  totalBytes,
  totalLimitBytes: 2 * GB,
  todayCount,
  dailyLimit: 50,
})
const stored = () => ({ ok: true, data: { usage: usage() } })
const failed = (failure: AdminFailure) => ({ ok: false, failure })
const good: ProcessedImage = {
  ok: true,
  blob: new Blob(['x']),
  width: 800,
  height: 600,
  ext: 'jpg',
}

const pass = (ms = 0) => act(() => vi.advanceTimersByTimeAsync(ms))
const body = () => screen.getByRole<HTMLTextAreaElement>('textbox', { name: '正文（Markdown）' })
const button = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name })
const click = (name: string) => fireEvent.click(button(name))
const file = (name = 'a.jpg', type = 'image/jpeg') => new File(['x'], name, { type })
const list = () => screen.getByRole('list', { name: '插入的图片' })
const picker = () => document.querySelector<HTMLInputElement>('input[type="file"]')!

async function choose(...files: File[]) {
  fireEvent.change(picker(), { target: { files } })
  await pass()
}

/** Whether closing the tab would ask first. */
function asksBeforeLeaving() {
  const event = new Event('beforeunload', { cancelable: true })
  window.dispatchEvent(event)
  return event.defaultPrevented
}

async function open(over: Partial<AdminPost> = {}) {
  api.get.mockResolvedValue({ ok: true, data: post(over) })
  window.history.replaceState(null, '', `/write/edit?id=${ID}`)
  render(<Editor authUrl="https://curryxu.com" />)
  await pass()
  body().setSelectionRange(body().value.length, body().value.length)
}

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-12-27T14:00:00Z') })
  vi.resetAllMocks()
  localStorage.clear()
  let made = 0
  vi.stubGlobal(
    'URL',
    Object.assign(window.URL, {
      createObjectURL: () => `blob:${++made}`,
      revokeObjectURL: () => {},
    }),
  )
  processImage.mockResolvedValue(good)
  api.uploadImage.mockResolvedValue(stored())
  api.images.mockResolvedValue({ ok: true, data: { usage: usage() } })
  api.save.mockImplementation(async (id: string, version: number, fields: PostFields) => ({
    ok: true,
    data: post({ id, ...fields, version: version + 1 }),
  }))
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('在写作页插入图片', () => {
  it('多选与继续打字：两行语法依次在后面，自动保存的内容与输入框一致', async () => {
    api.uploadImage.mockReturnValue(new Promise(() => {}))
    await open()

    await choose(file(), file('b.jpg'))
    fireEvent.change(body(), { target: { value: `${body().value}乙` } })
    await pass(3000)

    const lines = body().value.split('\n')
    expect(lines).toEqual([
      '甲',
      expect.stringMatching(URL_OF),
      expect.stringMatching(URL_OF),
      '乙',
    ])
    expect(api.save).toHaveBeenLastCalledWith(
      ID,
      1,
      expect.objectContaining({ bodyMarkdown: body().value }),
    )
  })

  it('超过十张：提示，一张也不插入', async () => {
    await open()

    await choose(...Array.from({ length: 11 }, (_, i) => file(`${i}.jpg`)))

    expect(screen.getByRole('alert')).toHaveTextContent('一次最多 10 张')
    expect(body()).toHaveValue('甲')
    expect(processImage).not.toHaveBeenCalled()
  })

  it('选图框只收四种格式、可多选，按钮打开它', async () => {
    await open()
    const opened = vi.spyOn(picker(), 'click')

    click('插入图片')

    expect(opened).toHaveBeenCalled()
    expect(picker()).toHaveAttribute('accept', 'image/jpeg,image/png,image/webp,image/gif')
    expect(picker()).toHaveAttribute('multiple')
  })

  it('粘贴纯文字：按文字粘贴，不发起上传', async () => {
    await open()

    const allowed = fireEvent.paste(body(), {
      clipboardData: { files: [], getData: () => '文字' },
    })
    await pass()

    expect(allowed).toBe(true)
    expect(processImage).not.toHaveBeenCalled()
  })

  it('粘贴图片与拖入图片：插入', async () => {
    await open()

    const pasted = fireEvent.paste(body(), {
      clipboardData: { files: [file()], getData: () => '' },
    })
    await pass()
    const dropped = fireEvent.drop(body(), { dataTransfer: { files: [file()] } })
    await pass()

    expect(pasted).toBe(false)
    expect(dropped).toBe(false)
    expect(body().value.match(new RegExp(URL_OF, 'g'))).toHaveLength(2)
  })

  it('组字期间不插，组字结束后插', async () => {
    await open()
    fireEvent.compositionStart(body())

    await choose(file())
    await pass(5000)
    expect(body()).toHaveValue('甲')
    expect(api.uploadImage).not.toHaveBeenCalled()

    fireEvent.compositionEnd(body())
    await pass()
    expect(body().value).toMatch(URL_OF)
    expect(api.uploadImage).toHaveBeenCalledOnce()
  })

  it('别处写进来的 \\r\\n 换行不挡住插入', async () => {
    await open({ bodyMarkdown: '甲\r\n乙' })

    await choose(file())

    expect(body().value).toMatch(URL_OF)
    expect(api.uploadImage).toHaveBeenCalledOnce()
  })

  it('要先决定本机没保存的内容时，不能插入', async () => {
    localStorage.setItem(
      `cx-write:backup:${ID}:other`,
      JSON.stringify({
        ...post(),
        bodyMarkdown: '本机',
        baseVersion: 1,
        changedAt: post().savedAt,
      }),
    )
    await open()

    expect(button('插入图片')).toBeDisabled()
    fireEvent.paste(body(), { clipboardData: { files: [file()], getData: () => '' } })
    const dropped = fireEvent.drop(body(), { dataTransfer: { files: [file()] } })
    await pass()

    expect(dropped).toBe(false)
    expect(processImage).not.toHaveBeenCalled()
  })
})

describe('上传进度与失败', () => {
  it('逐张显示状态，在读屏会读出的区域里', async () => {
    let finish!: (value: unknown) => void
    api.uploadImage.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)))
    await open()

    await choose(file(), file('b.jpg'))

    expect(list().closest('[aria-live="polite"]')).not.toBeNull()
    const [first, second] = within(list()).getAllByRole('listitem')
    expect(first).toHaveTextContent('第 1 张')
    expect(first).toHaveTextContent('上传中……')
    expect(second).toHaveTextContent('等待上传')
    expect(asksBeforeLeaving()).toBe(true)

    finish(stored())
    await pass(3000)
    expect(first).toHaveTextContent('已传好')
    expect(asksBeforeLeaving()).toBe(false)
  })

  it('处理中', async () => {
    processImage.mockReturnValue(new Promise(() => {}))
    await open()

    await choose(file())

    expect(list()).toHaveTextContent('处理中……')
    expect(asksBeforeLeaving()).toBe(true)
  })

  it('失败：原因，重试后传好', async () => {
    api.uploadImage.mockResolvedValueOnce(failed({ kind: 'network' }))
    await open()
    await choose(file())
    await pass(3000)

    expect(list()).toHaveTextContent('没传上去：网络断了。正文和图片都还在。')
    expect(body().value).toMatch(URL_OF)
    expect(asksBeforeLeaving()).toBe(true)

    click('重试')
    await pass()

    expect(list()).toHaveTextContent('已传好')
    expect(api.uploadImage.mock.calls[0]![0]).toBe(api.uploadImage.mock.calls[1]![0])
    expect(asksBeforeLeaving()).toBe(false)
  })

  it('从正文删掉：只删那一段，不再提示离开', async () => {
    api.uploadImage.mockResolvedValue(failed({ kind: 'server', status: 500 }))
    await open()
    await choose(file())
    fireEvent.change(body(), { target: { value: `${body().value}乙` } })

    click('从正文删掉')
    await pass(3000)

    expect(body()).toHaveValue('甲\n乙')
    expect(screen.queryByRole('list', { name: '插入的图片' })).toBeNull()
    expect(asksBeforeLeaving()).toBe(false)
    expect(button('插入图片')).toHaveFocus()
  })

  it('从正文删掉删不动时，这一条留着', async () => {
    api.uploadImage.mockResolvedValue(failed({ kind: 'network' }))
    await open()
    await choose(file())
    const written = body().value.replace('![]', '![两\n行]')
    fireEvent.change(body(), { target: { value: written } })

    click('从正文删掉')

    expect(body()).toHaveValue(written)
    expect(list()).toHaveTextContent('没传上去')
    expect(asksBeforeLeaving()).toBe(true)
  })

  it('从正文删掉：改正文之前焦点已经在「插入图片」上', async () => {
    api.uploadImage.mockResolvedValue(failed({ kind: 'network' }))
    await open()
    await choose(file())
    let focused: Element | null = null
    body().addEventListener('input', () => (focused = document.activeElement))
    button('从正文删掉').focus()

    click('从正文删掉')

    expect(focused).toBe(button('插入图片'))
  })

  it('移焦点不滚动页面', async () => {
    api.uploadImage.mockResolvedValueOnce(failed({ kind: 'network' }))
    processImage.mockResolvedValueOnce({ ok: false, message: '只支持 JPEG、PNG、WebP、GIF' })
    await open()
    await choose(file('a.svg'), file())
    const focus = vi.spyOn(button('插入图片'), 'focus')

    click('知道了')
    click('重试')
    await pass()
    fireEvent.change(picker(), { target: { files: [] } })

    expect(focus.mock.calls).toEqual([[{ preventScroll: true }], [{ preventScroll: true }]])
  })

  it('读屏把第几张和状态一起读', async () => {
    await open()
    await choose(file())

    const atomic = within(list()).getByText('已传好').closest('[aria-atomic="true"]')

    expect(atomic).toHaveTextContent('第 1 张已传好')
    expect(within(atomic as HTMLElement).queryByRole('button')).toBeNull()
  })

  it('处理这一步就没通过：只有原因和「知道了」，不提示离开', async () => {
    processImage.mockResolvedValue({ ok: false, message: '只支持 JPEG、PNG、WebP、GIF' })
    await open()

    await choose(file('a.svg', 'image/svg+xml'))

    const item = within(list()).getByRole('listitem')
    expect(item).toHaveTextContent('只支持 JPEG、PNG、WebP、GIF')
    expect(item).not.toHaveTextContent('没传上去')
    expect(item).not.toHaveTextContent('正文和图片都还在')
    expect(
      within(item)
        .getAllByRole('button')
        .map((each) => each.textContent),
    ).toEqual(['知道了'])
    expect(body()).toHaveValue('甲')
    expect(asksBeforeLeaving()).toBe(false)

    click('知道了')
    expect(screen.queryByRole('list', { name: '插入的图片' })).toBeNull()
  })

  it('需要重新登录：新标签页打开的链接，图片留着可重试', async () => {
    api.uploadImage.mockResolvedValueOnce(failed({ kind: 'login_required' }))
    await open()
    await choose(file())

    const link = within(list()).getByRole('link', { name: '去登录' })
    expect(link).toHaveAttribute('target', '_blank')
    expect(link).toHaveAttribute('rel', 'noopener')
    expect(list()).toHaveTextContent('没传上去：需要登录。')

    click('重试')
    await pass()
    expect(list()).toHaveTextContent('已传好')
    expect(api.uploadImage.mock.calls[1]![1]).toBe(good.ok && good.blob)
  })
})

describe('填写描述文字', () => {
  it('描述就是正文里这张图的替代文字，随自动保存', async () => {
    await open()
    await choose(file())
    const input = screen.getByRole<HTMLInputElement>('textbox', {
      name: '描述（看不见图片的人读到它）',
    })
    expect(input).toHaveAttribute('placeholder', '不填也能发布，发布前会提醒')

    fireEvent.change(input, { target: { value: '示例[树林]' } })
    await pass(3000)

    expect(input).toHaveValue('示例树林')
    expect(body().value).toMatch(/!\[示例树林\]\(\/media\//)
    expect(api.save).toHaveBeenLastCalledWith(
      ID,
      1,
      expect.objectContaining({ bodyMarkdown: body().value }),
    )
  })

  it('正文里手动删掉语法后不再给描述框', async () => {
    await open()
    await choose(file())

    fireEvent.change(body(), { target: { value: '甲' } })

    expect(screen.queryByRole('textbox', { name: '描述（看不见图片的人读到它）' })).toBeNull()
    expect(list()).toHaveTextContent('已传好')
  })
})

describe('上传上限', () => {
  it('打开时已到八成就提示', async () => {
    api.images.mockResolvedValue({ ok: true, data: { usage: usage(40) } })
    await open()

    expect(screen.getByText('今天已传 40 张，上限 50 张')).toBeInTheDocument()
  })

  it('传完到八成就提示', async () => {
    api.uploadImage.mockResolvedValue({ ok: true, data: { usage: usage(1, 1.65 * GB) } })
    await open()
    expect(screen.queryByText(/图片已用/)).toBeNull()

    await choose(file())

    expect(screen.getByText('图片已用 1.65 GB，上限 2 GB')).toBeInTheDocument()
  })
})
