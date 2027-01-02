import { fireEvent, render, screen } from '@testing-library/react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { PostListItem } from '@/lib/api-client'
import PostList from './PostList'

const post = (coverImageUrl: string | null): PostListItem => ({
  slug: 'a',
  title: '第一篇',
  summary: '摘要',
  coverImageUrl,
  url: 'https://blog.curryxu.com/posts/a/',
  publishedAt: '2026-12-26T17:00:00Z',
  updatedAt: '2026-12-26T17:00:00Z',
  readingMinutes: 1,
  tags: [],
  views: null,
  likes: null,
  author: null,
  language: 'zh',
})

const COVER = 'https://blog.curryxu.com/media/0b8f6a52-thumb.jpg'

describe('列表里的小图', () => {
  it('有图时是一个不在链接里的装饰图，地址不带域名', () => {
    const { container } = render(<PostList posts={[post(COVER)]} />)

    const images = container.querySelectorAll('li img')
    expect(images).toHaveLength(1)
    const image = images[0]!
    expect(image).toHaveAttribute('alt', '')
    expect(image).toHaveAttribute('width', '360')
    expect(image).toHaveAttribute('height', '240')
    expect(image).toHaveAttribute('loading', 'lazy')
    expect(image.closest('a')).toBeNull()
    expect(screen.queryByRole('img')).toBeNull()
    // The markup as the server sends it: in the browser the attribute is resolved again.
    expect(renderToStaticMarkup(<PostList posts={[post(COVER)]} />)).toContain(
      'src="/media/0b8f6a52-thumb.jpg"',
    )
  })

  it('手机上没有小图：窄屏选的是写在网址里的空白图', () => {
    const { container } = render(<PostList posts={[post(COVER)]} />)

    const source = container.querySelector('picture > source:first-child')
    expect(source).toHaveAttribute('media', '(max-width: 639.98px)')
    const [type, data] = source!.getAttribute('srcset')!.split(',')
    expect(type).toBe('data:image/gif;base64')
    // A whole file, up to its last byte: a cut one counts as an image that failed to load.
    expect(atob(data!).endsWith(';')).toBe(true)
  })

  it.each([
    ['没有合格的', null, undefined],
    ['不放小图', COVER, false],
  ])('%s：没有图也没有框', (_, cover, withCovers) => {
    const { container } = render(<PostList posts={[post(cover)]} withCovers={withCovers} />)
    const plain = render(<PostList posts={[post(null)]} />).container

    expect(container.querySelector('img')).toBeNull()
    expect(container.innerHTML).toBe(plain.innerHTML)
  })

  it('打不开时藏掉图，框还在', () => {
    const { container } = render(<PostList posts={[post(COVER)]} />)
    const box = container.querySelector('img')!.closest('picture')!.parentElement!

    fireEvent.error(container.querySelector('img')!)

    expect(container.querySelector('img')).toBeNull()
    expect(box).toBeInTheDocument()
  })
})
