import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PostDetail } from '@/lib/api-client'
import { renderMarkdown } from './index'
import { articleShareImage } from './renderArticle'
import { pickShareImage } from './shareImage'

const file = (size: string, ext = 'png') => `/media/${'a'.repeat(32)}-${size}.${ext}`
const image = (src: string, alt = '图') => ({ src, alt })

describe('分享图的选择', () => {
  it('取第一张合格的图：按正文顺序跳过外站、GIF、WebP、太小与竖图', async () => {
    const body = [
      'https://example.com' + file('1200x800', 'jpg'),
      file('1200x800', 'gif'),
      file('1200x800', 'webp'),
      file('400x300'),
      file('800x1200', 'jpg'),
      file('1200x800', 'jpg'),
    ]
      .map((src, i) => `![${i === 5 ? '示意图' : '别的'}](${src})`)
      .join('\n\n')

    const { shareImage } = await renderMarkdown(body)

    expect(shareImage).toEqual({
      path: file('1200x800', 'jpg'),
      width: 1200,
      height: 800,
      alt: '示意图',
    })
  })

  it('正文里手写的 <img> 也按顺序取，改写读取地址不影响结果', async () => {
    const { shareImage } = await renderMarkdown(
      `<img src="${file('900x600')}">\n\n![后](${file('1200x800')})`,
      { imageSrc: () => '/elsewhere' },
    )

    expect(shareImage).toEqual({ path: file('900x600'), width: 900, height: 600, alt: '' })
  })

  it.each(['600x315', '600x600'])('分享图的选择 / 边界尺寸与默认图：%s 选中', (size) => {
    const [width, height] = size.split('x').map(Number)

    expect(pickShareImage([image(file(size))])).toEqual({
      path: file(size),
      width,
      height,
      alt: '图',
    })
  })

  it.each(['599x315', '600x314', '600x601'])('分享图的选择 / 边界尺寸与默认图：%s 不选', (size) => {
    expect(pickShareImage([image(file(size))])).toBeNull()
  })

  it.each([
    `https://blog.curryxu.com${file('1200x800')}`,
    `//example.com${file('1200x800')}`,
    `${file('1200x800')}?w=1`,
  ])('绝对地址与带 ? 的地址不选：%s', (src) => {
    expect(pickShareImage([image(src)])).toBeNull()
  })
})

describe('分享图的选择：文章页用的那一张', () => {
  beforeEach(() => vi.stubEnv('PUBLIC_SITE_URL', undefined))
  afterEach(() => vi.unstubAllEnvs())

  const post = (bodyMarkdown: string) => ({ title: '第一篇', bodyMarkdown }) as PostDetail

  it('绝对地址；空 alt 用文章标题', async () => {
    expect(await articleShareImage(post(`![](${file('1200x800')})`))).toEqual({
      url: `https://blog.curryxu.com${file('1200x800')}`,
      width: 1200,
      height: 800,
      alt: '第一篇',
    })
  })

  it('分享图的选择 / 边界尺寸与默认图：没有合格的图时用默认图', async () => {
    expect(await articleShareImage(post(`![小](${file('599x315')})`))).toEqual({
      url: 'https://blog.curryxu.com/og-default.png',
      width: 1200,
      height: 630,
      alt: 'curryxu',
    })
  })
})
