import { act, fireEvent, render, screen } from '@testing-library/react'
import { cookies, headers } from 'next/headers'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  cancelOfflineReaction,
  eraseMyData,
  exportMyData,
  listFollows,
  listMyFavorites,
  listMyOfflineReactions,
  setReaction,
} from '@/lib/api-client'
import { LanguageProvider } from '@/lib/i18n/LanguageProvider'
import MePage, { generateMetadata } from './page'

vi.mock('next/headers', () => ({ cookies: vi.fn(), headers: vi.fn() }))
vi.mock('@/lib/api-client', () => ({
  cancelOfflineReaction: vi.fn(),
  eraseMyData: vi.fn(),
  exportMyData: vi.fn(),
  listFollows: vi.fn(),
  listMyFavorites: vi.fn(),
  listMyOfflineReactions: vi.fn(),
  setFollow: vi.fn(),
  setReaction: vi.fn(),
}))

const props = (page?: string) => ({ searchParams: Promise.resolve(page ? { page } : {}) })
const ok = (data?: object) => ({ data, response: new Response(null, { status: 200 }) }) as never
const refused = (status: number) =>
  ({ error: { status }, response: new Response(null, { status }) }) as never
const favorites = (...titles: string[]) =>
  ok({
    items: titles.map((title) => ({ slug: title, title, favoritedAt: '2026-12-30T18:00:00Z' })),
    page: 1,
    pageSize: 10,
    total: titles.length,
  })

const offline = (...kinds: string[]) =>
  ok({
    items: kinds.map((kind) => ({ kind, reactedAt: '2026-12-30T18:00:00Z' })),
    page: 1,
    pageSize: 50,
    total: kinds.length,
  })

const follows = (...names: string[]) =>
  ok({
    items: names.map((name) => ({
      handle: name,
      name,
      published: true,
      followedAt: '2026-12-30T18:00:00Z',
    })),
    page: 1,
    pageSize: 50,
    total: names.length,
  })

// Only a request whose body cancels that one thing reaches these.
const unfavoritePost = vi.fn<(options: Parameters<typeof setReaction>[0]) => Promise<never>>()
const removeOfflineLike =
  vi.fn<(options: Parameters<typeof cancelOfflineReaction>[0]) => Promise<never>>()

/** What the login service says: whether anyone is signed in, and to a renewal. */
let signedIn: boolean | 'down'
const authService = vi.fn(async (url: string) => {
  if (signedIn === 'down') throw new TypeError('fetch failed')
  if (url.endsWith('/signed-in')) return Response.json({ signedIn, language: null })
  return new Response(null, { status: signedIn ? 200 : 401 })
})

async function open(page?: string, lang: 'zh' | 'en' = 'zh') {
  render(<LanguageProvider initialLang={lang}>{await MePage(props(page))}</LanguageProvider>)
  await act(async () => {})
}
const click = (name: string) =>
  act(async () => void fireEvent.click(screen.getByRole('button', { name })))

function expectOnlySignIn() {
  expect(screen.getAllByText('需要登录')).toHaveLength(1)
  expect(screen.getAllByRole('link', { name: '登录' })).toHaveLength(1)
  expect(screen.queryByRole('heading', { level: 2 })).toBeNull()
  expect(screen.queryByRole('button')).toBeNull()
}

