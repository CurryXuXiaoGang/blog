import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getPost } from '@/lib/api-client'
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
})

describe('文章页内容', () => {
  it('文章页内容 / 浏览器标题含文章标题', async () => {
    apiAnswers(200, { title: '乙' })

    expect((await generateMetadata(props())).title).toContain('乙')
    expect(getPost).toHaveBeenCalledWith(
      expect.objectContaining({ path: { slug: 'a' }, redirect: 'manual', cache: 'no-store' }),
    )
  })

  it('文章页内容 / 读不到数据时沿用站点标题', async () => {
    apiAnswers(undefined)

    expect((await generateMetadata(props())).title).toBeUndefined()
  })
})
