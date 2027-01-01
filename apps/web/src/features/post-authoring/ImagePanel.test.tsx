/** 插入图片在整个编辑页里的行为：自动保存、离开提醒、输入法都是真的那一套。 */
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AdminFailure, PostFields } from '@/lib/admin-api'
import type { AdminPost } from '@/lib/api-client'
import { writeBackup } from './backup'
import Editor from './Editor'
import type { ProcessedImage } from './processImage'
import { renderIn } from './testLang'

const api = {
  get: vi.fn(),
  create: vi.fn(),
  save: vi.fn(),
  publish: vi.fn(),
  submit: vi.fn(),
  unpublish: vi.fn(),
  discard: vi.fn(),
  remove: vi.fn(),
  uploadImage: vi.fn(),
  images: vi.fn(),
  tags: vi.fn(),
  me: vi.fn(),
  profile: async () => ({ ok: false, failure: { kind: 'profiles_off' } }),
}
vi.mock('@/lib/admin-api', () => ({ createAdminApi: () => api }))

const processImage = vi.fn<(file: File) => Promise<ProcessedImage>>()
vi.mock('./processImage', () => ({
  ACCEPT: 'image/jpeg,image/png,image/webp,image/gif',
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
  review: null,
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

/** 本机有一份没保存的备份：作者选恢复或丢弃之前，正文只读 */
async function openReadOnly() {
  writeBackup({
    id: ID,
    copy: 'other-page',
    data: {
      title: '示例',
      summary: '一句话',
      slug: 'my-post',
      bodyMarkdown: '没保存的',
      baseVersion: 1,
      changedAt: '2026-12-27T13:59:00Z',
    },
  })
  await open()
  expect(body()).toHaveAttribute('readonly')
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
  api.tags.mockResolvedValue({ ok: true, data: { items: [] } })
  api.me.mockResolvedValue({ ok: true, data: { isOwner: true, backupScope: null } })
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
      '',
      expect.stringMatching(URL_OF),
      '',
      expect.stringMatching(URL_OF),
      '',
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

  it('确认框开着时处理完的两张：关掉后依次插在光标处，不跑到末尾', async () => {
    let finish!: (image: ProcessedImage) => void
    processImage.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)))
    await open({ bodyMarkdown: '甲\n乙' })
    act(() => body().focus())
    body().setSelectionRange(1, 1)
    await choose(file(), file('b.jpg'))

    click('发布')
    finish(good)
    await pass()
    fireEvent.click(screen.getByRole('button', { name: '先不发布' }))
    await pass()
    await pass()

    expect(body().value.split('\n')).toEqual([
      '甲',
      '',
      expect.stringMatching(URL_OF),
      '',
      expect.stringMatching(URL_OF),
      '',
      '乙',
    ])
    expect(body().selectionStart).toBe(body().value.indexOf('乙'))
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

  describe('别人传图不挡住站长 / 传得太慢', () => {
    /** The page's own API over a stand-in for the network. */
    async function realUpload(send: (signal: AbortSignal) => Promise<Response>) {
      const { createAdminApi } =
        await vi.importActual<typeof import('@/lib/admin-api')>('@/lib/admin-api')
      const real = createAdminApi('https://curryxu.com')
      api.uploadImage.mockImplementation((id: string, blob: Blob) => real.uploadImage(id, blob))
      // jsdom's Request takes no relative address, and its timers are not the faked ones.
      vi.stubGlobal(
        'Request',
        class {
          signal: AbortSignal
          headers = new Headers()
          constructor(
            public url: string,
            init: RequestInit,
          ) {
            this.signal = init.signal!
          }
        },
      )
      vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) => {
        const controller = new AbortController()
        setTimeout(() => controller.abort(new DOMException('late', 'TimeoutError')), ms)
        return controller.signal
      })
      const fetch = vi.fn((request: { signal: AbortSignal }) => send(request.signal))
      vi.stubGlobal('fetch', fetch)
      return fetch
    }
    const answer = (status: number, value: object) =>
      new Response(JSON.stringify(value), {
        status,
        headers: { 'Content-Type': 'application/json' },
      })

    async function expectSlowThenRetried(fetch: { mock: { calls: unknown[] } }) {
      expect(list()).toHaveTextContent('没传上去：网速太慢，超时了。正文和图片都还在。')
      expect(body().value).toContain('打的字')
      expect(body().value).toMatch(URL_OF)

      click('重试')
      await pass()

      expect(list()).toHaveTextContent('已传好')
      expect(body().value).toContain('打的字')
      expect(fetch.mock.calls).toHaveLength(2)
    }

    it('后端回 408：写「网速太慢，超时了」，打的字都在，重试后传好', async () => {
      const late = answer(408, { code: 'upload_timeout', detail: '网速太慢，超时了' })
      const fetch = await realUpload(async () =>
        fetch.mock.calls.length === 1 ? late : answer(201, { usage: usage() }),
      )
      await open()
      await choose(file())
      fireEvent.change(body(), { target: { value: `${body().value}打的字` } })
      await pass(3000)

      await expectSlowThenRetried(fetch)
    })

    it('页面自己等满 60 秒：同一句话，打的字都在，重试后传好', async () => {
      const fetch = await realUpload((signal) =>
        fetch.mock.calls.length > 1
          ? Promise.resolve(answer(201, { usage: usage() }))
          : new Promise((_, refuse) =>
              signal.addEventListener('abort', () => refuse(signal.reason as Error)),
            ),
      )
      await open()
      await choose(file())
      fireEvent.change(body(), { target: { value: `${body().value}打的字` } })
      await pass(59_990)
      expect(list()).toHaveTextContent('上传中……')
      await pass(10)

      await expectSlowThenRetried(fetch)
    })
  })

  it('从正文删掉：只删那一段，不再提示离开', async () => {
    api.uploadImage.mockResolvedValue(failed({ kind: 'server', status: 500 }))
    await open()
    await choose(file())
    fireEvent.change(body(), { target: { value: `${body().value}乙` } })

    click('从正文删掉')
    await pass(3000)

    // 「乙」是插完以后在下一段写的，仍是两段
    expect(body()).toHaveValue('甲\n\n乙')
    expect(screen.queryByRole('list', { name: '插入的图片' })).toBeNull()
    expect(asksBeforeLeaving()).toBe(false)
    expect(button('插入图片')).toHaveFocus()
  })

  it('插在两行中间再删掉两张：插入时多出来的空行一起收掉', async () => {
    api.uploadImage.mockResolvedValue(failed({ kind: 'network' }))
    await open({ bodyMarkdown: '甲\n乙' })
    act(() => body().focus())
    body().setSelectionRange(1, 1)
    await choose(file(), file('b.jpg'))

    fireEvent.click(screen.getAllByRole('button', { name: '从正文删掉' })[0]!)
    expect(body().value.split('\n')).toEqual(['甲', '', expect.stringMatching(URL_OF), '', '乙'])
    click('从正文删掉')

    expect(body()).toHaveValue('甲\n乙')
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
    processImage.mockResolvedValueOnce({ ok: false, reason: 'unsupportedType' })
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
    processImage.mockResolvedValue({ ok: false, reason: 'unsupportedType' })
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

    const link = screen.getByRole('link', { name: '去登录' })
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

const items = () => screen.queryByRole('list', { name: '插入的图片' })
const paste = (files: File[], text: string) =>
  fireEvent.paste(body(), { clipboardData: { files, getData: () => text } })
const type = (value: string) => fireEvent.change(body(), { target: { value } })

describe('位置：在标签和正文框之间', () => {
  it('按钮和状态在「正文（Markdown）」标签后、正文框前', async () => {
    await open()
    await choose(file())
    const label = screen.getByText('正文（Markdown）')
    const follows = (a: Node, b: Node) =>
      Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING)

    for (const each of [button('插入图片'), list()]) {
      expect(follows(label, each)).toBe(true)
      expect(follows(each, body())).toBe(true)
    }
  })
})

describe('插在哪里', () => {
  it('打开以后没点过正文：插在末尾', async () => {
    await open({ bodyMarkdown: '甲\n乙' })
    body().setSelectionRange(0, 0)

    await choose(file())

    expect(body().value).toMatch(/^甲\n乙\n\n!\[\]/)
  })

  it('写过又离开：插在上次光标处', async () => {
    await open({ bodyMarkdown: '甲\n乙' })
    act(() => body().focus())
    body().setSelectionRange(1, 1)
    act(() => body().blur())

    await choose(file())

    expect(body().value).toMatch(/^甲\n\n!\[\].*\n\n乙$/)
  })

  const drop = async (files: File[]) => {
    fireEvent.drop(body(), { dataTransfer: { files }, clientX: 5, clientY: 5 })
    await pass()
  }
  const pointAt = (offset: number) => {
    document.caretPositionFromPoint = () =>
      ({ offsetNode: body(), offset }) as unknown as CaretPosition
  }
  afterEach(() => {
    Reflect.deleteProperty(document, 'caretPositionFromPoint')
  })

  it('浏览器说得出落点：插在落点，几张依次排下去，光标不动', async () => {
    await open({ bodyMarkdown: '甲\n乙' })
    body().setSelectionRange(3, 3)
    act(() => body().focus())
    pointAt(1)

    await drop([file(), file('b.jpg')])

    expect(body().value.split('\n')).toEqual([
      '甲',
      '',
      expect.stringMatching(URL_OF),
      '',
      expect.stringMatching(URL_OF),
      '',
      '乙',
    ])
    expect(body().selectionStart).toBe(body().value.length)
  })

  it('处理期间在落点前面打了字：落点跟着挪', async () => {
    let finish!: (image: ProcessedImage) => void
    processImage.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)))
    await open({ bodyMarkdown: '甲\n乙' })
    pointAt(1)
    await drop([file()])

    type('前前甲\n乙')
    finish(good)
    await pass()

    expect(body().value).toMatch(/^前前甲\n\n!\[\].*\n\n乙$/)
  })

  it('浏览器说不出落点：插在光标处', async () => {
    await open({ bodyMarkdown: '甲\n乙' })
    act(() => body().focus())
    body().setSelectionRange(1, 1)

    await drop([file()])

    expect(body().value).toMatch(/^甲\n\n!\[\].*\n\n乙$/)
  })
})

