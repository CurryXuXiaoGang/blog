import { describe, it, expect, vi } from 'vitest'
import { render } from '@testing-library/react'
import React from 'react'

// ── Mocks ─────────────────────────────────────────────────────────────────

vi.mock('next/navigation', () => ({
  usePathname: vi.fn(),
  useSearchParams: vi.fn(),
}))

import { usePathname, useSearchParams } from 'next/navigation'

describe('RetryLink', () => {
  it('渲染「重试」链接，href 等于当前路径（无查询串）', async () => {
    vi.mocked(usePathname).mockReturnValue('/legal/terms')
    vi.mocked(useSearchParams).mockReturnValue(new URLSearchParams('') as never)

    const { RetryLink } = await import('./RetryLink')
    const { getByText } = render(<RetryLink />)

    const link = getByText('重试')
    expect(link).toBeInTheDocument()
    expect(link).toHaveAttribute('href', '/legal/terms')
  })

  it('渲染「重试」链接，href 含查询串', async () => {
    vi.mocked(usePathname).mockReturnValue('/legal/terms')
    vi.mocked(useSearchParams).mockReturnValue(new URLSearchParams('ref=email') as never)

    const { RetryLink } = await import('./RetryLink')
    const { getByText } = render(<RetryLink />)

    const link = getByText('重试')
    expect(link).toHaveAttribute('href', '/legal/terms?ref=email')
  })
})
