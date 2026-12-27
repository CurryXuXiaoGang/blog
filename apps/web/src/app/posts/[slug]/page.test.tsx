import { render, screen } from '@testing-library/react'
import { NextRequest } from 'next/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getPost } from '@/lib/api-client'
import { proxy } from '@/proxy'
import PostPage, { generateMetadata } from './page'

vi.mock('@/lib/api-client', () => ({ getPost: vi.fn() }))

const props = (query: Record<string, string | string[]> = {}) => ({
  params: Promise.resolve({ slug: 'a' }),
  searchParams: Promise.resolve(query),
})

function apiAnswers(status: number | undefined, data?: object): void {
  vi.mocked(getPost).mockResolvedValue({
    data,
    response: status === undefined ? undefined : new Response(null, { status }),
  } as never)
}

beforeEach(() => {
  vi.mocked(getPost).mockReset()
})

describe('文章读取失败', () => {
  it.each([
    [{}, '/posts/a/'],
    [{ from: 'x' }, '/posts/a/?from=x'],
    [{ tag: ['1', '2'], q: '甲 &' }, '/posts/a/?tag=1&tag=2&q=%E7%94%B2+%26'],
  ])('文章读取失败 / 接口不可用：「重试」指向当前地址 %j', async (query, href) => {
    apiAnswers(undefined)
    render(await PostPage(props(query)))

    expect(screen.getByText('文章暂时读不出来，请稍后重试')).toBeTruthy()
    expect(screen.getByRole('link', { name: '重试' }).getAttribute('href')).toBe(href)
  })

  it('文章读取失败 / 地址检查通过后页面读取失败：有提示与「重试」，不被收录', async () => {
    const answer = (status: number, data?: object) =>
      ({ data, response: new Response(null, { status }) }) as never
    vi.mocked(getPost)
      .mockResolvedValueOnce(answer(200, { title: '乙' }))
      .mockResolvedValue(answer(500))

    const passed = await proxy(new NextRequest('http://blog.example.test/posts/a/'))
    expect(passed.headers.get('x-middleware-next')).toBe('1')

    expect((await generateMetadata(props())).robots).toMatchObject({ index: false })
    render(await PostPage(props()))
    expect(screen.getByText('文章暂时读不出来，请稍后重试')).toBeTruthy()
    expect(screen.getByRole('link', { name: '重试' }).getAttribute('href')).toBe('/posts/a/')
  })
})

describe('文章页内容', () => {
  it('文章页内容 / 浏览器标题含文章标题', async () => {
    apiAnswers(200, { title: '乙' })

    const metadata = await generateMetadata(props())
    expect(metadata.title).toContain('乙')
    expect(metadata.robots).toBeUndefined()
    expect(getPost).toHaveBeenCalledWith(
      expect.objectContaining({ path: { slug: 'a' }, redirect: 'manual', cache: 'no-store' }),
    )
  })

  it('文章页内容 / 读不到数据时沿用站点标题', async () => {
    apiAnswers(undefined)

    expect((await generateMetadata(props())).title).toBeUndefined()
  })
})
