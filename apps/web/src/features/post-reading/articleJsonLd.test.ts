import { describe, expect, it } from 'vitest'
import type { PostDetail } from '@/lib/api-client'
import { articleJsonLd, authorName } from './articleJsonLd'

const post = {
  title: '第一篇',
  summary: '这是摘要',
  language: 'zh',
  publishedAt: '2026-12-01T08:00:00Z',
  updatedAt: '2026-12-02T08:00:00Z',
} as PostDetail
const canonical = 'https://blog.curryxu.com/posts/hello/'
const image = { url: 'https://blog.curryxu.com/og-default.png', width: 1200, height: 630, alt: 'x' }

describe('文章结构化数据', () => {
  it('字段取值', () => {
    expect(JSON.parse(articleJsonLd(post, canonical, image))).toEqual({
      '@context': 'https://schema.org',
      '@type': 'BlogPosting',
      headline: '第一篇',
      description: '这是摘要',
      image: image.url,
      datePublished: '2026-12-01T08:00:00Z',
      dateModified: '2026-12-02T08:00:00Z',
      inLanguage: 'zh-CN',
      author: { '@type': 'Person', name: 'curry' },
      mainEntityOfPage: canonical,
    })
    expect(authorName(post)).toBe('curry')
  })

  it('匿名文章的署名 / 各处署名：结构化数据写「已注销的作者」，没有链接', () => {
    const author = { name: '已注销的作者', handle: null, departed: true }
    const json = articleJsonLd({ ...post, author }, canonical, image)

    expect(JSON.parse(json).author).toEqual({ '@type': 'Person', name: '已注销的作者' })
  })

  it('匿名文章的署名 / 各处署名：英文界面的结构化数据写 Former author，其他文章不变', () => {
    const departed = { name: '已注销的作者', handle: null, departed: true }
    const named = { name: '林一', handle: 'linyi', departed: false }
    const json = articleJsonLd({ ...post, author: departed }, canonical, image, 'en')

    expect(JSON.parse(json).author).toEqual({ '@type': 'Person', name: 'Former author' })
    expect(authorName({ ...post, author: named }, 'en')).toBe('curry')
  })

  it('字段取值：有资料的作者仍是 curry', () => {
    const author = { name: '林一', handle: 'linyi', departed: false }

    expect(authorName({ ...post, author })).toBe('curry')
  })

  it.each([
    ['en', 'en'],
    [undefined, 'zh-CN'],
    ['fr', 'zh-CN'],
  ])('字段取值：文章语言 %s', (language, inLanguage) => {
    const json = articleJsonLd({ ...post, language } as PostDetail, canonical, image)

    expect(JSON.parse(json)).toMatchObject({ inLanguage })
  })

  it('标题含标记字符：输出不含 <，解析后与原标题相同', () => {
    const title = '</script><b>x</b>'
    const json = articleJsonLd({ ...post, title }, canonical, image)

    expect(json).not.toContain('<')
    expect(JSON.parse(json)).toMatchObject({ headline: title })
  })
})
