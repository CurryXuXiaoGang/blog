import { Children, isValidElement, type ReactElement, type ReactNode } from 'react'
import { describe, expect, it } from 'vitest'
import RelatedPosts from './RelatedPosts'
import SearchResults from './SearchResults'

type Element = ReactElement<{ children?: ReactNode }>

const elements = (node: ReactNode): Element[] =>
  Children.toArray(node)
    .filter((child): child is Element => isValidElement(child))
    .flatMap((child) => [child, ...elements(child.props.children)])

/** What the line under a title is given: the page's inlined data carries it, empty slots too. */
const metaLine = (tree: ReactNode) =>
  elements(tree).find(
    (e) => e.type === 'p' && elements(e.props.children).some((child) => child.type === 'time'),
  )!.props.children

const post = {
  slug: 'a',
  title: '示例',
  publishedAt: '2026-12-10T17:00:00Z',
  language: 'zh' as const,
}
const hit = { ...post, title: [], snippet: [] }

describe('搜索结果与相关文章署名', () => {
  it('搜索结果与相关文章署名 / 开关关闭：相关文章的元信息行只有日期，不留空位', () => {
    expect(metaLine(RelatedPosts({ posts: [post] }))).toMatchObject({ type: 'time' })
  })

  it('搜索结果与相关文章署名 / 开关关闭：搜索结果的元信息行只有日期，不留空位', () => {
    const page = { items: [hit], total: 1, page: 1, pageSize: 20 }

    expect(metaLine(SearchResults({ page }))).toMatchObject({ type: 'time' })
  })
})