describe('拖到正文框外', () => {
  const HINT = '请把图片拖到正文里'
  const files = () => ({ types: ['Files'], files: [file()] })
  const title = () => screen.getByRole('textbox', { name: '标题' })

  it('不打开文件、不插入，提示拖到正文里；再选图后收起', async () => {
    await open()

    // false：默认动作（打开文件、离开本页）被拦下
    expect(fireEvent.dragOver(title(), { dataTransfer: files() })).toBe(false)
    expect(screen.queryByText(HINT)).toBeNull()
    expect(fireEvent.drop(title(), { dataTransfer: files() })).toBe(false)
    await pass()

    expect(screen.getByRole('alert')).toHaveTextContent(HINT)
    expect(processImage).not.toHaveBeenCalled()
    expect(body()).toHaveValue('甲')

    await choose(file())
    expect(screen.queryByText(HINT)).toBeNull()
  })

  it('落在页面空白处一样；落在正文框里照常插入、不提示', async () => {
    await open()

    expect(fireEvent.drop(document.body, { dataTransfer: files() })).toBe(false)
    expect(screen.getByRole('alert')).toHaveTextContent(HINT)

    fireEvent.drop(body(), { dataTransfer: files() })
    await pass()

    expect(screen.queryByText(HINT)).toBeNull()
    expect(body().value).toMatch(URL_OF)
  })

  it.each([
    ['页面空白处', () => document.body],
    ['正文框里', () => body()],
  ])('正文只读时拖到%s：只是不打开文件，不提示', async (_, target) => {
    // 同一篇在别处改过：正文只读，等作者选哪一份
    await openReadOnly()

    expect(fireEvent.dragOver(target(), { dataTransfer: files() })).toBe(false)
    expect(fireEvent.drop(target(), { dataTransfer: files() })).toBe(false)
    await pass()

    expect(screen.queryByText(HINT)).toBeNull()
    expect(processImage).not.toHaveBeenCalled()
  })

  it('拖文字不受影响', async () => {
    await open()
    const text = { types: ['text/plain'], files: [] }

    expect(fireEvent.dragOver(title(), { dataTransfer: text })).toBe(true)
    expect(fireEvent.drop(title(), { dataTransfer: text })).toBe(true)
    expect(screen.queryByText(HINT)).toBeNull()
  })
})

