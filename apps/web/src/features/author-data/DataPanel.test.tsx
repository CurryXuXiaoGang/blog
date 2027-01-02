import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { renderIn } from '@/features/post-authoring/testLang'
import type { AdminFailure } from '@/lib/admin-api'
import DataPanel from './DataPanel'

const api = { myData: vi.fn(), leave: vi.fn() }
vi.mock('@/lib/admin-api', () => ({ createAdminApi: () => api }))

const assign = vi.fn()

const status = (over: object = {}) => ({
  ok: true,
  data: {
    isOwner: false,
    retryAfterSeconds: 0,
    imagesAvailable: true,
    downloadSpent: false,
    stoppedAt: null,
    openWriting: true,
    ...over,
  },
})
const failed = (failure: AdminFailure) => ({ ok: false, failure })

const settle = () => act(async () => {})
async function press(name: string) {
  fireEvent.click(screen.getByRole('button', { name }))
  await settle()
}
async function show() {
  const view = render(<DataPanel authUrl="https://curryxu.com" />)
  await settle()
  return view
}
/** What the download button has to say. */
const said = () => within(screen.getByRole('region', { name: '下载我的内容' })).getByRole('status')
const radio = (name: string | RegExp) => screen.getByRole<HTMLInputElement>('radio', { name })
const agree = () => screen.getByRole('checkbox', { name: '我知道退出后不能撤销' })
const leaveButton = () => screen.getByRole('button', { name: '退出写作' })
const DELETE_ALL = '删除全部内容'
const KEEP = '保留已发布文章，署名改为已注销的作者'

beforeEach(() => {
  vi.resetAllMocks()
  vi.stubGlobal('location', { href: 'http://localhost/write/data', assign })
  api.myData.mockResolvedValue(status())
  api.leave.mockResolvedValue({ ok: true, data: undefined })
  localStorage.clear()
})

afterEach(() => vi.unstubAllGlobals())

describe('导出自己的内容', () => {
  it('导出自己的内容__说明内容与次数，能导出时打开下载地址', async () => {
    await show()
    expect(screen.getByText(/草稿.*图片.*公开资料/)).toBeInTheDocument()
    expect(screen.getByText(/每 24 小时最多导出 3 次/)).toBeInTheDocument()
    expect(assign).not.toHaveBeenCalled()

    await press('下载 ZIP')

    expect(api.myData).toHaveBeenCalledTimes(2)
    expect(assign).toHaveBeenCalledWith('/api/v1/admin/my-data/export')
    expect(said()).toHaveTextContent('已交给浏览器下载')
  })

  it.each([
    [86400, '24 小时后可以再导出'],
    [3601, '2 小时后可以再导出'],
    [3600, '1 小时后可以再导出'],
    [61, '2 分钟后可以再导出'],
    [1, '1 分钟后可以再导出'],
  ])('导出自己的内容__超过次数（还要 %i 秒）写明多久后', async (retryAfterSeconds, words) => {
    await show()
    api.myData.mockResolvedValue(status({ retryAfterSeconds }))

    await press('下载 ZIP')

    expect(said()).toHaveTextContent(words)
    expect(assign).not.toHaveBeenCalled()
  })

  it('导出自己的内容__图片存储故障可重试', async () => {
    await show()
    api.myData.mockResolvedValueOnce(status({ imagesAvailable: false }))

    await press('下载 ZIP')
    expect(said()).toHaveTextContent('图片存储暂时不可用')
    expect(assign).not.toHaveBeenCalled()

    await press('重试')
    expect(assign).toHaveBeenCalledTimes(1)
  })

  it('导出自己的内容__状态问不到时不打开下载地址', async () => {
    await show()
    api.myData.mockResolvedValue(failed({ kind: 'network' }))

    await press('下载 ZIP')

    expect(said()).toHaveTextContent('没有导出成功')
    expect(screen.getByRole('button', { name: '重试' })).toBeInTheDocument()
    expect(assign).not.toHaveBeenCalled()
  })

  it('导出自己的内容__登录过期时给登录入口', async () => {
    await show()
    api.myData.mockResolvedValue(failed({ kind: 'login_required' }))

    await press('下载 ZIP')

    expect(screen.getByRole('link', { name: '去登录' })).toBeInTheDocument()
    expect(assign).not.toHaveBeenCalled()
  })
})

describe('导出自己的内容__下载说明作者多一句', () => {
  it.each([
    {
      lang: 'zh' as const,
      region: '下载我的内容',
      note: '还有审核状态、提交时间和站长写的原因，没通过的笔名和简介，开始写作和停写的时间，以及同意的守则版本。',
    },
    {
      lang: 'en' as const,
      region: 'Download your content',
      note: 'It also holds review states, when you submitted and the site owner’s reasons, any pen name and bio not approved, when you started and were stopped from writing, and the version of the guidelines you agreed to.',
    },
  ])('导出自己的内容__作者有这一句，站长没有（$lang）', async ({ lang, region, note }) => {
    const page = <DataPanel authUrl="https://curryxu.com" />
    const download = () => within(screen.getByRole('region', { name: region }))
    const view = renderIn(lang, page)
    await settle()

    expect(download().getByText(note)).toBeInTheDocument()

    view.unmount()
    api.myData.mockResolvedValue(status({ isOwner: true }))
    renderIn(lang, page)
    await settle()

    expect(download().queryByText(note)).toBeNull()
  })
})

