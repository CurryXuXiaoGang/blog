import { render, screen } from '@testing-library/react'
import { NextRequest } from 'next/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getPost } from '@/lib/api-client'
import { LanguageProvider } from '@/lib/i18n/LanguageProvider'
import { proxy } from '@/proxy'
import PostPage, { generateMetadata } from './page'

vi.mock('@/lib/api-client', () => ({ getPost: vi.fn() }))
vi.mock('next/navigation', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  usePathname: () => '/posts/a/',
}))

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

/** The lines the logger writes to stdout. */
function captureLog(): string[] {
  const logged: string[] = []
  vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
    logged.push(String(chunk))
    return true
  })
  return logged
}

function expectOneWarning(logged: string[], fields: object): void {
  expect(logged).toHaveLength(1)
  const { time, ...line } = JSON.parse(logged[0]!) as Record<string, unknown>
  expect(time).toEqual(expect.any(String))
  // Exactly these fields, so nothing else of the request or the answer can be in it.
  expect(line).toEqual({ level: 'warn', event: 'read-failed', ...fields })
  expect(logged[0]).not.toMatch(/secret/)
}

beforeEach(() => {
  vi.mocked(getPost).mockReset()
})

afterEach(() => vi.restoreAllMocks())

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

  it('英文界面的文字 / 读取失败：英文提示与「Try again」', async () => {
    apiAnswers(undefined)
    captureLog()
    render(<LanguageProvider initialLang="en">{await PostPage(props())}</LanguageProvider>)

    expect(screen.getByText('This can’t be loaded right now. Please try again later.')).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Try again' }).getAttribute('href')).toBe('/posts/a/')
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

describe('文章读取失败的日志', () => {
  const answer = (value: object) => vi.mocked(getPost).mockResolvedValue(value as never)

  it.each([
    [{ error: { detail: 'body-secret' }, response: new Response(null, { status: 500 }) }, 500],
    [{ error: new TypeError('message-secret') }, 'TypeError'],
  ])('文章读取失败 / 文章页读取失败时记一条 warn %#', async (value, reason) => {
    answer(value)
    const logged = captureLog()
    await generateMetadata(props({ from: 'query-secret' }))
    render(await PostPage(props({ from: 'query-secret' })))

    expectOneWarning(logged, { page: 'article', reason, slug: 'a' })
  })

  it('文章读取失败 / 没通过校验的 slug 不进日志', async () => {
    answer({ response: new Response(null, { status: 500 }) })
    const logged = captureLog()
    await PostPage({ ...props(), params: Promise.resolve({ slug: 'Secret_Slug' }) })

    expectOneWarning(logged, { page: 'article', reason: 500 })
  })

  it('文章读取失败 / 404 不记日志', async () => {
    answer({ response: new Response(null, { status: 404 }) })
    const logged = captureLog()
    await expect(PostPage(props())).rejects.toThrow()

    expect(logged).toEqual([])
  })
})
