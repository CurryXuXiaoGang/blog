import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'

vi.mock('next/navigation', () => ({
  useSearchParams: vi.fn(),
}))

import { useSearchParams } from 'next/navigation'
import { AccountDeletedNotice } from './AccountDeletedNotice'

describe('AccountDeletedNotice', () => {
  it('成功提示会被读屏朗读', () => {
    vi.mocked(useSearchParams).mockReturnValue(
      new URLSearchParams('notice=account-deleted') as never,
    )
    render(<AccountDeletedNotice />)
    expect(screen.getByRole('alert')).toHaveTextContent(
      '账号已注销，「我的秘书」账号也已一并注销。',
    )
  })

  it('提示参数取其他值或没有路由上下文时不渲染', () => {
    // notice=other
    vi.mocked(useSearchParams).mockReturnValue(new URLSearchParams('notice=other') as never)
    const { unmount: unmount1 } = render(<AccountDeletedNotice />)
    expect(screen.queryByRole('alert')).toBeNull()
    unmount1()

    // empty params
    vi.mocked(useSearchParams).mockReturnValue(new URLSearchParams('') as never)
    const { unmount: unmount2 } = render(<AccountDeletedNotice />)
    expect(screen.queryByRole('alert')).toBeNull()
    unmount2()

    // useSearchParams() returns null
    vi.mocked(useSearchParams).mockReturnValue(null as never)
    render(<AccountDeletedNotice />)
    expect(screen.queryByRole('alert')).toBeNull()
  })
})