describe('下载提示与实际一致', () => {
  it.each([
    {
      lang: 'zh' as const,
      region: '下载我的内容',
      button: '下载 ZIP',
      limit:
        '每 24 小时最多导出 3 次；内容没变时，15 分钟内重新下载不另算（同一份最多请求 30 次）。',
      handed:
        '已交给浏览器下载。没下成可以再点：内容没变时，15 分钟内同一份最多请求 30 次，不另算次数',
    },
    {
      lang: 'en' as const,
      region: 'Download your content',
      button: 'Download ZIP',
      limit:
        'Up to 3 exports in 24 hours. Downloading the same content again within 15 min isn’t counted (up to 30 requests).',
      handed:
        'Sent to your browser. If it didn’t save, press again: for 15 min the same content isn’t counted again, up to 30 requests',
    },
  ])(
    '下载提示与实际一致__点下载之后写明已交给浏览器，可以再点（$lang）',
    async ({ lang, region, button, limit, handed }) => {
      renderIn(lang, <DataPanel authUrl="https://curryxu.com" />)
      await settle()
      expect(screen.getByText(limit)).toBeInTheDocument()

      await press(button)

      const note = within(screen.getByRole('region', { name: region })).getByRole('status')
      expect(note.textContent).toBe(handed)
      expect(screen.getByRole('button', { name: button })).toHaveAttribute('aria-disabled', 'false')

      await press(button)

      expect(assign).toHaveBeenCalledTimes(2)
      expect(note.textContent).toBe(handed)
    },
  )
})

describe('下载提示与实际一致__这一份的请求次数用完', () => {
  it.each([
    {
      lang: 'zh' as const,
      region: '下载我的内容',
      button: '下载 ZIP',
      why: '这一份导出已被请求 30 次，不能再下载；24 小时内的 3 次也用完了',
      when: '2 小时后可以再导出',
      failed: '没有导出成功',
      login: '去登录',
    },
    {
      lang: 'en' as const,
      region: 'Download your content',
      button: 'Download ZIP',
      why: 'This export has been requested 30 times and can’t be downloaded again, and all 3 exports for 24 hours are used',
      when: 'You can export again in 2 hr',
      failed: 'The export didn’t work',
      login: 'Sign in',
    },
  ])(
    '下载提示与实际一致__这一份的请求次数用完，打开时或点下载时都写明（$lang）',
    async ({ lang, region, button, why, when, failed }) => {
      const spent = status({ retryAfterSeconds: 7200, downloadSpent: true })
      const note = () => within(screen.getByRole('region', { name: region })).getByRole('status')
      const page = <DataPanel authUrl="https://curryxu.com" />
      const view = renderIn(lang, page)
      await settle()
      api.myData.mockResolvedValue(spent)

      await press(button)

      expect(note()).toHaveTextContent(why)
      expect(note()).toHaveTextContent(when)
      expect(note()).not.toHaveTextContent(failed)
      expect(assign).not.toHaveBeenCalled()

      view.unmount()
      renderIn(lang, page)
      await settle()

      expect(note()).toHaveTextContent(why)
      expect(note()).toHaveTextContent(when)
    },
  )
})

