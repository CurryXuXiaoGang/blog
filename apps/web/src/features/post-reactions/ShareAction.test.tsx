import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LanguageProvider } from '@/lib/i18n/LanguageProvider'
import ShareAction from './ShareAction'

const URL_OF_POST = 'https://blog.example.test/posts/a/'

const writeText = vi.fn<(text: string) => Promise<void>>()
const systemShare = vi.fn<(data: ShareData) => Promise<void>>()

/** What the device is: touch or not, and whether the browser can share by itself. */
function device({ coarse = false, canShare = false } = {}) {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: coarse && query === '(pointer: coarse)',
  }))
  vi.stubGlobal('navigator', {
    clipboard: { writeText },
    ...(canShare && { share: systemShare }),
  })
}

async function share(lang: 'zh' | 'en' = 'zh') {
  render(
    <LanguageProvider initialLang={lang}>
      <ShareAction url={URL_OF_POST} title="甲" icon={<svg />} />
    </LanguageProvider>,
  )
  const button = screen.getByRole('button', { name: lang === 'zh' ? '分享' : 'Share' })
  await act(async () => void fireEvent.click(button))
  return button
}

const status = () => screen.getByRole('status')

beforeEach(() => {
  writeText.mockReset().mockResolvedValue(undefined)
  systemShare.mockReset().mockResolvedValue(undefined)
  device()
})

afterEach(() => {
  // The choice of language is remembered in a cookie.
  for (const cookie of document.cookie.split('; ')) {
    document.cookie = `${cookie.split('=')[0]}=; Path=/; Max-Age=0`
  }
  vi.unstubAllGlobals()
})

describe('分享文章', () => {
  it('电脑上复制 / 剪贴板是规范地址，说「链接已复制」，焦点不动', async () => {
    const button = await share()

    expect(writeText).toHaveBeenCalledExactlyOnceWith(URL_OF_POST)
    expect(status()).toHaveTextContent('链接已复制')
    expect(screen.getByRole('button', { name: '关闭' })).not.toHaveFocus()
    expect(button).not.toHaveAttribute('aria-pressed')
    expect(button).toHaveAttribute('aria-disabled', 'false')
  })

  it('电脑上复制 / 浏览器有系统分享但不是触屏：仍是复制', async () => {
    device({ canShare: true })
    await share()

    expect(writeText).toHaveBeenCalledExactlyOnceWith(URL_OF_POST)
    expect(systemShare).not.toHaveBeenCalled()
  })

  it('电脑上复制 / 关掉提示后焦点回到「分享」，再点一次又提示', async () => {
    const button = await share()

    await act(async () => void fireEvent.click(screen.getByRole('button', { name: '关闭' })))
    expect(status()).toBeEmptyDOMElement()
    expect(button).toHaveFocus()

    await act(async () => void fireEvent.click(button))
    expect(status()).toHaveTextContent('链接已复制')
  })

  it('复制不了 / 「复制失败」与地址', async () => {
    writeText.mockRejectedValue(new DOMException('no', 'NotAllowedError'))
    await share()

    expect(status()).toHaveTextContent('复制失败')
    expect(screen.getByText(URL_OF_POST)).toBeVisible()
    expect(screen.queryByText('链接已复制')).toBeNull()
  })

  it('复制不了 / 浏览器没有剪贴板接口', async () => {
    vi.stubGlobal('navigator', {})
    await share()

    expect(status()).toHaveTextContent('复制失败')
    expect(screen.getByText(URL_OF_POST)).toBeVisible()
  })

  it('手机上分享 / 打开系统分享，不复制', async () => {
    device({ coarse: true, canShare: true })
    await share()

    expect(systemShare).toHaveBeenCalledExactlyOnceWith({ url: URL_OF_POST, title: '甲' })
    expect(writeText).not.toHaveBeenCalled()
    expect(status()).toBeEmptyDOMElement()
  })

  it('手机上取消 / 没有提示，也没有复制', async () => {
    device({ coarse: true, canShare: true })
    systemShare.mockRejectedValue(new DOMException('no', 'AbortError'))
    await share()

    expect(status()).toBeEmptyDOMElement()
    expect(writeText).not.toHaveBeenCalled()
  })

  it('手机上分享 / 系统分享失败：「复制失败」与地址', async () => {
    device({ coarse: true, canShare: true })
    systemShare.mockRejectedValue(new DOMException('no', 'NotAllowedError'))
    await share()

    expect(status()).toHaveTextContent('复制失败')
    expect(screen.getByText(URL_OF_POST)).toBeVisible()
    expect(writeText).not.toHaveBeenCalled()
  })

  it('手机上分享 / 触屏但浏览器没有系统分享：复制', async () => {
    device({ coarse: true })
    await share()

    expect(writeText).toHaveBeenCalledExactlyOnceWith(URL_OF_POST)
    expect(status()).toHaveTextContent('链接已复制')
  })

  it.each([
    ['复制成功', 'Link copied', () => {}],
    ['复制不了', 'Copying failed', () => writeText.mockRejectedValue(new Error('no'))],
  ])('英文界面 / %s：%s，没有中文', async (_, said, given) => {
    given()
    await share('en')

    expect(status()).toHaveTextContent(said)
    expect(screen.getByRole('button', { name: 'Close' })).toBeVisible()
    expect(document.body.innerHTML).not.toMatch(/[\u3000-\u303f\u4e00-\u9fff\uff00-\uffef]/)
  })
})
