import { act, render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import Preview from './Preview'

const NOTE = '这是预览，只有你看得到。样子和发布后一样。'
const FIELDS = { title: '示例', summary: '一句话', slug: 'my-post', bodyMarkdown: '正文' }
const SAVED = { fields: FIELDS, publishedAt: null, readingMinutes: 3, unsaved: false }

async function show(over: Partial<Parameters<typeof Preview>[0]> = {}) {
  const view = render(<Preview {...SAVED} {...over} />)
  await act(async () => {})
  return {
    ...view,
    async update(next: Partial<Parameters<typeof Preview>[0]>) {
      view.rerender(<Preview {...SAVED} {...next} />)
      await act(async () => {})
    },
  }
}

const withBody = (bodyMarkdown: string) => ({ fields: { ...FIELDS, bodyMarkdown } })
const postBody = (container: HTMLElement) => container.querySelector('[data-post-body]')

describe('预览', () => {
  it('预览 / 标题、阅读时长、目录与正文，写明只有作者看得到', async () => {
    const { container } = await show(withBody('# 一\n\n## 二\n\n## 三\n\n正文'))

    expect(screen.getByText(NOTE)).toBeInTheDocument()
    expect(screen.getAllByRole('heading', { level: 1 }).map((h) => h.textContent)).toEqual(['示例'])
    expect(container.querySelector('header p')).toHaveTextContent(/^约 3 分钟读完$/)
    const toc = screen.getByRole('navigation', { name: '目录' })
    expect(within(toc).getAllByRole('link')).toHaveLength(3)
    expect(postBody(container)).toHaveTextContent(/^一 二 三 正文$/)
    expect(screen.queryByText('尚未保存')).toBeNull()
  })

  it('预览 / 已发布的文章：有发布日期，没有更新日期与上一篇下一篇', async () => {
    const { container } = await show({ publishedAt: '2026-12-20T04:00:00Z' })

    expect(container.querySelector('header p')).toHaveTextContent(
      /^发布 2026-12-20 · 约 3 分钟读完$/,
    )
    expect(screen.queryByRole('navigation')).toBeNull()
  })

  it('预览时保存失败 / 没有阅读时长时不显示时长，显示「尚未保存」', async () => {
    const { container } = await show({ readingMinutes: null, unsaved: true })

    expect(screen.getByRole('status')).toHaveTextContent('尚未保存')
    expect(container).not.toHaveTextContent('分钟读完')
    expect(postBody(container)).toHaveTextContent('正文')
  })

  it('预览 / 内容变了就跟着变', async () => {
    const { container, update } = await show()
    await update(withBody('改过的'))

    expect(postBody(container)).toHaveTextContent(/^改过的$/)
  })

  it('预览 / 链接在新标签页打开，页内锚点照常', async () => {
    await show(withBody('## 甲\n\n[外](https://example.com/) [内](/posts/a/) [锚](#甲)'))

    for (const name of ['外', '内']) {
      expect(screen.getByRole('link', { name })).toHaveAttribute('target', '_blank')
      expect(screen.getByRole('link', { name })).toHaveAttribute('rel', 'noopener')
    }
    expect(screen.getByRole('link', { name: '锚' })).not.toHaveAttribute('target')
  })

  it('预览 / 改过正文后链接仍按新内容处理', async () => {
    const { update } = await show(withBody('[链](https://example.com/)'))
    await update(withBody('## 甲\n\n[链](#甲)'))
    expect(screen.getByRole('link', { name: '链' })).not.toHaveAttribute('target')

    await update(withBody('[链](https://example.org/)'))
    expect(screen.getByRole('link', { name: '链' })).toHaveAttribute('target', '_blank')
  })
})
