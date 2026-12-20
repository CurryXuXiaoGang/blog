import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import SiteHeader, { navLinkClassName } from './SiteHeader'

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

  it('账号入口与账号页 / SiteHeader 传入子元素时渲染在主导航里「首页」之后', () => {
    render(
      <SiteHeader>
        <a href="/account" className="child-link">
          账号
        </a>
      </SiteHeader>,
    )
    const nav = screen.getByRole('navigation', { name: '主导航' })
    const links = nav.querySelectorAll('a')
    // 首页 at index 0, 账号 at index 1
    expect(links[0]).toHaveAttribute('href', '/')
    expect(links[1]).toHaveAttribute('href', '/account')
  })

  it('账号入口与账号页 / 不传子元素时与原来一致', () => {
    render(<SiteHeader />)
    const nav = screen.getByRole('navigation', { name: '主导航' })
    const links = nav.querySelectorAll('a')
    expect(links).toHaveLength(1)
    expect(links[0]).toHaveAttribute('href', '/')
  })

  it('账号入口与账号页 / 导出 navLinkClassName', () => {
    expect(typeof navLinkClassName).toBe('string')
    expect(navLinkClassName.length).toBeGreaterThan(0)
  })

  it('账号入口与账号页 / components/SiteHeader.tsx 不导入 @/features（arch.md §3）', () => {
    const src = readFileSync(join(import.meta.dirname, 'SiteHeader.tsx'), 'utf-8')
    expect(src).not.toContain('@/features')
  })
})