describe('退出写作', () => {
  it('退出写作__确认与取消：不勾选时按钮不可用并说明原因', async () => {
    await show()

    expect(leaveButton()).toBeDisabled()
    expect(leaveButton()).toHaveAccessibleDescription('勾选「我知道退出后不能撤销」后才能退出')
    fireEvent.click(leaveButton())
    expect(api.leave).not.toHaveBeenCalled()

    fireEvent.click(agree())
    expect(leaveButton()).toBeEnabled()
    fireEvent.click(agree())
    expect(leaveButton()).toBeDisabled()
    expect(screen.getByRole('link', { name: '回到文章列表' })).toHaveAttribute('href', '/write')
  })

  it('退出写作__默认删除全部，写明后果', async () => {
    await show()

    expect(radio(DELETE_ALL)).toBeChecked()
    expect(radio(KEEP)).not.toBeChecked()
    expect(radio(DELETE_ALL)).toHaveAccessibleDescription(/回收区.*30 天后.*不再分配给别人/)
    expect(radio(KEEP)).toHaveAccessibleDescription(/原文.*草稿/)
    fireEvent.click(agree())
    await press('退出写作')

    expect(api.leave).toHaveBeenCalledWith(false)
    expect(screen.getByRole('heading', { level: 2, name: '已退出写作' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '下载 ZIP' })).toBeNull()
  })

  it('退出写作__选保留已发布文章', async () => {
    await show()
    fireEvent.click(radio(KEEP))
    fireEvent.click(agree())
    await press('退出写作')

    expect(api.leave).toHaveBeenCalledWith(true)
  })

  it('退出写作__失败：内容不变，可重试', async () => {
    api.leave.mockResolvedValueOnce(failed({ kind: 'server', status: 500 }))
    await show()
    fireEvent.click(radio(KEEP))
    fireEvent.click(agree())
    await press('退出写作')

    expect(screen.getByRole('alert')).toHaveTextContent('没有退出成功')
    expect(radio(KEEP)).toBeChecked()

    await press('重试')
    expect(api.leave).toHaveBeenLastCalledWith(true)
    expect(screen.getByRole('heading', { level: 2, name: '已退出写作' })).toBeInTheDocument()
  })

  it.each([
    ['zh', '退出写作', '我知道退出后不能撤销', '重试', '操作太快，42 秒后再试'],
    [
      'en',
      'Stop writing here',
      'I understand this can’t be undone',
      'Try again',
      'Too many changes at once. Try again in 42 s',
    ],
  ] as const)(
    '退出写作__写请求太快时写明多久后再试，保留重试（%s）',
    async (lang, action, agreement, retry, words) => {
      api.leave.mockResolvedValueOnce(failed({ kind: 'too_fast', seconds: 42 }))
      renderIn(lang, <DataPanel authUrl="https://curryxu.com" />)
      await settle()
      fireEvent.click(screen.getByRole('checkbox', { name: agreement }))
      await press(action)

      const alert = screen.getByRole('alert')
      expect(alert).toHaveTextContent(words)
      expect(alert).not.toHaveTextContent(/没有退出成功|Leaving didn’t work/)

      await press(retry)
      expect(api.leave).toHaveBeenCalledTimes(2)
    },
  )

  it('退出写作__确认与取消：失败后取消勾选或改选，不能再凭「重试」退出', async () => {
    api.leave.mockResolvedValue(failed({ kind: 'server', status: 500 }))
    await show()
    fireEvent.click(agree())
    await press('退出写作')

    fireEvent.click(agree())
    expect(screen.queryByRole('button', { name: '重试' })).toBeNull()

    fireEvent.click(agree())
    await press('退出写作')
    fireEvent.click(radio(KEEP))
    expect(screen.queryByRole('button', { name: '重试' })).toBeNull()
  })

  it('退出写作__进行中不能再点', async () => {
    api.leave.mockReturnValue(new Promise(() => {}))
    await show()
    fireEvent.click(agree())
    await press('退出写作')

    expect(screen.getByRole('button', { name: '正在退出…' })).toHaveAttribute(
      'aria-disabled',
      'true',
    )
    expect(radio(KEEP)).toBeDisabled()
  })

  it('退出写作__本机备份保留', async () => {
    localStorage.setItem('cx-write:backup-abc:1:x', '{"title":"示例"}')
    await show()
    fireEvent.click(agree())
    await press('退出写作')

    expect(localStorage.getItem('cx-write:backup-abc:1:x')).toBe('{"title":"示例"}')
  })

  it('退出写作__站长只有导出区', async () => {
    api.myData.mockResolvedValue(status({ isOwner: true }))
    await show()

    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(/^导出$/)
    expect(screen.getByRole('button', { name: '下载 ZIP' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '退出写作' })).toBeNull()
    expect(screen.queryByRole('checkbox')).toBeNull()
    expect(screen.queryByRole('radio')).toBeNull()
  })

  it('退出写作__读不到身份时两个区都不显示，可重试', async () => {
    api.myData.mockResolvedValueOnce(failed({ kind: 'network' }))
    await show()
    expect(screen.queryByRole('button', { name: '下载 ZIP' })).toBeNull()
    expect(screen.queryByRole('button', { name: '退出写作' })).toBeNull()

    await press('重试')
    expect(screen.getByRole('button', { name: '退出写作' })).toBeInTheDocument()
  })

  it('退出写作__不是作者时只说明原因', async () => {
    api.myData.mockResolvedValue(failed({ kind: 'not_author' }))
    await show()

    expect(screen.getByText('这个账号没有写作权限')).toBeInTheDocument()
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('退出写作__两种语言', async () => {
    renderIn('en', <DataPanel authUrl="https://curryxu.com" />)
    await settle()

    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Export or leave')
    expect(screen.getByRole('button', { name: 'Download ZIP' })).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: 'Delete everything' })).toBeChecked()
    expect(
      screen.getByRole('radio', { name: 'Keep published posts, signed “Former author”' }),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('checkbox', { name: 'I understand this can’t be undone' }),
    ).toBeVisible()
    expect(screen.getByRole('button', { name: 'Stop writing here' })).toBeDisabled()
  })
})

