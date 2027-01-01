import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PostDetail } from '@/lib/api-client'
import { articleJsonLd } from './articleJsonLd'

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
    const other = JSON.parse(articleJsonLd({ ...post, author: named }, canonical, image, 'en'))
    expect(other.author).toMatchObject({ name: '林一' })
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

describe('文章结构化数据：作者', () => {
  beforeEach(() => vi.stubEnv('PUBLIC_SITE_URL', undefined))
  afterEach(() => vi.unstubAllEnvs())

  const authorOf = (more: Partial<PostDetail>) =>
    JSON.parse(articleJsonLd({ ...post, ...more }, canonical, image)) as Record<string, unknown>

  it('字段取值：开关开启时是笔名与作者主页', () => {
    expect(
      authorOf({ author: { name: 'curry', handle: 'curry', departed: false } })['author'],
    ).toEqual({
      '@type': 'Person',
      name: 'curry',
      url: 'https://blog.curryxu.com/authors/curry/',
    })
  })

  it('笔名含标记字符：输出不含 <，解析后与笔名相同', () => {
    const name = `</script>&"'😀`
    const json = articleJsonLd(
      { ...post, author: { name, handle: 'linyi', departed: false } },
      canonical,
      image,
    )

    expect(json).not.toContain('<')
    expect(JSON.parse(json)).toMatchObject({ author: { name } })
  })

  it('归属账号没有资料：没有 author 字段，其余字段齐全', () => {
    const data = authorOf({ author: null, unsigned: true })

    expect(Object.keys(data)).toEqual([
      '@context',
      '@type',
      'headline',
      'description',
      'image',
      'datePublished',
      'dateModified',
      'inLanguage',
      'mainEntityOfPage',
    ])
  })

  it('开关关闭时别人的文章：没有 author 字段，也没有把 curry 写成作者', () => {
    const json = articleJsonLd(
      { ...post, author: null, guest: true, unsigned: true },
      canonical,
      image,
    )

    expect(JSON.parse(json)).not.toHaveProperty('author')
    expect(json).not.toContain('"curry"')
  })

  // the name wins whether or not the answer also says unsigned
  it.each([
    ['zh', true, '已注销的作者'],
    ['zh', false, '已注销的作者'],
    ['en', true, 'Former author'],
    ['en', false, 'Former author'],
  ] as const)('匿名文章的署名 / 各处署名：%s、unsigned=%s 时仍写署名', (lang, unsigned, name) => {
    const author = { name: '已注销的作者', handle: null, departed: true }
    const json = articleJsonLd({ ...post, author, unsigned }, canonical, image, lang)

    expect(JSON.parse(json).author).toEqual({ '@type': 'Person', name })
  })

  it.each([
    [null, '{"@type":"Person","name":"curry"}'],
    [
      { name: '站长笔名', handle: 'curry', departed: false },
      '{"@type":"Person","name":"站长笔名","url":"https://blog.curryxu.com/authors/curry/"}',
    ],
  ])('字段取值：站长文章的结构化数据逐字节不变（%#）', (author, written) => {
    expect(articleJsonLd({ ...post, author }, canonical, image)).toBe(
      '{"@context":"https://schema.org","@type":"BlogPosting","headline":"第一篇",' +
        '"description":"这是摘要","image":"https://blog.curryxu.com/og-default.png",' +
        '"datePublished":"2026-12-01T08:00:00Z","dateModified":"2026-12-02T08:00:00Z",' +
        `"inLanguage":"zh-CN","author":${written},"mainEntityOfPage":"${canonical}"}`,
    )
  })

  it('开关关闭：author 恰是名为 curry 的 Person', () => {
    expect(authorOf({ author: null })['author']).toEqual({ '@type': 'Person', name: 'curry' })
  })
})
