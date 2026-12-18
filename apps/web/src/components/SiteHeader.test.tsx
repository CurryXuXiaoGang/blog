import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import SiteHeader from './SiteHeader'

describe('SiteHeader', () => {
  it('SiteHeader：带名称的 nav、站名链接与首页链接', () => {
    render(<SiteHeader />)

    // nav with aria-label
    const nav = screen.getByRole('navigation', { name: '主导航' })
    expect(nav).toBeInTheDocument()

    // Site name link (outside nav, points to /)
    const links = screen.getAllByRole('link')
    const siteLink = links.find((l) => l.textContent === 'curryxu')
    expect(siteLink).toBeDefined()
    expect(siteLink).toHaveAttribute('href', '/')

    // 首页 link inside nav
    const homeLink = screen.getByRole('link', { name: '首页' })
    expect(homeLink).toHaveAttribute('href', '/')
    expect(nav).toContainElement(homeLink)
  })
})
