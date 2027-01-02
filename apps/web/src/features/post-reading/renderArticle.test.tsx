import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { PostTag } from '@/features/post-listing'
import type { PostDetail } from '@/lib/api-client'
import { Article, articleShareImage } from './index'
import { renderMarkdown } from './renderMarkdown'

vi.mock('@/lib/api-client', () => ({ getAuthor: vi.fn() }))
vi.mock('next/navigation', () => ({ usePathname: () => '/posts/a/' }))
vi.mock('./renderMarkdown', async (importOriginal) => {
  const original = await importOriginal<typeof import('./renderMarkdown')>()
  return { ...original, renderMarkdown: vi.fn(original.renderMarkdown) }
})

// Outside a server render React's `cache` remembers nothing. This one does, by the arguments as
// React compares them, and `request.start()` is a new request.
const request = vi.hoisted(() => {
  let results: { fn: unknown; args: unknown[]; result: unknown }[] = []
  return {
    start: () => (results = []),
    cache:
      <A extends unknown[], R>(fn: (...args: A) => R) =>
      (...args: A): R => {
        const known = results.find(
          (each) =>
            each.fn === fn &&
            each.args.length === args.length &&
            each.args.every((arg, i) => Object.is(arg, args[i])),
        )
        if (known) return known.result as R
        const result = fn(...args)
        results.push({ fn, args, result })
        return result
      },
  }
})
vi.mock('react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react')>()),
  cache: request.cache,
}))

const BODY = '![示例](https://example.com/a.png)'
const post = (guest?: boolean) =>
  ({ title: '示例', bodyMarkdown: BODY, language: 'zh', author: null, guest }) as PostDetail

const shows = async (guest?: boolean) => {
  const html = renderToStaticMarkup(await Article({ Tag: PostTag, post: post(guest) }))
  return {
    image: html.includes('<img'),
    link: html.includes('<a href="https://example.com/a.png"'),
  }
}
const IMAGE = { image: true, link: false }
const LINK = { image: false, link: true }

beforeEach(() => {
  request.start()
  vi.mocked(renderMarkdown).mockClear()
})

describe('别人文章里的外部图片显示成链接 / 正文相同的两篇', () => {
  it('先打开站长的，再打开别人的', async () => {
    expect(await shows()).toEqual(IMAGE)
    expect(await shows(true)).toEqual(LINK)
  })

  it('先打开别人的，再打开站长的', async () => {
    expect(await shows(true)).toEqual(LINK)
    expect(await shows()).toEqual(IMAGE)
  })

  it.each([undefined, true])('一次请求每篇只渲染一次：guest 为 %s', async (guest) => {
    // As the page does: for the metadata, for the structured data, and for the body.
    await articleShareImage(post(guest))
    await articleShareImage(post(guest))
    await shows(guest)

    expect(renderMarkdown).toHaveBeenCalledOnce()
  })
})
