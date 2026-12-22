import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'

vi.mock('next/navigation', () => ({
  useSearchParams: vi.fn(() => new URLSearchParams('')),
}))

import HomePage from './page'

describe('首页', () => {
  it('首页：只有一个 h1', () => {
    render(<HomePage />)
    const headings = screen.getAllByRole('heading', { level: 1 })
    expect(headings).toHaveLength(1)
    expect(headings[0]).toHaveTextContent('curryxu')
  })

  it('首页：没有 notice 参数时不渲染 alert', () => {
    render(<HomePage />)
    expect(screen.queryByRole('alert')).toBeNull()
  })
})
