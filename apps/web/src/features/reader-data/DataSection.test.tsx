import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { eraseMyData, exportMyData } from '@/lib/api-client'
import { LanguageProvider } from '@/lib/i18n/LanguageProvider'
import { DataSection } from './index'
import { dataText, en, zh, type DataKey } from './messages'

vi.mock('@/lib/api-client', () => ({ eraseMyData: vi.fn(), exportMyData: vi.fn() }))
vi.mock('@/lib/account/AccountEntryProvider', () => ({
  useAccountEntry: () => ({ entry: 'pending', authUrl: 'https://auth.example.test' }),
}))

const ok = (status: number, data?: object) =>
  ({ data, response: new Response(null, { status }) }) as never
const refused = (status: number, body: object = {}) =>
  ({ error: { status, ...body }, response: new Response(null, { status }) }) as never

const DATA = {
  nickname: '读者甲',
  likes: [{ slug: 'p1', title: '第 1 篇', likedAt: '2026-12-30T18:00:00Z' }],
  favorites: [],
  comments: [],
  reports: [],
  blocked: false,
}

const onErased = vi.fn()
const onSignedOut = vi.fn()
const saved: { name: string; blob: Blob }[] = []

function open(lang: 'zh' | 'en' = 'zh', follows?: boolean) {
  return render(
    <LanguageProvider initialLang={lang}>
      <DataSection follows={follows} onErased={onErased} onSignedOut={onSignedOut} />
    </LanguageProvider>,
  )
}

const button = (name: string) => screen.getByRole('button', { name })
const click = (name: string) => act(async () => void fireEvent.click(button(name)))

beforeEach(() => {
  saved.length = 0
  onErased.mockReset()
  onSignedOut.mockReset()
  vi.mocked(exportMyData).mockReset().mockResolvedValue(ok(200, DATA))
  vi.mocked(eraseMyData).mockReset().mockResolvedValue(ok(204))
  let made: Blob
  vi.stubGlobal(
    'URL',
    Object.assign(URL, {
      createObjectURL: vi.fn((blob: Blob) => {
        made = blob
        return 'blob:made'
      }),
      revokeObjectURL: vi.fn(),
    }),
  )
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    expect(this.href).toBe('blob:made')
    saved.push({ name: this.download, blob: made })
  })
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('导出自己的数据', () => {
  it('导出 / 下载 blog-data.json，读屏得到通知', async () => {
    open()
    await click('导出我的数据')

    expect(exportMyData).toHaveBeenCalledExactlyOnceWith({
      baseUrl: '',
      signal: expect.any(AbortSignal),
    })
    expect(saved.map((file) => file.name)).toEqual(['blog-data.json'])
    expect(JSON.parse(await saved[0]!.blob.text())).toEqual(DATA)
    expect(screen.getByText('已导出，文件名是 blog-data.json')).toHaveAttribute('role', 'status')
  })

  it('导出 / 登录过期时续期一次再导出', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(null, { status: 200 })),
    )
    vi.mocked(exportMyData).mockResolvedValueOnce(refused(401))
    open()
    await click('导出我的数据')

    expect(exportMyData).toHaveBeenCalledTimes(2)
    expect(saved).toHaveLength(1)
  })

  it('导出 / 进行中再点不重复请求', async () => {
    vi.mocked(exportMyData).mockReturnValue(new Promise(() => {}) as never)
    open()
    await click('导出我的数据')
    expect(screen.getByText('正在导出')).toBeInTheDocument()
    await click('导出我的数据')

    expect(exportMyData).toHaveBeenCalledOnce()
  })

  it('超过次数 / 说明多久后可再导出，到时间后恢复', async () => {
    vi.useFakeTimers()
    vi.mocked(exportMyData).mockResolvedValue(
      refused(429, { code: 'export_busy', retryAfterSeconds: 2341 }),
    )
    open()
    await click('导出我的数据')

    expect(saved).toHaveLength(0)
    expect(screen.getByText('每小时最多导出 5 次，请在 40 分钟后再试')).toBeInTheDocument()
    expect(button('导出我的数据')).toHaveAttribute('aria-disabled', 'true')
    expect(button('导出我的数据')).toHaveAccessibleDescription(/40 分钟/)
    await click('导出我的数据')
    expect(exportMyData).toHaveBeenCalledOnce()

    await act(() => vi.advanceTimersByTimeAsync(2341_000))
    expect(screen.queryByText(/每小时最多/)).toBeNull()
    expect(button('导出我的数据')).toHaveAttribute('aria-disabled', 'false')
  })

  it('导出失败 / 提示与重试，焦点回到导出按钮', async () => {
    vi.mocked(exportMyData).mockResolvedValueOnce(refused(500))
    open()
    await click('导出我的数据')
    expect(screen.getByText('没有导出成功')).toBeInTheDocument()
    expect(saved).toHaveLength(0)

    await click('重试')
    expect(saved).toHaveLength(1)
    expect(button('导出我的数据')).toHaveFocus()
    expect(screen.queryByText('没有导出成功')).toBeNull()
  })
})

