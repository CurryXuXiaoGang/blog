import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { PostDetail } from '@/lib/api-client'
import { Article } from './index'

function post(overrides: Partial<PostDetail> = {}): PostDetail {
  return {
    slug: 'b',
    title: '乙',
    summary: '摘要',
    coverImageUrl: null,
    url: 'https://blog.curryxu.com/posts/b/',
    publishedAt: '2026-12-20T04:00:00Z',
    updatedAt: '2026-12-20T04:00:00Z',
    readingMinutes: 3,
    bodyMarkdown: '正文',
    previous: null,
    next: null,
    ...overrides,
  }
}

const renderArticle = async (overrides: Partial<PostDetail> = {}) =>
  render(await Article({ post: post(overrides) }))

const headings = (n: number) =>
  Array.from({ length: n }, (_, i) => `## 第 ${i + 1} 节\n\n内容`).join('\n\n')

describe('文章页内容', () => {
  it('文章页内容 / 发布后修改过：发布与更新日期、阅读时长、唯一的一级标题', async () => {
    const { container } = await renderArticle({
      updatedAt: '2026-12-28T04:00:00Z',
      bodyMarkdown: '# 甲\n\n正文',
    })

    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('乙')
    const header = container.querySelector('header')!
    expect(header.textContent).toContain('发布 2026-12-20')
    expect(header.textContent).toContain('更新 2026-12-28')
    expect(header.textContent).toContain('约 3 分钟读完')
  })

  it('文章页内容 / 当天内没有另一天的更新：上海时区同一天不显示「更新」', async () => {
    // 2026-12-19T17:00Z is already the 20th in Shanghai, the same day as the update.
    const { container } = await renderArticle({
      publishedAt: '2026-12-19T17:00:00Z',
      updatedAt: '2026-12-20T15:59:00Z',
    })

    const header = container.querySelector('header')!
    expect(header.textContent).toContain('发布 2026-12-20')
    expect(header.textContent).not.toContain('更新')
  })

  it('文章页内容 / 发布后修改过：UTC 同一天但上海已是次日时显示「更新」', async () => {
    const { container } = await renderArticle({ updatedAt: '2026-12-20T17:00:00Z' })

    expect(container.querySelector('header')!.textContent).toContain('更新 2026-12-21')
  })
})

describe('文章目录', () => {
  it('文章目录 / 宽屏与手机：二三级标题不少于 3 个时有两份目录，各项链接到标题', async () => {
    const { container } = await renderArticle({
      bodyMarkdown: '## 一\n\n### 二\n\n## 三',
    })

    const details = container.querySelector('details')!
    expect(details.open).toBe(false)
    expect(details.querySelector('summary')!.textContent).toBe('目录')
    const nav = screen.getByRole('navigation', { name: '目录' })
    for (const toc of [details, nav]) {
      const links = within(toc as HTMLElement).getAllByRole('link', { hidden: true })
      expect(links.map((a) => a.textContent)).toEqual(['一', '二', '三'])
      for (const a of links) {
        const id = decodeURIComponent(a.getAttribute('href')!.slice(1))
        expect(document.getElementById(id)?.textContent).toBe(a.textContent)
      }
    }
  })

  it('文章目录 / 标题不足：只有 2 个时没有目录', async () => {
    const { container } = await renderArticle({ bodyMarkdown: headings(2) })

    expect(container.querySelector('details')).toBeNull()
    expect(screen.queryByRole('navigation', { name: '目录' })).toBeNull()
    expect(screen.queryByText('目录')).toBeNull()
  })
})

describe('上一篇与下一篇', () => {
  it('上一篇与下一篇 / 中间一篇', async () => {
    await renderArticle({
      previous: { slug: 'a', title: '甲' },
      next: { slug: 'c', title: '丙' },
    })

    expect(screen.getByRole('link', { name: '甲' }).getAttribute('href')).toBe('/posts/a/')
    expect(screen.getByRole('link', { name: '丙' }).getAttribute('href')).toBe('/posts/c/')
    const nav = screen.getByRole('navigation', { name: '上一篇与下一篇' })
    expect(nav.textContent).toBe('上一篇：甲下一篇：丙')
  })

  it('上一篇与下一篇 / 最新一篇：两端显示文案且没有链接', async () => {
    await renderArticle()

    const nav = screen.getByRole('navigation', { name: '上一篇与下一篇' })
    expect(within(nav).getByText('没有更早的文章了')).toBeTruthy()
    expect(within(nav).getByText('没有更新的文章了')).toBeTruthy()
    expect(within(nav).queryByRole('link')).toBeNull()
  })
})
