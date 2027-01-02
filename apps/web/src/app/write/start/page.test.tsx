/**
 * Proves: open-writing / 开始写作
 */
import { cookies, headers } from 'next/headers'
import { describe, expect, it, vi } from 'vitest'
import { getOpenWriting } from '@/lib/api-client'
import StartPage, { generateMetadata } from './page'

vi.mock('next/headers', () => ({ cookies: vi.fn(), headers: vi.fn() }))
vi.mock('@/lib/api-client', () => ({ getOpenWriting: vi.fn() }))

describe('开始写作页', () => {
  it.each([
    ['zh-CN', '开始写作'],
    ['en-US', 'Start writing'],
  ])('浏览器标题与不被收录（%s）', async (accept, title) => {
    vi.mocked(cookies).mockResolvedValue({ get: () => undefined } as never)
    vi.mocked(headers).mockResolvedValue({ get: () => accept } as never)

    expect(await generateMetadata()).toEqual({ title, robots: { index: false, follow: false } })
  })

  it('打开：表单拿到现在的守则版本', async () => {
    vi.mocked(getOpenWriting).mockResolvedValue({
      data: { guidelinesVersion: '2027-01-01' },
    } as never)

    expect((await StartPage()).props).toMatchObject({ version: '2027-01-01' })
  })
})