beforeEach(() => {
  signedIn = true
  authService.mockClear()
  vi.stubGlobal('fetch', authService)
  vi.mocked(cookies).mockResolvedValue({ get: () => undefined } as never)
  vi.mocked(headers).mockResolvedValue(new Headers({ 'accept-language': 'zh-CN' }) as never)
  vi.mocked(eraseMyData).mockReset().mockResolvedValue(ok())
  vi.mocked(exportMyData).mockReset()
  vi.mocked(listMyFavorites).mockReset().mockResolvedValue(favorites('甲篇'))
  vi.mocked(listMyOfflineReactions).mockReset().mockResolvedValue(offline())
  // Switched off, as by default.
  vi.mocked(listFollows).mockReset().mockResolvedValue(refused(404))
  removeOfflineLike.mockReset()
  unfavoritePost.mockReset()
  vi.mocked(setReaction)
    .mockReset()
    .mockImplementation((options) => {
      const { kind, on } = options.body
      if (kind !== 'favorite' || on) throw new Error(`unexpected write: ${kind} ${on}`)
      return unfavoritePost(options) as never
    })
  vi.mocked(cancelOfflineReaction)
    .mockReset()
    .mockImplementation((options) => {
      if (options.body.kind !== 'like') throw new Error(`unexpected kind: ${options.body.kind}`)
      return removeOfflineLike(options) as never
    })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('我的收藏列表', () => {
  it('页面不被搜索引擎收录', async () => {
    expect(await generateMetadata()).toEqual({
      title: '我的 · curryxu',
      robots: { index: false },
    })
  })

  it('地址里的页码交给列表；不是页码的是 404', async () => {
    await open('2')
    expect(vi.mocked(listMyFavorites).mock.calls[0]![0]!.query).toEqual({ page: 2, page_size: 10 })

    await expect(MePage(props('x'))).rejects.toThrow('NEXT_HTTP_ERROR_FALLBACK;404')
  })

  it('从后退缓存恢复时先清空再读取：可能换了人', async () => {
    await open()
    await click('删除我的数据')
    let give!: (answer: never) => void
    vi.mocked(listMyFavorites).mockReturnValue(new Promise((resolve) => (give = resolve)) as never)
    const event = Object.assign(new Event('pageshow'), { persisted: true })
    await act(async () => void window.dispatchEvent(event))
    expect(screen.queryByText('甲篇')).toBeNull()
    expect(screen.queryByRole('heading', { level: 2 })).toBeNull()

    await act(async () => give(favorites()))
    expect(screen.getByText('还没有收藏')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '确认删除' })).toBeNull()
    expect(listMyFavorites).toHaveBeenCalledTimes(2)
  })
})

describe('未登录打开 /me', () => {
  it('整页只有一个「需要登录」', async () => {
    signedIn = false
    vi.mocked(listMyFavorites).mockResolvedValue(refused(401))
    await open()

    expectOnlySignIn()
    expect(screen.getByRole('status')).toHaveTextContent('需要登录')
    expect(screen.getByRole('link', { name: '登录' })).toHaveAttribute(
      'href',
      `https://curryxu.com/login?next=${encodeURIComponent(window.location.href)}`,
    )
  })

  it('点赞收藏关闭时也一样', async () => {
    signedIn = false
    vi.mocked(listMyFavorites).mockResolvedValue(refused(404))
    await open()

    expectOnlySignIn()
  })

  it('用到一半登录失效：换成「需要登录」，焦点跟过去', async () => {
    await open()
    signedIn = false
    vi.mocked(eraseMyData).mockResolvedValue(refused(401))
    await click('删除我的数据')
    screen.getByRole('button', { name: '确认删除' }).focus()
    await click('确认删除')

    expectOnlySignIn()
    expect(screen.getByRole('status')).toHaveFocus()
  })
})

describe('数据操作区', () => {
  it('读到收藏之前不显示', async () => {
    vi.mocked(listMyFavorites).mockReturnValue(new Promise(() => {}) as never)
    await open()
    expect(screen.queryByRole('heading', { level: 2 })).toBeNull()
  })

  it.each([[true], ['down' as const]])(
    '点赞收藏关闭时仍可导出与删除，标题跟着语言（登录服务：%s）',
    async (state) => {
      signedIn = state
      vi.mocked(listMyFavorites).mockResolvedValue(refused(404))
      await open(undefined, 'en')

      expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('My page')
      expect(document.title).toBe('My page · curryxu')
      expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual([
        'My data',
      ])
    },
  )

  it('收藏读取失败时仍可导出与删除', async () => {
    vi.mocked(listMyFavorites).mockResolvedValue(refused(500))
    await open()
    expect(screen.getByText('暂时读不出来')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '导出我的数据' })).toBeInTheDocument()
  })

  it('确认删除后收藏列表为空，提示仍在', async () => {
    await open()
    expect(screen.getByRole('link', { name: '甲篇' })).toBeInTheDocument()
    vi.mocked(listMyFavorites).mockResolvedValue(favorites())
    await click('删除我的数据')
    await click('确认删除')

    expect(screen.queryByText('甲篇')).toBeNull()
    expect(screen.getByText('还没有收藏')).toBeInTheDocument()
    expect(screen.getByText('已删除你的点赞、收藏和昵称')).toBeInTheDocument()
  })
})