describe('退出写作__保留已发布文章写明以后动不了', () => {
  it('退出写作__保留的文章一直公开，本人不能再改、下线或删除（中文）', async () => {
    await show()

    expect(radio(KEEP)).toHaveAccessibleDescription(
      /一直公开.*不能再修改、下线或删除.*重新成为作者/,
    )
  })

  it('退出写作__保留的文章一直公开，本人不能再改、下线或删除（英文）', async () => {
    renderIn('en', <DataPanel authUrl="https://curryxu.com" />)
    await settle()

    expect(screen.getByRole('radio', { name: /Keep published posts/ })).toHaveAccessibleDescription(
      /stay public.*never edit, unpublish or delete them again.*become an author again/,
    )
  })
})

describe('导出自己的内容__次数用完', () => {
  const downloadButton = () => screen.getByRole('button', { name: '下载 ZIP' })
  const usedUp = () => status({ retryAfterSeconds: 7200 })

  it('导出自己的内容__打开页面时就写明用完与多久后，按钮不可用并说明原因', async () => {
    api.myData.mockResolvedValue(usedUp())
    await show()

    expect(said()).toHaveTextContent('3 / 3')
    expect(said()).toHaveTextContent('2 小时后可以再导出')
    expect(downloadButton()).toHaveAttribute('aria-disabled', 'true')
    expect(downloadButton()).toHaveAccessibleDescription(/3 \/ 3.*2 小时后可以再导出/)
    await press('下载 ZIP')
    expect(api.myData).toHaveBeenCalledTimes(1)
    expect(assign).not.toHaveBeenCalled()
  })

  it('导出自己的内容__等待过期后重新查看即可导出，焦点落在下载按钮', async () => {
    api.myData.mockResolvedValueOnce(usedUp())
    await show()

    screen.getByRole('button', { name: '重新查看' }).focus()
    await press('重新查看')

    expect(said()).toBeEmptyDOMElement()
    expect(downloadButton()).toHaveAttribute('aria-disabled', 'false')
    expect(downloadButton()).not.toHaveAccessibleDescription()
    expect(document.activeElement).toBe(downloadButton())
    expect(assign).not.toHaveBeenCalled()
  })

  it('导出自己的内容__重新查看仍没到时间', async () => {
    api.myData.mockResolvedValue(usedUp())
    await show()

    await press('重新查看')

    expect(said()).toHaveTextContent('2 小时后可以再导出')
    expect(downloadButton()).toHaveAttribute('aria-disabled', 'true')
    expect(document.activeElement).toBe(downloadButton())
  })
})

describe('退出写作__键盘焦点不丢', () => {
  async function pressFocused(name: string) {
    screen.getByRole('button', { name }).focus()
    await press(name)
  }

  it('导出自己的内容__下载的「重试」消失后焦点在下载按钮', async () => {
    await show()
    api.myData.mockResolvedValueOnce(status({ imagesAvailable: false }))
    await press('下载 ZIP')

    await pressFocused('重试')

    expect(document.activeElement).toBe(screen.getByRole('button', { name: '下载 ZIP' }))
  })

  it('退出写作__提交中按钮仍可聚焦，「重试」消失后焦点在它上面', async () => {
    api.leave.mockResolvedValueOnce(failed({ kind: 'server', status: 500 }))
    await show()
    fireEvent.click(agree())
    await press('退出写作')
    api.leave.mockReturnValue(new Promise(() => {}))

    await pressFocused('重试')

    const sending = screen.getByRole('button', { name: '正在退出…' })
    expect(document.activeElement).toBe(sending)
    expect(sending).toBeEnabled()
    expect(sending).toHaveAttribute('aria-disabled', 'true')
    fireEvent.click(sending)
    expect(api.leave).toHaveBeenCalledTimes(2)
  })

  it('退出写作__在勾选框上回车提交，焦点不落在被停用的控件上', async () => {
    api.leave.mockReturnValue(new Promise(() => {}))
    await show()
    fireEvent.click(agree())
    agree().focus()

    fireEvent.submit(agree().closest('form')!)
    await settle()

    expect(document.activeElement).toBe(screen.getByRole('button', { name: '正在退出…' }))
  })
})

describe('退出写作__回应丢失', () => {
  async function leave() {
    await show()
    fireEvent.click(agree())
    api.leave.mockResolvedValue(failed({ kind: 'network' }))
  }

  it('退出写作__回应丢失但已退出：按已退出显示', async () => {
    await leave()
    api.myData.mockResolvedValue(failed({ kind: 'not_author' }))
    await press('退出写作')

    expect(screen.getByRole('heading', { level: 2, name: '已退出写作' })).toBeInTheDocument()
    expect(screen.queryByText('没有退出成功')).toBeNull()
  })

  it.each([
    ['仍是作者', status()],
    ['也问不到', failed({ kind: 'network' })],
  ])('退出写作__回应丢失、%s：显示没有退出成功', async (_, answer) => {
    await leave()
    api.myData.mockResolvedValue(answer)
    await press('退出写作')

    expect(api.myData).toHaveBeenCalledTimes(2)
    expect(screen.getByRole('alert')).toHaveTextContent('没有退出成功')
  })
})