describe('剪贴板', () => {
  it('有真正的文字：只贴文字', async () => {
    await open()

    const allowed = paste([file()], '一段文字')
    await pass()

    expect(allowed).toBe(true)
    expect(processImage).not.toHaveBeenCalled()
  })

  it.each(['a.jpg', 'a.jpg\r\nb.jpg', 'a.jpg\n'])('文字只是文件名 %j：只插图片', async (text) => {
    await open()

    const allowed = paste([file(), file('b.jpg')], text)
    await pass()

    expect(allowed).toBe(false)
    expect(processImage).toHaveBeenCalledTimes(2)
  })
})

describe('语法没了又回来', () => {
  it('收起、不提示离开；回来了重新显示和「重试」，图片数据还在', async () => {
    api.uploadImage.mockResolvedValueOnce(failed({ kind: 'network' }))
    await open()
    await choose(file())
    const written = body().value

    type('乙')
    expect(items()).toBeNull()
    expect(asksBeforeLeaving()).toBe(true) // 正文还没存上
    await pass(3000)
    expect(asksBeforeLeaving()).toBe(false)

    type(written)
    await pass(3000)
    expect(list()).toHaveTextContent('没传上去')
    expect(asksBeforeLeaving()).toBe(true)

    click('重试')
    await pass()
    expect(api.uploadImage.mock.calls[1]![1]).toBe(good.ok && good.blob)
  })

  it('还没传的：轮到时语法不在就跳过，回来了再传', async () => {
    let finish!: (value: unknown) => void
    api.uploadImage.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)))
    await open()
    await choose(file(), file('b.jpg'))
    const written = body().value

    type(written.split('\n').slice(0, 3).join('\n'))
    finish(stored())
    await pass(3000)
    expect(api.uploadImage).toHaveBeenCalledOnce()
    expect(within(list()).getAllByRole('listitem')).toHaveLength(1)
    expect(asksBeforeLeaving()).toBe(false)

    type(written)
    await pass(3000)
    expect(api.uploadImage).toHaveBeenCalledTimes(2)
    expect(within(list()).getAllByRole('listitem')).toHaveLength(2)
  })

  it('「从正文删掉」删掉每一处；另一处版本把语法带回来时这一条又出现', async () => {
    api.uploadImage.mockResolvedValue(failed({ kind: 'network' }))
    await open()
    await choose(file())
    const written = body().value
    type(`${written}${written}`)

    click('从正文删掉')

    expect(body().value).not.toMatch(URL_OF)
    expect(items()).toBeNull()
    type(written)
    expect(list()).toHaveTextContent('没传上去')
  })
})