describe('下线文章的点赞收藏', () => {
  const titles = () => screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)

  it('排在收藏之后、数据操作之前', async () => {
    vi.mocked(listMyOfflineReactions).mockResolvedValue(offline('like'))
    await open()

    expect(titles()).toEqual(['我的收藏', '已下线文章的点赞和收藏', '我的数据'])
  })

  it('没确认登录之前不读取', async () => {
    vi.mocked(listMyFavorites).mockReturnValue(new Promise(() => {}) as never)
    await open()

    expect(listMyOfflineReactions).not.toHaveBeenCalled()
  })

  it('列表里取消时文章刚下线 / 从收藏消失并出现在下线区块里', async () => {
    await open()
    unfavoritePost.mockResolvedValue(refused(404))
    vi.mocked(listMyFavorites).mockResolvedValue(favorites())
    vi.mocked(listMyOfflineReactions).mockResolvedValue(offline('favorite'))
    await click('取消收藏：甲篇')

    expect(screen.queryByText('甲篇')).toBeNull()
    expect(screen.queryByText(/已取消收藏/)).toBeNull()
    expect(screen.getByRole('listitem')).toHaveTextContent('这篇文章已下线')
    expect(listMyOfflineReactions).toHaveBeenCalledTimes(2)
  })

  it('取消进行中数据被删除 / 旧请求的回应不写进重新读取的区块', async () => {
    vi.mocked(listMyOfflineReactions).mockResolvedValue(offline('like'))
    await open()
    let give!: (answer: never) => void
    removeOfflineLike.mockReturnValue(new Promise((resolve) => (give = resolve)) as never)
    await click('取消点赞')
    await click('删除我的数据')
    await click('确认删除')
    await act(async () => give(ok()))

    // The new one shows what it read itself, untouched by the old request's answer.
    expect(screen.getByRole('button', { name: '取消点赞' })).toHaveAttribute(
      'aria-disabled',
      'false',
    )
    expect(screen.queryByText('已取消点赞')).toBeNull()
    expect(listMyOfflineReactions).toHaveBeenCalledTimes(2)
  })
})

