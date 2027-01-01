import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AdminPost } from '@/lib/api-client'
import Editor from './Editor'
import { renderIn } from './testLang'

const POST: AdminPost = {
  id: '00000000-0000-4000-8000-000000000001',
  title: '示例',
  summary: '一句话',
  slug: 'my-post',
  bodyMarkdown: '写好的',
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
}

vi.mock('@/lib/admin-api', () => ({
  createAdminApi: () => ({
    profile: async () => ({ ok: false, failure: { kind: 'profiles_off' } }),
    get: async () => ({ ok: true, data: POST }),
    me: async () => ({ ok: true, data: { isOwner: true, backupScope: null } }),
    images: async () => ({ ok: false }),
    tags: async () => ({ ok: true, data: { items: [] } }),
  }),
}))

/** Answers the request for the script: nothing happens until a test decides. */
const script = vi.hoisted(() => ({
  arrive: (() => {}) as (module: object) => void,
  fail: (() => {}) as (error: Error) => void,
}))

vi.mock(
  './Preview',
  () =>
    new Promise<object>((resolve, reject) => {
      script.arrive = resolve
      script.fail = reject
    }),
)

const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))
const settle = async () => {
  vi.useRealTimers()
  await act(() => new Promise((resolve) => setTimeout(resolve, 50)))
}

beforeEach(() => {
  vi.useFakeTimers()
  localStorage.clear()
  window.history.replaceState(null, '', `/write/edit?id=${POST.id}`)
})

afterEach(() => vi.useRealTimers())

// Before the case whose script arrives: an arrived module stays cached, and could not fail again.
describe('预览用作者的界面语言', () => {
  const shown = (text: string) => expect(screen.getByText(text)).toBeInTheDocument()
  const button = (name: string) => screen.getByRole('button', { name })

  it('预览用作者的界面语言 / 脚本迟到与加载失败：提示、重试与返回按钮跟着语言', async () => {
    const { switchTo } = renderIn('en', <Editor authUrl="https://curryxu.com" />)
    await pass(0)
    fireEvent.click(screen.getAllByRole('button', { name: 'Preview' })[0]!)
    await pass(1001)
    shown('Loading…')
    expect(button('Back to editing')).toBeInTheDocument()
    switchTo('zh')
    shown('正在读取')
    expect(button('返回编辑')).toBeInTheDocument()

    switchTo('en')
    script.fail(new Error('offline'))
    await settle()
    shown('Couldn’t load the preview')
    expect(button('Try again')).toBeInTheDocument()
    switchTo('zh')
    shown('预览加载失败')
    expect(button('重试')).toBeInTheDocument()

    switchTo('en')
    fireEvent.click(button('Try again'))
    await settle()
    script.fail(new Error('offline'))
    await settle()
    fireEvent.click(button('Back to editing'))
    expect(screen.getByRole('textbox', { name: 'Body (Markdown)' })).toHaveValue('写好的')
  })
})

describe('预览', () => {
  it('渲染脚本加载失败 / 超过 1 秒才显示「正在读取」；失败后可重试，输入内容不变', async () => {
    render(<Editor authUrl="https://curryxu.com" />)
    await pass(0)
    fireEvent.click(screen.getAllByRole('button', { name: '预览' })[0]!)
    await pass(1000)
    expect(screen.queryByText('正在读取')).toBeNull()
    await pass(1)
    expect(screen.getByText('正在读取')).toBeInTheDocument()

    script.fail(new Error('offline'))
    await settle()
    expect(screen.getByRole('status')).toHaveTextContent('预览加载失败')
    expect(screen.queryByText('正在读取')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '返回编辑' }))
    expect(screen.getByRole('textbox', { name: '正文（Markdown）' })).toHaveValue('写好的')

    fireEvent.click(screen.getAllByRole('button', { name: '预览' })[0]!)
    await settle()
    script.fail(new Error('offline'))
    await settle()
    fireEvent.click(screen.getByRole('button', { name: '重试' }))
    await settle()
    script.arrive({ default: () => <p>预览好了</p> })
    await settle()
    expect(screen.getByText('预览好了')).toBeInTheDocument()
    expect(screen.queryByText('预览加载失败')).toBeNull()
  })
})