describe('确认框开着时', () => {
  const published = {
    status: 'published',
    hasUnpublishedChanges: true,
    publicSlug: 'my-post',
    publishedAt: '2026-12-20T00:00:00Z',
  } as const

  it.each([
    ['发布', '先不发布', {}],
    ['下线', '先不下线', published],
    ['放弃修改', '先不放弃', published],
  ] as const)('%s：先不插，描述不可改，关掉后再插', async (name, cancel, over) => {
    await open(over)
    act(() => body().focus())
    await choose(file())
    let finish!: (image: ProcessedImage) => void
    processImage.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)))
    await choose(file('b.jpg'))
    const before = body().value

    click(name)
    finish(good)
    await pass()

    expect(body()).toHaveValue(before)
    expect(
      screen.getByRole('textbox', { name: '描述（看不见图片的人读到它）', hidden: true }),
    ).toHaveAttribute('readonly')

    fireEvent.click(screen.getByRole('button', { name: cancel }))
    await pass()
    expect(body().value.match(new RegExp(URL_OF, 'g'))).toHaveLength(2)
    // 光标跟到第二张后面的空行之后，不被甩到别处
    expect(body().selectionStart).toBe(body().value.length)
    expect(body().value).toMatch(/\)\n\n$/)
  })
})

describe('登录过期与当天张数用完', () => {
  it.each<AdminFailure>([
    { kind: 'login_required' },
    { kind: 'refused', code: 'daily_limit', params: { limit: 50 }, stops: true },
  ])('$kind：后面的不再尝试，说明只有一次，「全部重试」接着传', async (failure) => {
    api.uploadImage.mockResolvedValueOnce(failed(failure))
    await open()

    await choose(file(), file('b.jpg'), file('c.jpg'))

    expect(api.uploadImage).toHaveBeenCalledOnce()
    expect(within(list()).getAllByRole('listitem')).toHaveLength(3)
    expect(screen.queryAllByRole('link', { name: '去登录' })).toHaveLength(
      failure.kind === 'login_required' ? 1 : 0,
    )

    click('全部重试')
    await pass()
    expect(api.uploadImage).toHaveBeenCalledTimes(4)
    expect(screen.queryByRole('button', { name: '全部重试' })).toBeNull()
  })

  it('网络失败没有「全部重试」', async () => {
    api.uploadImage.mockResolvedValue(failed({ kind: 'network' }))
    await open()
    await choose(file())
    expect(screen.queryByRole('button', { name: '全部重试' })).toBeNull()
  })
})

