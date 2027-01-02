/**
 * The API client is downloaded when the count is due. These cases make that download slow or
 * fail, which needs vi.doMock, so they cannot share a file with the static mock.
 */
import { act, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

let visibility: DocumentVisibilityState

const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))
const settle = () => act(() => vi.dynamicImportSettled())

async function turn(state: DocumentVisibilityState): Promise<void> {
  visibility = state
  await act(async () => {
    document.dispatchEvent(new Event('visibilitychange'))
  })
}

/** Opens the count with a client whose download is `download`; `asked` counts the downloads. */
async function open(download: () => Promise<void> = async () => {}) {
  const client = { asked: 0, count: vi.fn().mockResolvedValue({}) }
  vi.doMock('@/lib/api-client', async () => {
    client.asked += 1
    await download()
    return { countPostView: client.count }
  })
  const { default: ViewCount } = await import('./ViewCount')
  const { LanguageProvider } = await import('@/lib/i18n/LanguageProvider')
  render(
    <LanguageProvider initialLang="zh">
      <ViewCount slug="a" views={1234} />
    </LanguageProvider>,
  )
  await pass(0)
  return client
}

beforeEach(() => {
  vi.resetModules()
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] })
  visibility = 'visible'
  vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility)
})

afterEach(() => {
  vi.doUnmock('@/lib/api-client')
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('停留后计一次阅读', () => {
  it('停留满 5 秒：到时才下载', async () => {
    const client = await open()
    await pass(4999)
    await settle()
    expect(client.asked).toBe(0)

    await pass(1)
    await settle()
    expect(client.count).toHaveBeenCalledExactlyOnceWith({ path: { slug: 'a' } })
  })

  it('停留满 5 秒：下载途中隐藏再显示、再过 60 秒，仍只一次', async () => {
    let release = () => {}
    const held = new Promise<void>((resolve) => (release = resolve))
    const client = await open(() => held)
    await pass(5000)
    await vi.waitFor(() => expect(client.asked).toBe(1))

    await turn('hidden')
    await turn('visible')
    await pass(60_000)
    expect(client.count).not.toHaveBeenCalled()

    release()
    await settle()
    expect(client.count).toHaveBeenCalledTimes(1)
    expect(client.asked).toBe(1)
  })

  it('停留满 5 秒 / 计数失败：客户端没下到，数字照旧、不重试', async () => {
    const unhandled: unknown[] = []
    const note = (reason: unknown) => unhandled.push(reason)
    process.on('unhandledRejection', note)
    try {
      const client = await open(async () => {
        throw new Error('offline')
      })
      await pass(5000)
      await settle()
      await turn('hidden')
      await turn('visible')
      await pass(60_000)
      await settle()
      // Node reports an unhandled rejection only after the microtasks have run out.
      await new Promise((resolve) => setImmediate(resolve))

      expect(client.asked).toBe(1)
      expect(client.count).not.toHaveBeenCalled()
      expect(screen.getByText('1,234')).toBeInTheDocument()
      expect(screen.getByText('阅读 1,234')).toBeInTheDocument()
      expect(unhandled).toEqual([])
    } finally {
      process.off('unhandledRejection', note)
    }
  })
})
