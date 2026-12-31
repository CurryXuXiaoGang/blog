import { describe, it, expect, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import { LanguageProvider } from '@/lib/i18n/LanguageProvider'
import SiteFooter from './SiteFooter'

vi.mock('next/navigation', () => ({ usePathname: () => '/' }))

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

    const links = footer.getAllByRole('link')
    expect(links.map((link) => [link.textContent, link.getAttribute('href')])).toEqual([
      ['用户协议', 'https://curryxu.com/legal/terms'],
      ['隐私政策', 'https://curryxu.com/legal/privacy'],
      ['订阅', '/subscribe'],
    ])
  })

  it('英文界面的文字 / 页脚', () => {
    render(
      <LanguageProvider initialLang="en">
        <SiteFooter />
      </LanguageProvider>,
    )
    const links = within(screen.getByRole('contentinfo')).getAllByRole('link')
    expect(links.map((link) => [link.textContent, link.getAttribute('href')])).toEqual([
      ['Terms of Service', 'https://curryxu.com/legal/terms'],
      ['Privacy Policy', 'https://curryxu.com/legal/privacy'],
      ['Subscribe', '/subscribe'],
    ])
  })
})