describe('删除自己的数据', () => {
  it('test_取消__不发请求', async () => {
    open()
    await click('删除我的数据')
    expect(screen.getByRole('group', { name: '删除你在博客的数据？' })).toHaveFocus()
    expect(screen.getByRole('group')).toHaveAccessibleDescription(
      /马上删除，不能恢复。数据库备份里的副本会在 7 天后清除。/,
    )
    expect(screen.queryByRole('button', { name: '删除我的数据' })).toBeNull()

    await click('取消')
    expect(eraseMyData).not.toHaveBeenCalled()
    expect(screen.queryByRole('group')).toBeNull()
    expect(button('删除我的数据')).toHaveFocus()
  })

  it('确认删除 / 通知页面与读屏，确认区收起', async () => {
    open()
    await click('删除我的数据')
    await click('确认删除')

    expect(eraseMyData).toHaveBeenCalledExactlyOnceWith({
      baseUrl: '',
      signal: expect.any(AbortSignal),
    })
    expect(onErased).toHaveBeenCalledOnce()
    expect(screen.getByText('已删除你的点赞、收藏和昵称')).toHaveAttribute('role', 'status')
    expect(screen.queryByRole('group')).toBeNull()
    expect(screen.getByRole('heading', { name: '我的数据' })).toHaveFocus()
  })

  it('确认删除 / 进行中不能再点也不能取消', async () => {
    vi.mocked(eraseMyData).mockReturnValue(new Promise(() => {}) as never)
    open()
    await click('删除我的数据')
    await click('确认删除')
    await click('确认删除')
    await click('取消')

    expect(eraseMyData).toHaveBeenCalledOnce()
    expect(screen.getByText('正在删除')).toBeInTheDocument()
    expect(screen.getByRole('group')).toBeInTheDocument()
  })

  it('test_删除失败__提示与重试', async () => {
    vi.mocked(eraseMyData).mockResolvedValueOnce(refused(500))
    open()
    await click('删除我的数据')
    await click('确认删除')
    expect(screen.getByText('没有删除成功')).toBeInTheDocument()
    expect(onErased).not.toHaveBeenCalled()

    let give!: (answer: never) => void
    vi.mocked(eraseMyData).mockReturnValue(new Promise((resolve) => (give = resolve)) as never)
    await click('重试')
    expect(button('确认删除')).toHaveFocus()
    expect(screen.queryByText('没有删除成功')).toBeNull()

    await act(async () => give(ok(204)))
    expect(onErased).toHaveBeenCalledOnce()
  })

  it('没有收到回应 / 说不确定有没有删除，可以重试', async () => {
    vi.mocked(eraseMyData).mockResolvedValueOnce({ error: new TypeError('fetch failed') } as never)
    open()
    await click('删除我的数据')
    await click('确认删除')
    expect(screen.getByText('不确定有没有删除成功')).toBeInTheDocument()
    expect(screen.queryByText('没有删除成功')).toBeNull()

    await click('重试')
    expect(onErased).toHaveBeenCalledOnce()
    expect(screen.queryByText('不确定有没有删除成功')).toBeNull()
  })

  it('删除失败后取消 / 提示一起收起', async () => {
    vi.mocked(eraseMyData).mockResolvedValue(refused(500))
    open()
    await click('删除我的数据')
    await click('确认删除')
    await click('取消')

    expect(screen.queryByText('没有删除成功')).toBeNull()
    expect(button('删除我的数据')).toHaveFocus()
  })
})

it.each([
  ['导出', ['导出我的数据']],
  ['删除', ['删除我的数据', '确认删除']],
])('%s时登录已失效 / 交给页面说明', async (_, names) => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(null, { status: 401 })),
  )
  vi.mocked(exportMyData).mockResolvedValue(refused(401))
  vi.mocked(eraseMyData).mockResolvedValue(refused(401))
  open()
  for (const name of names) await click(name)

  expect(onSignedOut).toHaveBeenCalledOnce()
  expect(screen.queryByText('需要登录')).toBeNull()
})

describe('关注开着时的说明', () => {
  it.each([
    [
      'zh' as const,
      ['删除我的数据', '确认删除'],
      '点赞、收藏、关注和昵称可以导出',
      '你的点赞、收藏、关注和昵称会马上删除，不能恢复。数据库备份里的副本会在 7 天后清除。你在 curryxu.com 的账号不受影响。',
      '已删除你的点赞、收藏、关注和昵称',
    ],
    [
      'en' as const,
      ['Delete my data', 'Confirm deletion'],
      'You can export your likes, favorites, follows and nickname',
      'Your likes, favorites, follows and nickname are deleted right away and can’t be restored. Copies in database backups are gone after 7 days. Your curryxu.com account stays as it is.',
      'Your likes, favorites, follows and nickname have been deleted',
    ],
  ])('%s：说明、删除确认与完成提示都提关注', async (lang, [erase, confirm], about, means, done) => {
    const view = open(lang, true)
    expect(view.container.textContent).toContain(about)
    await click(erase!)
    expect(screen.getByRole('group')).toHaveAccessibleDescription(means)
    await click(confirm!)
    expect(screen.getByText(done)).toBeInTheDocument()
  })
})

describe('中英文文案', () => {
  it('英文界面', async () => {
    open('en')
    expect(screen.getByRole('heading', { name: 'My data' })).toBeInTheDocument()
    await click('Delete my data')
    expect(button('Confirm deletion')).toBeInTheDocument()
    expect(screen.getByRole('group')).toHaveAccessibleDescription(
      /deleted right away.*Copies in database backups are gone after 7 days\./,
    )
    await click('Confirm deletion')
    expect(
      screen.getByText('Your likes, favorites and nickname have been deleted'),
    ).toBeInTheDocument()
    expect(document.body.textContent).not.toMatch(/[\u3000-\u303f\u4e00-\u9fff\uff00-\uffef]/)
  })

  it.each(Object.keys(zh) as DataKey[])('%s：占位符两边相同，没有感叹号', (key) => {
    expect(en[key].includes('{wait}')).toBe(zh[key].includes('{wait}'))
    expect(zh[key] + en[key]).not.toMatch(/[!！]/)
    expect(dataText('en', key)).toBe(en[key])
  })
})
