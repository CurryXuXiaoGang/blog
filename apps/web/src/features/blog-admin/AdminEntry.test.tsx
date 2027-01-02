/** Proves: post-authoring / 从写作页进后台 */
import { act, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { renderIn } from '@/features/post-authoring/testLang'
import AdminEntry from './AdminEntry'

const site = vi.fn()
vi.mock('@/lib/admin-api', () => ({ createAdminApi: () => ({ site }) }))

async function show(lang: 'zh' | 'en' = 'zh') {
  renderIn(lang, <AdminEntry authUrl="https://curryxu.com" />)
  await act(async () => {})
}

beforeEach(() => site.mockReset())

describe('从写作页进后台', () => {
  it.each([
    ['zh', '博客后台', '3 个待审核'],
    ['en', 'Blog admin', '3 waiting'],
  ] as const)('站长与别人 / 链接与数字（%s）', async (lang, name, count) => {
    site.mockResolvedValue({ ok: true, data: { pendingPosts: 3 } })
    await show(lang)

    const link = screen.getByRole('link', { name: new RegExp(name) })
    // 普通链接：整页载入，后台的响应头才生效
    expect(link).toHaveAttribute('href', '/write/admin')
    expect(link).toHaveTextContent(count)
  })

  it.each([
    ['zh', '3 个待审核'],
    ['en', '3 waiting'],
  ] as const)('文章加资料 / 数字是两者之和（%s）', async (lang, count) => {
    site.mockResolvedValue({ ok: true, data: { pendingPosts: 2, pendingProfiles: 1 } })
    await show(lang)
    expect(screen.getByRole('link')).toHaveTextContent(count)
  })

  it('从写作页进后台 / 为 0 时只显示链接', async () => {
    site.mockResolvedValue({ ok: true, data: { pendingPosts: 0 } })
    await show()
    expect(screen.getByRole('link')).toHaveTextContent(/^博客后台$/)
  })

  it('数字读不出来 / 仍有链接', async () => {
    site.mockResolvedValue({ ok: false, failure: { kind: 'network' } })
    await show()
    expect(screen.getByRole('link')).toHaveTextContent(/^博客后台$/)
  })
})