describe('等待审核时图片也不能改', () => {
  const HINT = /^一次最多 10 张/

  it.each([
    ['重试', { kind: 'network' }],
    ['全部重试', { kind: 'refused', code: 'daily_limit', params: { limit: 50 }, stops: true }],
  ] as [string, AdminFailure][])(
    '等待审核时 / 没传上去的图片：「%s」不能点，「插入图片」旁不再写能拖进正文',
    async (name, failure) => {
      api.me.mockResolvedValue({ ok: true, data: { isOwner: false, backupScope: 'a' } })
      api.uploadImage.mockResolvedValue(failed(failure))
      await open()
      await choose(file())
      await pass(3000)
      expect(button(name)).toBeEnabled()
      expect(screen.getByText(HINT)).toBeInTheDocument()

      const latest = post({ version: 2, bodyMarkdown: body().value })
      const review = { state: 'pending', submittedAt: '2026-12-27T14:00:00Z', reason: null }
      api.get.mockResolvedValue({ ok: true, data: latest })
      api.submit.mockResolvedValue({ ok: true, data: { ...latest, review } })
      click('提交审核')
      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '提交审核' }))
      await pass()

      expect(body()).toHaveAttribute('readonly')
      expect(button(name)).toBeDisabled()
      expect(screen.queryByText(HINT)).toBeNull()
      expect(button('插入图片')).not.toHaveAttribute('aria-describedby')
      expect(api.uploadImage).toHaveBeenCalledOnce()
    },
  )
})

