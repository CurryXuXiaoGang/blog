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
  data: { isOwner: false, retryAfterSeconds: 0, imagesAvailable: true, ...over },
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
    expect(screen.getByText(/每 24 小时最多 3 次/)).toBeInTheDocument()
    expect(assign).not.toHaveBeenCalled()

    await press('下载 ZIP')

    expect(api.myData).toHaveBeenCalledTimes(2)
    expect(assign).toHaveBeenCalledWith('/api/v1/admin/my-data/export')
    expect(said()).toHaveTextContent('已开始下载')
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

    expect(screen.getByRole('button', { name: '正在退出…' })).toBeDisabled()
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
