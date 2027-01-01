/**
 * Proves that the site owner's pages did not change when writers got to submit for review: the
 * snapshots were recorded before that (add-post-review, 3.2 and 3.3).
 */
import { act, fireEvent, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AdminPost } from '@/lib/admin-api'
import type { Lang } from '@/lib/i18n/lang'
import { setBackupScope } from './backup'
import Editor from './Editor'
import PostTable from './PostTable'
import { renderIn } from './testLang'

const api = { get: vi.fn(), list: vi.fn(), me: vi.fn() }
const profile = async () => ({ ok: true, data: { handle: 'curry', name: 'curry', bio: '' } })
const images = async () => ({ ok: false })
const tags = async () => ({ ok: true, data: { items: ['示例标签'] } })
vi.mock('@/lib/admin-api', () => ({ createAdminApi: () => ({ ...api, profile, images, tags }) }))

const ID = '00000000-0000-4000-8000-000000000001'
const ONLINE = { publicSlug: 'my-post', publishedAt: '2026-12-20T00:00:00Z' }

function post(over: Partial<AdminPost> = {}): AdminPost {
  return {
    id: ID,
    title: '示例',
    summary: '一句话',
    slug: 'my-post',
    bodyMarkdown: '正文',
    tags: ['甲'],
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
  }
}

const POSTS = {
  草稿: post(),
  已发布: post({ ...ONLINE, status: 'published' }),
  '已发布，改过也换了地址': post({
    ...ONLINE,
    status: 'published',
    slug: 'moved',
    hasUnpublishedChanges: true,
  }),
  已下线: post({ ...ONLINE, status: 'unpublished' }),
}

/** React numbers its ids over the whole page: where one is made says nothing about what is shown. */
const page = (html: string) => html.replace(/_r_\w+_/g, 'ID').replace(/></g, '>\n<')

async function show(ui: React.ReactNode, lang: Lang) {
  const view = renderIn(lang, ui)
  await act(() => vi.advanceTimersByTimeAsync(0))
  return page(view.container.innerHTML)
}

function narrow() {
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  }))
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  )
}

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-12-27T14:00:00Z') })
  localStorage.clear()
  setBackupScope(null)
  api.me.mockResolvedValue({ ok: true, data: { isOwner: true, backupScope: null } })
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('站长的页面不变', () => {
  for (const [name, from] of Object.entries(POSTS)) {
    for (const lang of ['zh', 'en'] as const) {
      it(`按文章状态提供操作 / 站长的编辑页：${name}（${lang}）`, async () => {
        api.get.mockResolvedValue({ ok: true, data: from })
        window.history.replaceState(null, '', `/write/edit?id=${ID}`)

        expect(await show(<Editor authUrl="https://curryxu.com" />, lang)).toMatchSnapshot()
      })
    }

    it(`按文章状态提供操作 / 站长的编辑页：${name}，手机`, async () => {
      narrow()
      api.get.mockResolvedValue({ ok: true, data: from })
      window.history.replaceState(null, '', `/write/edit?id=${ID}`)

      expect(await show(<Editor authUrl="https://curryxu.com" />, 'zh')).toMatchSnapshot()
    })
  }

  it.each([
    ['草稿', '发布'],
    ['已发布，改过也换了地址', '更新'],
    ['已发布，改过也换了地址', '下线'],
    ['已发布，改过也换了地址', '放弃修改'],
  ] as const)('按文章状态提供操作 / 站长的确认框：%s，%s', async (name, button) => {
    api.get.mockResolvedValue({ ok: true, data: POSTS[name] })
    window.history.replaceState(null, '', `/write/edit?id=${ID}`)
    await show(<Editor authUrl="https://curryxu.com" />, 'zh')

    fireEvent.click(screen.getByRole('button', { name: button }))

    expect(page(screen.getByRole('dialog').outerHTML)).toMatchSnapshot()
  })

  it.each(['zh', 'en'] as const)('文章管理列表 / 站长的列表（%s）', async (lang) => {
    const items = Object.values(POSTS).map((each, n) => ({ ...each, id: `${n}` }))
    const data = { items, total: items.length, page: 1, pageSize: 10 }
    api.list.mockResolvedValue({ ok: true, data })
    window.history.replaceState(null, '', '/write')

    expect(await show(<PostTable authUrl="https://curryxu.com" />, lang)).toMatchSnapshot()
  })
})