describe('切换语言与插入图片', () => {
  const HAN = /[\u3000-\u303f\u4e00-\u9fff\uff00-\uffef]/
  const added = () => screen.getByRole('list', { name: 'Added images' })
  /** 插图区整块；作者写的描述在输入框的值里，不算进文字 */
  const panel = () => button('Add images').parentElement!.parentElement!

  async function openIn(lang: 'zh' | 'en') {
    api.get.mockResolvedValue({ ok: true, data: post() })
    window.history.replaceState(null, '', `/write/edit?id=${ID}`)
    const view = renderIn(lang, <Editor authUrl="https://curryxu.com" />)
    await pass()
    return view
  }

  it('写作页面的英文界面 / 八成提示是英文，切换后跟着换', async () => {
    api.images.mockResolvedValue({ ok: true, data: { usage: usage(40, 1.65 * GB) } })
    const view = await openIn('en')

    expect(screen.getByText('40 of 50 uploads used today')).toBeInTheDocument()
    expect(screen.getByText('Images use 1.65 GB of 2 GB')).toBeInTheDocument()

    view.switchTo('zh')

    expect(screen.getByText('今天已传 40 张，上限 50 张')).toBeInTheDocument()
    expect(screen.getByText('图片已用 1.65 GB，上限 2 GB')).toBeInTheDocument()
    expect(screen.queryByText(/uploads used today/)).toBeNull()
  })

  it('切换语言不影响稿子 / 图片上传中切换：条目还在、状态换成英文、每张只传一次', async () => {
    const finish: ((value: unknown) => void)[] = []
    api.uploadImage.mockImplementation(() => new Promise((resolve) => finish.push(resolve)))
    const { switchTo } = await openIn('zh')
    await choose(file(), file('b.jpg'), file('c.jpg'))
    finish[0]!(stored())
    await pass()
    const rows = within(list()).getAllByRole('listitem')
    const written = document.querySelector('textarea[rows="20"]')!.textContent
    expect(api.uploadImage).toHaveBeenCalledTimes(2)

    switchTo('en')
    await pass()

    const after = within(added()).getAllByRole('listitem')
    expect(after).toHaveLength(3)
    after.forEach((row, at) => expect(row).toBe(rows[at]))
    expect(after[0]).toHaveTextContent('Image 1Uploaded')
    expect(after[1]).toHaveTextContent('Image 2Uploading…')
    expect(after[2]).toHaveTextContent('Image 3Waiting to upload')
    expect(api.uploadImage).toHaveBeenCalledTimes(2)
    expect(document.querySelector('textarea[rows="20"]')!.textContent).toBe(written)

    finish[1]!(stored())
    await pass()
    finish[2]!(stored())
    await pass()
    expect(processImage).toHaveBeenCalledTimes(3)
    expect(api.uploadImage).toHaveBeenCalledTimes(3)
    expect(new Set(api.uploadImage.mock.calls.map(([id]) => id)).size).toBe(3)
    for (const row of after) expect(row).toHaveTextContent('Uploaded')
  })

  it('切换语言不影响稿子 / 组字中切换：组字结束后图片语法只插一次', async () => {
    const { switchTo } = await openIn('zh')
    const area = document.querySelector<HTMLTextAreaElement>('textarea[rows="20"]')!
    fireEvent.compositionStart(area)
    await choose(file())

    switchTo('en')
    await pass(5000)
    expect(area).toHaveValue('甲')
    expect(api.uploadImage).not.toHaveBeenCalled()

    fireEvent.compositionEnd(area)
    await pass()
    await pass(3000)
    expect(area.value.match(new RegExp(URL_OF, 'g'))).toHaveLength(1)
    expect(api.uploadImage).toHaveBeenCalledOnce()
  })

  it('服务器原因用界面语言 / 带数字的原因', async () => {
    api.uploadImage.mockResolvedValue(
      failed({
        kind: 'refused',
        code: 'storage_full',
        params: { usedBytes: 2 * GB - 1 },
        stops: true,
      }),
    )
    await openIn('en')

    await choose(file())

    expect(added()).toHaveTextContent(
      'Not uploaded: Images use 1.99 GB (limit 2 GB). Delete unused ones; the space is freed after 30 days. Your text and the image are still here.',
    )
    expect(panel().textContent).not.toMatch(HAN)
  })

  it('服务器原因用界面语言 / 全站满了', async () => {
    api.uploadImage.mockResolvedValue(failed({ kind: 'refused', code: 'site_full' }))
    await openIn('en')

    await choose(file())

    expect(added()).toHaveTextContent(
      'Not uploaded: The site’s image storage is full. Contact the site owner',
    )
    expect(panel().textContent).not.toMatch(HAN)
  })

  it('写作页面的英文界面 / 插图区的按钮、提示、描述框', async () => {
    api.uploadImage.mockResolvedValue(failed({ kind: 'login_required' }))
    await openIn('en')
    expect(button('Add images')).toHaveAccessibleDescription(
      'Up to 10 at a time. You can also drag them into the body or paste',
    )

    await choose(...Array.from({ length: 11 }, (_, i) => file(`${i}.jpg`)))
    expect(screen.getByRole('alert')).toHaveTextContent('Up to 10 at a time')
    fireEvent.drop(document.body, { dataTransfer: { types: ['Files'], files: [file()] } })
    expect(panel()).toHaveTextContent('Drop images into the body')

    await choose(file())
    const alt = screen.getByRole('textbox', {
      name: 'Description (read to people who can’t see the image)',
    })
    expect(alt).toHaveAttribute('placeholder', 'Optional. You’ll be reminded before publishing')
    expect(alt).toHaveAttribute('lang', 'zh-CN')
    expect(added()).toHaveTextContent('Not uploaded: Sign-in required.')
    for (const name of ['Try all again', 'Try again', 'Remove from body']) button(name)
    expect(panel().textContent).not.toMatch(HAN)
  })

  it.each([
    ['unsupportedType', 'Only JPEG, PNG, WebP and GIF are supported'],
    ['animatedNotGif', 'Animated images must be GIF'],
    ['sourceTooLarge', 'The file is over 40 MB. Make it smaller and try again'],
    ['gifTooLarge', 'The GIF is over 5 MB. Choose a smaller one'],
    ['resultTooLarge', 'Still over 5 MB after processing. Choose another one'],
    ['cannotDraw', 'This image is too large to process. Make it smaller and try again'],
    ['cannotRead', 'This browser can’t read this image type. Use JPG or PNG'],
  ] as const)('服务器原因用界面语言 / 显示后再切换：处理失败 %s', async (reason, english) => {
    processImage.mockResolvedValue({ ok: false, reason })
    const { switchTo } = await openIn('zh')
    await choose(file())

    switchTo('en')

    expect(added()).toHaveTextContent(`Image 1${english}`)
    button('OK')
    expect(processImage).toHaveBeenCalledOnce()
  })

  it.each([
    [{ kind: 'network' }, 'No connection'],
    [{ kind: 'timeout' }, 'The connection is too slow and timed out'],
    [{ kind: 'server', status: 500 }, 'Something went wrong on the server'],
  ] as const)('服务器原因用界面语言 / 显示后再切换：上传失败 %o', async (failure, english) => {
    api.uploadImage.mockResolvedValue(failed(failure))
    const { switchTo } = await openIn('zh')
    await choose(file())

    switchTo('en')
    await pass()

    expect(added()).toHaveTextContent(
      `Not uploaded: ${english}. Your text and the image are still here.`,
    )
    expect(api.uploadImage).toHaveBeenCalledOnce()
  })
})

describe('作者写的内容不翻译：图片描述输入框', () => {
  it('作者写的内容不翻译 / 改选后输入框跟着变：图片描述框立即是 en', async () => {
    await open()
    await choose(file())
    const alt = () => within(list()).getByRole<HTMLInputElement>('textbox')
    fireEvent.change(alt(), { target: { value: '示例描述' } })
    expect(alt().lang).toBe('zh-CN')

    fireEvent.click(screen.getByRole('radio', { name: 'English' }))

    expect(alt().lang).toBe('en')
    expect(alt()).toHaveValue('示例描述')
  })
})
