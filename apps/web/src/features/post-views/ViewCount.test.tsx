import { act, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { countPostView, getPostStats } from '@/lib/api-client'
import { LanguageProvider } from '@/lib/i18n/LanguageProvider'
import { ViewCount } from './index'

vi.mock('@/lib/api-client', () => ({ getPostStats: vi.fn(), countPostView: vi.fn() }))

let visibility: DocumentVisibilityState

/** The client is downloaded when the count is due; without this, "not called" proves nothing. */
const settle = () => act(() => vi.dynamicImportSettled())

/** Lets time pass, and whatever was waiting for it happen. */
const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))

async function turn(state: DocumentVisibilityState): Promise<void> {
  visibility = state
  await act(async () => {
    document.dispatchEvent(new Event('visibilitychange'))
  })
}

async function open(lang: 'zh' | 'en' = 'zh', views = 1234) {
  const page = render(
    <LanguageProvider initialLang={lang}>
      <ViewCount slug="a" views={views} />
    </LanguageProvider>,
  )
  await pass(0)
  return page
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] })
  visibility = 'visible'
  vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility)
  vi.mocked(getPostStats).mockReset()
  vi.mocked(countPostView)
    .mockReset()
    .mockResolvedValue({ response: new Response(null, { status: 204 }) } as never)
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('文章页显示阅读量', () => {
  it.each([
    ['zh', 1234, '1,234', '阅读 1,234'],
    ['en', 1234, '1,234', '1,234 views'],
    ['en', 1, '1', '1 view'],
    ['zh', 0, '0', '阅读 0'],
  ] as const)('显示阅读量 / 中英两种 %s %i', async (lang, views, number, spoken) => {
    const { container } = await open(lang, views)

    expect(screen.getByText(number)).toHaveAttribute('aria-hidden', 'true')
    expect(container.querySelector('svg')!.closest('[aria-hidden="true"]')).not.toBeNull()
    expect(screen.getByText(spoken).closest('[aria-hidden]')).toBeNull()
    await settle()
    expect(getPostStats).not.toHaveBeenCalled()
  })
})

describe('停留后计一次阅读', () => {
  it('停留满 5 秒 / 只发一次', async () => {
    await open()
    await pass(4999)
    await settle()
    expect(countPostView).not.toHaveBeenCalled()

    await pass(1)
    await settle()
    expect(countPostView).toHaveBeenCalledExactlyOnceWith({ path: { slug: 'a' } })

    await turn('hidden')
    await turn('visible')
    await pass(60_000)
    await settle()
    expect(countPostView).toHaveBeenCalledTimes(1)
  })

  it('不足 5 秒或页面不可见 / 隐藏期间不累计', async () => {
    await open()
    await pass(3000)
    await turn('hidden')
    await pass(60_000)
    await settle()
    expect(countPostView).not.toHaveBeenCalled()

    await turn('visible')
    await pass(1999)
    await settle()
    expect(countPostView).not.toHaveBeenCalled()
    await pass(1)
    await settle()
    expect(countPostView).toHaveBeenCalledTimes(1)
  })

  it('不足 5 秒或页面不可见 / 在后台打开后一直没切过去', async () => {
    visibility = 'hidden'
    await open()
    await pass(60_000)

    await settle()
    expect(countPostView).not.toHaveBeenCalled()
  })

  it('不足 5 秒或页面不可见 / 不足 5 秒就离开', async () => {
    const page = await open()
    await pass(3000)
    page.unmount()
    await turn('hidden')
    await turn('visible')
    await pass(60_000)

    await settle()
    expect(countPostView).not.toHaveBeenCalled()
  })

  it('停留满 5 秒 / 计数失败：不提示、不重试，数字照旧', async () => {
    vi.mocked(countPostView).mockResolvedValue({
      error: {},
      response: new Response(null, { status: 429 }),
    } as never)
    await open()
    await pass(60_000)

    await settle()
    expect(countPostView).toHaveBeenCalledTimes(1)
    expect(screen.getByText('1,234')).toBeInTheDocument()
    expect(screen.getByText('阅读 1,234')).toBeInTheDocument()
  })
})
