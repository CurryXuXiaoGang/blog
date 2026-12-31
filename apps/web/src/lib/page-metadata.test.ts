import { afterEach, describe, expect, it, vi } from 'vitest'
import { feedAlternates, pageMetadata, siteUrl, unindexed } from './page-metadata'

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
    expect(
      pageMetadata({ title: '标签 · curryxu', ogTitle: '标签', description: '简介', url }),
    ).toEqual({
      title: '标签 · curryxu',
      description: '简介',
      alternates: { canonical: url, types: feedAlternates() },
    })
  })

  it('规范地址与收录 / 不收录的页面：noindex 且没有 canonical', () => {
    expect(unindexed()).toEqual({ robots: { index: false } })
    expect(unindexed('标题')).toEqual({ title: '标题', robots: { index: false } })
  })
})