describe('退出写作__结果不明之后', () => {
  const server = () => failed({ kind: 'server', status: 500 })
  const gone = () => failed({ kind: 'not_author' })
  const left = () => screen.queryByRole('heading', { level: 2, name: '已退出写作' })

  it('退出写作__服务器出错但已退出：问过之后按已退出显示', async () => {
    await show()
    api.leave.mockResolvedValue(server())
    api.myData.mockResolvedValue(gone())
    fireEvent.click(agree())
    await press('退出写作')

    expect(left()).toBeInTheDocument()
  })

  it.each([
    ['网络中断', failed({ kind: 'network' })],
    ['服务器出错', server()],
  ])('退出写作__%s后重试得到「不是作者」：按已退出显示', async (_, first) => {
    await show()
    api.leave.mockResolvedValueOnce(first).mockResolvedValue(gone())
    fireEvent.click(agree())
    await press('退出写作')
    expect(left()).toBeNull()

    await press('重试')

    expect(left()).toBeInTheDocument()
  })

  it.each([
    [
      'zh',
      '退出写作',
      '我知道退出后不能撤销',
      '重试',
      '上一次退出还在处理，请稍后再试',
      '已退出写作',
    ],
    [
      'en',
      'Stop writing here',
      'I understand this can’t be undone',
      'Try again',
      'Your last request to leave is still being processed. Try again shortly',
      'You have stopped writing here',
    ],
  ] as const)(
    '退出写作__上一次还在处理时照实说，再试时已退出就显示已退出（%s）',
    async (lang, action, agreement, retry, words, done) => {
      api.leave
        .mockResolvedValueOnce(failed({ kind: 'network' }))
        .mockResolvedValueOnce(failed({ kind: 'leave_busy' }))
        .mockResolvedValue(gone())
      renderIn(lang, <DataPanel authUrl="https://curryxu.com" />)
      await settle()
      fireEvent.click(screen.getByRole('checkbox', { name: agreement }))
      await press(action)
      await press(retry)

      const alert = screen.getByRole('alert')
      expect(alert).toHaveTextContent(words)
      expect(alert).not.toHaveTextContent(/没有退出成功|Leaving didn’t work/)

      await press(retry)
      expect(screen.getByRole('heading', { level: 2, name: done })).toBeInTheDocument()
    },
  )

  it('退出写作__没有结果不明时的「不是作者」不算退出成功', async () => {
    await show()
    api.leave.mockResolvedValue(gone())
    fireEvent.click(agree())
    await press('退出写作')

    expect(left()).toBeNull()
    expect(screen.getByRole('alert')).toHaveTextContent('这个账号没有写作权限')
  })
})

describe('导出自己的内容__重新查看失败后的重试', () => {
  async function checkFails(failure: AdminFailure) {
    api.myData.mockResolvedValueOnce(status({ retryAfterSeconds: 7200 }))
    await show()
    api.myData.mockResolvedValueOnce(failed(failure))
    await press('重新查看')
  }

  it('导出自己的内容__「重试」仍只是查看，不开始下载', async () => {
    await checkFails({ kind: 'network' })

    await press('重试')

    expect(api.myData).toHaveBeenCalledTimes(3)
    expect(assign).not.toHaveBeenCalled()
  })

  it('导出自己的内容__身份提示里的重试仍只是查看，不开始下载', async () => {
    await checkFails({ kind: 'auth_unavailable' })

    await press('重试')

    expect(api.myData).toHaveBeenCalledTimes(3)
    expect(assign).not.toHaveBeenCalled()
  })
})

