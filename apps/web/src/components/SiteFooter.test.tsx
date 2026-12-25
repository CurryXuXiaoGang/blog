import { describe, it, expect } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import SiteFooter from './SiteFooter'

describe('SiteFooter', () => {
  it('页脚提供协议链接', () => {
    render(<SiteFooter />)
    const footer = within(screen.getByRole('contentinfo'))

    const terms = footer.getByRole('link', { name: '用户协议' })
    expect(terms).toHaveAttribute('href', 'https://curryxu.com/legal/terms')
    expect(terms).not.toHaveAttribute('target')

    const privacy = footer.getByRole('link', { name: '隐私政策' })
    expect(privacy).toHaveAttribute('href', 'https://curryxu.com/legal/privacy')
    expect(privacy).not.toHaveAttribute('target')
  })
})