describe('管理关注的人', () => {
  const titles = () => screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)
  const dataSection = () => screen.getByRole('region', { name: '我的数据' }).textContent

  it('关注默认关闭 / 没有这一段，「我的数据」与原来逐字相同', async () => {
    await open()

    expect(titles()).toEqual(['我的收藏', '我的数据'])
    expect(dataSection()).toBe(
      '我的数据你点赞或收藏后，博客会保存账号编号、昵称、点赞和收藏。昵称、点赞和收藏可以导出成一个 JSON 文件，也可以把这些数据全部删除。导出我的数据删除我的数据',
    )
    await click('删除我的数据')
    expect(screen.getByRole('group')).toHaveAccessibleDescription(
      '你的点赞、收藏和昵称会马上删除，不能恢复。数据库备份里的副本会在 7 天后清除。你在 curryxu.com 的账号不受影响。',
    )
    await click('确认删除')
    expect(screen.getByText('已删除你的点赞、收藏和昵称')).toBeInTheDocument()
    expect(document.body.textContent).not.toContain('关注')
  })

  it('开着时 / 排在数据操作之前，说明、确认与完成都提「关注」，删除后重读', async () => {
    vi.mocked(listFollows).mockResolvedValue(follows('林一'))
    await open()

    expect(titles()).toEqual(['我的收藏', '我关注的人', '我的数据'])
    expect(dataSection()).toContain('点赞、收藏、关注和昵称可以导出')
    vi.mocked(listFollows).mockResolvedValue(follows())
    await click('删除我的数据')
    expect(screen.getByRole('group')).toHaveAccessibleDescription(
      /^你的点赞、收藏、关注和昵称会马上删除，不能恢复。/,
    )
    await click('确认删除')

    expect(screen.getByText('已删除你的点赞、收藏、关注和昵称')).toBeInTheDocument()
    expect(screen.getByText('还没有关注的人')).toBeInTheDocument()
    expect(screen.queryByText('林一')).toBeNull()
    expect(listFollows).toHaveBeenCalledTimes(2)
  })

  it('关注默认关闭 / 名单读不出来，重试才知道没开：这一段消失，焦点到「我的数据」', async () => {
    vi.mocked(listFollows).mockResolvedValueOnce(refused(500))
    await open()

    await click('重试')

    expect(titles()).toEqual(['我的收藏', '我的数据'])
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: '我的数据' }))
  })

  const unread = {
    '500': () => refused(500),
    断网: () => ({ error: new TypeError('fetch failed') }) as never,
  }
  it.each([
    ['500', 'zh', '暂时读不出来', '重试'],
    ['500', 'en', 'This can’t be loaded right now', 'Try again'],
    ['断网', 'zh', '暂时读不出来', '重试'],
    ['断网', 'en', 'This can’t be loaded right now', 'Try again'],
  ] as const)(
    '关注默认关闭 / 名单读不出来（%s，%s）：整页不提关注，可以重试',
    async (how, lang, failed, retry) => {
      vi.mocked(listFollows).mockResolvedValue(unread[how]())
      await open(undefined, lang)

      expect(screen.getByText(failed)).toBeInTheDocument()
      expect(document.body.textContent).not.toMatch(/关注|follow/i)
      await click(retry)
      expect(listFollows).toHaveBeenCalledTimes(2)
      expect(document.activeElement).not.toBe(document.body)
      expect(document.body.textContent).not.toMatch(/关注|follow/i)
    },
  )

  it('开着时 / 读成功过以后再读失败：标题照旧，说明仍提「关注」', async () => {
    vi.mocked(listFollows).mockResolvedValue(follows('林一'))
    await open()
    vi.mocked(listFollows).mockResolvedValue(refused(500))
    await click('删除我的数据')
    await click('确认删除')

    expect(titles()).toEqual(['我的收藏', '我关注的人', '我的数据'])
    expect(dataSection()).toContain('点赞、收藏、关注和昵称可以导出')
  })

  it.each([
    [
      'zh',
      '你点赞、收藏或关注后，博客会保存账号编号、点赞、收藏、关注和昵称。点赞、收藏、关注和昵称可以导出成一个 JSON 文件，也可以把这些数据全部删除。',
    ],
    [
      'en',
      'Once you like or favorite a post or follow an author, the blog keeps your account ID, likes, favorites, follows and nickname. You can export your likes, favorites, follows and nickname as a JSON file, or delete all of it.',
    ],
  ] as const)('开着时 / 数据说明也说到只关注过人的读者（%s）', async (lang, about) => {
    vi.mocked(listFollows).mockResolvedValue(follows('林一'))
    await open(undefined, lang)

    expect(screen.getByText(about)).toBeInTheDocument()
  })

  it('没确认登录之前不读取', async () => {
    vi.mocked(listMyFavorites).mockReturnValue(new Promise(() => {}) as never)
    await open()

    expect(listFollows).not.toHaveBeenCalled()
  })

  it('从后退缓存恢复 / 上一位读者的名单不再出现，迟到的回应也不写进来', async () => {
    let give!: (answer: never) => void
    vi.mocked(listFollows).mockReturnValueOnce(new Promise((resolve) => (give = resolve)) as never)
    await open()
    vi.mocked(listFollows).mockResolvedValue(follows('周二'))
    const event = Object.assign(new Event('pageshow'), { persisted: true })
    await act(async () => void window.dispatchEvent(event))
    await act(async () => give(follows('林一')))

    expect(screen.getByRole('link', { name: '周二' })).toBeInTheDocument()
    expect(screen.queryByText('林一')).toBeNull()
  })
})
