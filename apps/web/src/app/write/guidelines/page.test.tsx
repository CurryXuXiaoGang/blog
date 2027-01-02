/**
 * Proves: open-writing / 作者守则页
 */
import { render, screen } from '@testing-library/react'
import { cookies, headers } from 'next/headers'
import { describe, expect, it, vi } from 'vitest'
import GuidelinesPage, { generateMetadata } from './page'

vi.mock('next/headers', () => ({ cookies: vi.fn(), headers: vi.fn() }))

function givenRequest(acceptLanguage: string) {
  vi.mocked(cookies).mockResolvedValue({ get: () => undefined } as never)
  vi.mocked(headers).mockResolvedValue({ get: () => acceptLanguage } as never)
}

describe('作者守则页', () => {
  it.each([
    ['zh-CN', '作者守则 · curryxu'],
    ['en-US', 'Author guidelines · curryxu'],
  ])('不被收录（%s）：浏览器标题与 robots', async (accept, title) => {
    givenRequest(accept)

    expect(await generateMetadata()).toEqual({ title, robots: { index: false, follow: false } })
  })

  it('打开：不用登录就画出一级标题与十条', () => {
    render(<GuidelinesPage />)

    expect(screen.getByRole('heading', { level: 1, name: '作者守则' })).toBeInTheDocument()
    expect(screen.getAllByRole('listitem')).toHaveLength(10)
  })
})
