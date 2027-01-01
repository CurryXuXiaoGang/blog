import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { LanguageProvider } from '@/lib/i18n/LanguageProvider'
import * as feature from './index'

const { RelatedPosts } = feature

const posts = ['a', 'b', 'c'].map((slug) => ({
  slug,
  title: `示例 ${slug}`,
  publishedAt: '2026-12-10T17:00:00Z',
  language: 'zh' as const,
}))

describe('相关文章', () => {
  it('相关文章 / 相似的排在前面：按接口的顺序列出标题链接与发布日期', () => {
    render(<RelatedPosts posts={posts} />)

    const section = screen.getByRole('region', { name: '相关文章' })
    expect(within(section).getByRole('heading', { level: 2 })).toHaveTextContent('相关文章')
    const items = within(section).getAllByRole('listitem')
    expect(items.map((item) => within(item).getByRole('link').getAttribute('href'))).toEqual([
      '/posts/a/',
      '/posts/b/',
      '/posts/c/',
    ])
    expect(within(items[0]!).getByRole('link', { name: '示例 a' })).toHaveAttribute('lang', 'zh-CN')
    expect(items[0]).toHaveTextContent('2026-12-11')
  })

  it('搜索界面的语言与可访问性 / 中英结果混排：相关文章各按自己的语言标注', () => {
    render(<RelatedPosts posts={[{ ...posts[0]!, language: 'en' }, posts[1]!]} />)

    expect(screen.getByRole('link', { name: '示例 a' })).toHaveAttribute('lang', 'en')
    expect(screen.getByRole('link', { name: '示例 b' })).toHaveAttribute('lang', 'zh-CN')
  })

  it('内容保持原文并标明语言 / 旧后端的回应没有语言：相关文章标 zh-CN', () => {
    render(<RelatedPosts posts={[{ ...posts[0]!, language: undefined } as never]} />)

    expect(screen.getByRole('link', { name: '示例 a' })).toHaveAttribute('lang', 'zh-CN')
  })

  it('相关文章 / 没有共同内容：什么都不显示', () => {
    const { container } = render(<RelatedPosts posts={[]} />)

    expect(container).toBeEmptyDOMElement()
  })

  it('搜索界面的语言与可访问性 / 英文界面：标题是「Related posts」', () => {
    render(
      <LanguageProvider initialLang="en">
        <RelatedPosts posts={posts} />
      </LanguageProvider>,
    )

    expect(screen.getByRole('heading', { level: 2, name: 'Related posts' })).toBeInTheDocument()
  })

  it('文章页脚本体积：入口不带出只在搜索页用的客户端表单', () => {
    expect(Object.keys(feature)).not.toContain('SearchForm')
  })

  it('搜索结果与相关文章署名 / 相关文章带笔名：链到作者主页，不在标着语言的元素里，排在日期前', () => {
    render(
      <RelatedPosts
        posts={[{ ...posts[0]!, author: { name: '林一', handle: 'linyi', departed: false } }]}
      />,
    )

    const author = screen.getByRole('link', { name: '林一' })
    expect(author).toHaveAttribute('href', '/authors/linyi/')
    expect(author.closest('li[lang], li [lang]')).toBeNull()
    expect(author).toHaveClass('author-target')
    expect(author.parentElement).toHaveTextContent('林一 · 2026-12-11')
  })

  it.each([undefined, null])(
    '搜索结果与相关文章署名 / 归属账号没有资料、开关关闭：author 是 %s 时不多任何链接与文字',
    (author) => {
      render(<RelatedPosts posts={[{ ...posts[0]!, author }]} />)

      const item = screen.getByRole('listitem')
      expect(within(item).getAllByRole('link')).toHaveLength(1)
      expect(item.textContent).toBe('示例 a2026-12-11')
      expect(item.querySelector('p')!.getAttributeNames()).toEqual(['class'])
    },
  )

  it.each([
    ['zh', '已注销的作者'],
    ['en', 'Former author'],
  ] as const)('匿名文章的署名 / 相关文章（%s）：写署名，不链接作者主页', (lang, shown) => {
    const author = { name: '已注销的作者', handle: null, departed: true }
    render(
      <LanguageProvider initialLang={lang}>
        <RelatedPosts posts={[{ ...posts[0]!, author }]} />
      </LanguageProvider>,
    )

    const item = screen.getByRole('listitem')
    expect(within(item).getAllByRole('link')).toHaveLength(1)
    expect(item.querySelector('p')).toHaveTextContent(`${shown} · 2026-12-11`)
  })
})