describe('退出的回应丢了也认得出', () => {
  const GONE: AdminFailure[] = [
    { kind: 'not_started' },
    { kind: 'writing_stopped', stoppedAt: 1799129002, canLeave: false },
    { kind: 'mfa_required' },
    { kind: 'not_author' },
  ]

  async function leaveAnswered(first: AdminFailure) {
    api.leave.mockResolvedValueOnce(failed(first))
    await show()
    fireEvent.click(agree())
  }

  it.each(GONE)('已经退出的四种答复：再问得 $kind 即「已退出写作」', async (now) => {
    await leaveAnswered({ kind: 'network' })
    api.myData.mockResolvedValueOnce(failed(now))
    await press('退出写作')

    expect(screen.getByRole('heading', { level: 2, name: '已退出写作' })).toBeInTheDocument()
    expect(screen.queryByText('没有退出成功')).toBeNull()
  })

  it.each(GONE)('已经退出的四种答复：第二次点退出直接得 $kind 也算', async (direct) => {
    await leaveAnswered({ kind: 'server', status: 500 })
    await press('退出写作')
    api.leave.mockResolvedValueOnce(failed(direct))
    await press('重试')

    expect(screen.getByRole('heading', { level: 2, name: '已退出写作' })).toBeInTheDocument()
  })

  it.each([
    ['200', status()],
    ['401', failed({ kind: 'still_unauthenticated' })],
    ['需要登录', failed({ kind: 'login_required' })],
    ['网络中断', failed({ kind: 'network' })],
    ['500', failed({ kind: 'server', status: 500 })],
    ['写作关闭而仍是作者', failed({ kind: 'writing_paused' })],
  ])('没有退出成功：再问得 %s 不显示「已退出写作」', async (_name, now) => {
    await leaveAnswered({ kind: 'network' })
    api.myData.mockResolvedValueOnce(now)
    await press('退出写作')

    expect(screen.queryByRole('heading', { level: 2, name: '已退出写作' })).toBeNull()
    expect(screen.getByRole('alert')).toHaveTextContent('没有退出成功')
    expect(screen.getByRole('button', { name: '重试' })).toBeInTheDocument()
  })
})

describe('退出页写清楚后果', () => {
  const words = {
    zh: {
      open: '退出后，要重新点「开始写作」才能再写。需要留一份内容的话，请先下载。',
      closed:
        '写作现在暂时关闭。退出后，要等重新开放、再点「开始写作」才能再写。需要留一份内容的话，请先下载。',
      stopped:
        '你的写作已被站长停掉，退出后也不能重新开始。退出后我们会留下你的账号编号和停写时间，防止重新开始；恢复写作或注销账号时删除。需要留一份内容的话，请先下载。',
      accountId: /账号编号/,
      reading: '你的点赞、收藏和昵称不受影响，可以在「我的」页面导出或删除。',
      myPage: '我的',
      unread: '这一页读不出来',
      retry: '重试',
      download: '下载 ZIP',
      deleteAll: '删除全部内容',
      deleteHint:
        '文章马上不再公开，内容清空，等待审核和没通过的内容一起删除。图片移入回收区，30 天后删除。笔名和简介删除。用过的文章地址不再分配给别人；有文章公开过的，主页地址也不再分配给别人。',
      keep: '保留已发布文章，署名改为已注销的作者',
      keepHint:
        '保留的文章会一直公开，你以后不能再修改、下线或删除它们，即使重新成为作者也不行。保留的是原文，正文里写到的姓名等信息也会留着。草稿、已下线文章、等待审核和没通过的内容、还没更新到线上的修改和这些文章没用到的图片会删除：图片移入回收区，30 天后删除。笔名和简介删除。用过的文章地址不再分配给别人；有文章公开过的，主页地址也不再分配给别人。',
    },
    en: {
      open: 'After leaving, you need to choose “Start writing” again before you can write here. Download your content first if you want a copy.',
      closed:
        'Writing is paused for now. After leaving, you can write here again only once it reopens and you choose “Start writing” again. Download your content first if you want a copy.',
      stopped:
        'The site owner has stopped your writing, and leaving doesn’t let you start again. After you leave we keep your account ID and the time you were stopped, so that writing can’t be started again; both are deleted when your writing is restored or your account is deleted. Download your content first if you want a copy.',
      accountId: /account ID/,
      reading:
        'Your likes, favorites and nickname aren’t affected; you can export or delete them on “My page”.',
      myPage: 'My page',
      unread: 'This page can’t be loaded',
      retry: 'Try again',
      download: 'Download ZIP',
      deleteAll: 'Delete everything',
      deleteHint:
        'Your posts stop being public at once and their content is erased, along with anything waiting for review or not approved. Images go to a recycle area and are deleted after 30 days. Your pen name and bio are deleted. Post addresses you used are never given to anyone else; if any of your posts was ever public, neither is your page address.',
      keep: 'Keep published posts, signed “Former author”',
      keepHint:
        'Kept posts stay public. You can never edit, unpublish or delete them again, even if you become an author again. The text is kept as it is, including any name or other detail written in it. Drafts, unpublished posts, anything waiting for review or not approved, changes you haven’t published and images these posts don’t use are deleted; the images go to a recycle area for 30 days. Your pen name and bio are deleted. Post addresses you used are never given to anyone else; if any of your posts was ever public, neither is your page address.',
    },
  }
  const STOPPED = '2026-12-01T02:00:00Z'
  const states = [
    { state: '开放写作开着', over: {}, intro: 'open' },
    { state: '开放写作关着', over: { openWriting: false }, intro: 'closed' },
    { state: '被停写且开着', over: { stoppedAt: STOPPED }, intro: 'stopped' },
    { state: '被停写且关着', over: { stoppedAt: STOPPED, openWriting: false }, intro: 'stopped' },
  ] as const

  describe.each(['zh', 'en'] as const)('%s', (lang) => {
    const w = words[lang]
    async function shown(over: object) {
      api.myData.mockResolvedValue(status(over))
      renderIn(lang, <DataPanel authUrl="https://curryxu.com" />)
      await settle()
    }

    it.each(states)('退出页写清楚后果__$state', async ({ over, intro }) => {
      await shown(over)

      for (const key of ['open', 'closed', 'stopped'] as const) {
        expect(screen.queryAllByText(w[key])).toHaveLength(key === intro ? 1 : 0)
      }
      // only a stopped writer is told that the account ID stays
      expect(screen.queryAllByText(w.accountId)).toHaveLength(intro === 'stopped' ? 1 : 0)
      expect(document.body).not.toHaveTextContent(/不再是这个博客的作者|no longer an author/)
      // whatever the state, what they left as a reader stays, and where to take it away
      const myPage = screen.getByRole('link', { name: w.myPage })
      expect(myPage).toHaveAttribute('href', '/me')
      expect(myPage.closest('p')).toHaveTextContent(w.reading)
    })

    // an API from before these fields: nothing may be said of a stop or of the switch
    it('退出页写清楚后果__接口没给停写与开关时不下结论，可重试', async () => {
      const { isOwner, retryAfterSeconds, imagesAvailable, downloadSpent } = status().data
      const data = { isOwner, retryAfterSeconds, imagesAvailable, downloadSpent }
      api.myData.mockResolvedValueOnce({ ok: true, data })
      renderIn(lang, <DataPanel authUrl="https://curryxu.com" />)
      await settle()

      for (const key of ['open', 'closed', 'stopped'] as const) {
        expect(screen.queryByText(w[key])).toBeNull()
      }
      expect(screen.queryByRole('radio')).toBeNull()
      expect(screen.queryByRole('checkbox')).toBeNull()
      expect(screen.getByText(w.unread)).toBeInTheDocument()
      expect(screen.getByRole('button', { name: w.download })).toBeInTheDocument()

      await press(w.retry)

      expect(screen.getByText(w.open)).toBeInTheDocument()
      expect(screen.queryByText(w.unread)).toBeNull()
    })

    it('退出页写清楚后果__主页地址', async () => {
      await shown({})

      expect(screen.getByRole('radio', { name: w.deleteAll })).toHaveAccessibleDescription(
        w.deleteHint,
      )
      expect(screen.getByRole('radio', { name: w.keep })).toHaveAccessibleDescription(w.keepHint)
    })
  })
})

