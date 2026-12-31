import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  defaultShareImage,
  feedAlternates,
  pageMetadata,
  siteUrl,
  unindexed,
} from './page-metadata'

afterEach(() => vi.unstubAllEnvs())

describe('规范地址与收录', () => {
  it('规范地址与收录 / 站点地址：默认 https://blog.curryxu.com，请求时读 PUBLIC_SITE_URL', () => {
    vi.stubEnv('PUBLIC_SITE_URL', undefined)
    expect(siteUrl()).toBe('https://blog.curryxu.com')
    vi.stubEnv('PUBLIC_SITE_URL', 'http://localhost:3100')
    expect(siteUrl()).toBe('http://localhost:3100')
  })

  it('订阅发现与页脚链接 / 发现链接指向订阅源', () => {
    vi.stubEnv('PUBLIC_SITE_URL', undefined)
    expect(feedAlternates()).toEqual({
      'application/atom+xml': 'https://blog.curryxu.com/feed.xml',
    })
  })

  it('规范地址与收录 / 页面的元信息：标题、简介、canonical 与发现链接', () => {
    const url = 'https://blog.curryxu.com/tags'
    const result = pageMetadata({
      title: '标签 · curryxu',
      ogTitle: '标签',
      description: '简介',
      url,
      lang: 'zh',
    })

    expect(result).toEqual({
      title: '标签 · curryxu',
      description: '简介',
      alternates: { canonical: url, types: feedAlternates() },
      openGraph: {
        title: '标签',
        description: '简介',
        url,
        siteName: 'curryxu',
        locale: 'zh_CN',
        images: [defaultShareImage()],
        type: 'website',
      },
      twitter: { card: 'summary_large_image' },
    })
  })

  it('规范地址与收录 / 不收录的页面：noindex 且没有 canonical', () => {
    expect(unindexed()).toEqual({ robots: { index: false } })
    expect(unindexed('标题')).toEqual({ title: '标题', robots: { index: false } })
  })
})

describe('分享卡片字段', () => {
  const page = {
    title: '第一篇',
    ogTitle: '第一篇',
    description: '这是摘要',
    url: 'https://blog.curryxu.com/posts/hello/',
  }

  it('分享图的选择 / 默认图：站点地址下的 og-default.png，1200×630', () => {
    vi.stubEnv('PUBLIC_SITE_URL', undefined)
    expect(defaultShareImage()).toEqual({
      url: 'https://blog.curryxu.com/og-default.png',
      width: 1200,
      height: 630,
      alt: 'curryxu',
    })
  })

  it('分享卡片字段 / 中文文章：article 类型带发布与更新时间', () => {
    const article = {
      publishedTime: '2026-12-01T08:00:00Z',
      modifiedTime: '2026-12-02T08:00:00Z',
    }
    const result = pageMetadata({ ...page, lang: 'zh', article })

    expect(result.openGraph).toEqual({
      title: '第一篇',
      description: '这是摘要',
      url: page.url,
      siteName: 'curryxu',
      locale: 'zh_CN',
      images: [defaultShareImage()],
      type: 'article',
      ...article,
    })
    expect(result.twitter).toEqual({ card: 'summary_large_image' })
  })

  it('分享卡片字段 / 语言取值：不是文章的页面是 website，英文是 en_US', () => {
    const image = {
      url: 'https://blog.curryxu.com/media/a.png',
      width: 800,
      height: 600,
      alt: '图',
    }
    const result = pageMetadata({ ...page, lang: 'en', image })

    expect(result.openGraph).toEqual({
      title: '第一篇',
      description: '这是摘要',
      url: page.url,
      siteName: 'curryxu',
      locale: 'en_US',
      images: [image],
      type: 'website',
    })
  })
})
