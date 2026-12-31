import { act, render, screen } from '@testing-library/react'
import { cookies, headers } from 'next/headers'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { listMyFavorites } from '@/lib/api-client'
import { LanguageProvider } from '@/lib/i18n/LanguageProvider'
import MePage, { generateMetadata } from './page'

vi.mock('next/headers', () => ({ cookies: vi.fn(), headers: vi.fn() }))
vi.mock('@/lib/api-client', () => ({ listMyFavorites: vi.fn(), unfavoritePost: vi.fn() }))

const props = (page?: string) => ({ searchParams: Promise.resolve(page ? { page } : {}) })

beforeEach(() => {
  vi.mocked(cookies).mockResolvedValue({ get: () => undefined } as never)
  vi.mocked(headers).mockResolvedValue(new Headers({ 'accept-language': 'zh-CN' }) as never)
  vi.mocked(listMyFavorites)
    .mockReset()
    .mockResolvedValue({ error: {}, response: new Response(null, { status: 404 }) } as never)
})

describe('我的收藏列表', () => {
  it('页面不被搜索引擎收录', async () => {
    expect(await generateMetadata()).toEqual({
      title: '我的 · curryxu',
      robots: { index: false },
    })
  })

  it('开关关闭时页面仍有标题，标签标题跟着语言', async () => {
    render(<LanguageProvider initialLang="en">{await MePage(props())}</LanguageProvider>)
    await act(async () => {})

    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('My page')
    expect(document.title).toBe('My page · curryxu')
    expect(screen.queryByRole('heading', { level: 2 })).toBeNull()
  })

  it('地址里的页码交给列表；不是页码的是 404', async () => {
    render(await MePage(props('2')))
    await act(async () => {})
    expect(vi.mocked(listMyFavorites).mock.calls[0]![0]!.query).toEqual({ page: 2, page_size: 10 })

    await expect(MePage(props('x'))).rejects.toThrow('NEXT_HTTP_ERROR_FALLBACK;404')
  })
})