describe('直接打开下载地址被拒时回到页面', () => {
  const words = {
    zh: {
      region: '下载我的内容',
      button: '下载 ZIP',
      retry: '重试',
      busy: '同时下载的请求太多，几秒后可以再点',
      limit: '24 小时内的 3 次已经用完（3 / 3）',
      spent: '这一份导出已被请求 30 次，不能再下载；24 小时内的 3 次也用完了',
      hours: '23 小时后可以再导出',
      minutes: '2 分钟后可以再导出',
      failed: '没有导出成功',
      login: '去登录',
    },
    en: {
      region: 'Download your content',
      button: 'Download ZIP',
      retry: 'Try again',
      busy: 'Too many downloads at once. Press again in a few seconds',
      limit: 'All 3 exports for 24 hours are used (3 / 3)',
      spent:
        'This export has been requested 30 times and can’t be downloaded again, and all 3 exports for 24 hours are used',
      hours: 'You can export again in 23 hr',
      minutes: 'You can export again in 2 min',
      failed: 'The export didn’t work',
      login: 'Sign in',
    },
  }
  type Query = { refused?: string | string[] }
  async function back(lang: 'zh' | 'en', query: Query) {
    renderIn(lang, <DataPanel authUrl="https://curryxu.com" {...query} />)
    await settle()
    const region = screen.getByRole('region', { name: words[lang].region })
    return within(region).getByRole('status')
  }
  const button = (lang: 'zh' | 'en') => screen.getByRole('button', { name: words[lang].button })

  describe.each(['zh', 'en'] as const)('%s', (lang) => {
    const w = words[lang]

    it('直接打开下载地址被拒时回到页面__名额满时直接打开', async () => {
      const note = await back(lang, { refused: 'export_busy' })

      expect(note.textContent).toBe(w.busy)
      expect(button(lang)).toHaveAttribute('aria-disabled', 'false')
      await press(w.button)
      expect(assign).toHaveBeenCalledTimes(1)
    })

    it.each([
      ['export_limit', 82800, false, w.limit, w.hours],
      ['export_spent', 61, true, w.spent, w.minutes],
    ])(
      '直接打开下载地址被拒时回到页面__%s 写明原因和多久',
      async (refused, retryAfterSeconds, downloadSpent, why, when) => {
        api.myData.mockResolvedValue(status({ retryAfterSeconds, downloadSpent }))

        const note = await back(lang, { refused })

        expect(note).toHaveTextContent(why)
        expect(note).toHaveTextContent(when)
        expect(button(lang)).toHaveAttribute('aria-disabled', 'true')
      },
    )

    it.each(['export_limit', 'export_spent'])(
      '直接打开下载地址被拒时回到页面__%s 但现在能下载了：不说用完，按钮可用',
      async (refused) => {
        const note = await back(lang, { refused })

        expect(note.textContent).toBe('')
        expect(button(lang)).toHaveAttribute('aria-disabled', 'false')
        await press(w.button)
        expect(assign).toHaveBeenCalledTimes(1)
      },
    )

    it.each<[string, Query]>([
      ['别的拒绝', { refused: 'refused' }],
      ['不认识的代码', { refused: '<b>__proto__</b>' }],
      ['重复的参数', { refused: ['export_busy', 'x'] }],
    ])('直接打开下载地址被拒时回到页面__%s：只说没成功，可重试', async (_, query) => {
      const note = await back(lang, query)

      expect(note.textContent).toBe(w.failed + w.retry)
      await press(w.retry)
      expect(assign).toHaveBeenCalledTimes(1)
    })

    it('直接打开下载地址被拒时回到页面__登录过期时给登录入口', async () => {
      api.myData.mockResolvedValue(failed({ kind: 'login_required' }))

      renderIn(lang, <DataPanel authUrl="https://curryxu.com" refused="refused" />)
      await settle()

      expect(screen.getByRole('link', { name: w.login })).toBeInTheDocument()
      expect(screen.queryByText(w.failed)).toBeNull()
    })
  })

  it.each([
    ['zh', /停了你的写作/, '下载我的内容', '没有导出成功'],
    [
      'en',
      /The site owner stopped your writing on/,
      'Download your content',
      'The export didn’t work',
    ],
  ] as const)(
    '网址里看不出某个人的状态__停写后退出的人回到页面看到停写说明（%s）',
    async (lang, why, region, downloadFailed) => {
      api.myData.mockResolvedValue(
        failed({ kind: 'writing_stopped', stoppedAt: 1799129002, canLeave: false }),
      )

      renderIn(lang, <DataPanel authUrl="https://curryxu.com" refused="refused" />)
      await settle()

      expect(screen.getByText(why)).toBeInTheDocument()
      expect(screen.queryByRole('region', { name: region })).toBeNull()
      expect(screen.queryByText(downloadFailed)).toBeNull()
    },
  )

  it('直接打开下载地址被拒时回到页面__页面问到的等待时间优先于网址里的', async () => {
    api.myData.mockResolvedValue(status({ retryAfterSeconds: 7200 }))

    const note = await back('zh', { refused: 'export_busy' })

    expect(note).toHaveTextContent('2 小时后可以再导出')
    expect(note).not.toHaveTextContent('同时下载的请求太多')
  })
})

describe('退出页写清楚后果', () => {
  const states = [
    ['还能再写', {}],
    ['写作关着', { openWriting: false }],
    ['被停写', { stoppedAt: 1799129002 }],
  ] as const
  const sentences = {
    zh: {
      page: '我的',
      on: '你的点赞、收藏、关注和昵称不受影响，可以在「我的」页面导出或删除。别人对你的关注会删除。',
      off: '你的点赞、收藏和昵称不受影响，可以在「我的」页面导出或删除。',
      named: /关注/,
    },
    en: {
      page: 'My page',
      on: 'Your likes, favorites, follows and nickname aren’t affected; you can export or delete them on “My page”. Other people’s follows of you will be deleted.',
      off: 'Your likes, favorites and nickname aren’t affected; you can export or delete them on “My page”.',
      named: /follow/i,
    },
  }

  describe.each(states)('%s', (_, state) => {
    it.each(['zh', 'en'] as const)('退出页写清楚后果__关注开着时的一句话（%s）', async (lang) => {
      api.myData.mockResolvedValue(status(state))
      renderIn(lang, <DataPanel authUrl="https://curryxu.com" following />)
      await settle()

      const link = screen.getByRole('link', { name: sentences[lang].page })
      expect(link).toHaveAttribute('href', '/me')
      expect(link.closest('p')?.textContent).toBe(sentences[lang].on)
    })

    it.each([
      ['zh', false],
      ['zh', undefined],
      ['en', false],
      ['en', undefined],
    ] as const)(
      '退出页写清楚后果__关注关着或不知道时原文不变，不提关注（%s %s）',
      async (lang, following) => {
        api.myData.mockResolvedValue(status(state))
        const { container } = renderIn(
          lang,
          <DataPanel authUrl="https://curryxu.com" following={following} />,
        )
        await settle()

        const link = screen.getByRole('link', { name: sentences[lang].page })
        expect(link.closest('p')?.textContent).toBe(sentences[lang].off)
        expect(container.textContent).not.toMatch(sentences[lang].named)
      },
    )
  })
})
