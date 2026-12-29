import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import SiteHeader from './SiteHeader'

describe('SiteHeader', () => {
  it('站名链接指向 curryxu.com 主页，在当前标签页打开', () => {
    render(<SiteHeader />)
    const siteLink = screen.getByRole('link', { name: 'curryxu' })
    expect(siteLink).toHaveAttribute('href', 'https://curryxu.com/')
    expect(siteLink).not.toHaveAttribute('target')
  })

  it('导航链接的文字、地址与顺序同主页，没有「首页」', () => {
    render(<SiteHeader />)
    const nav = screen.getByRole('navigation', { name: '主导航' })
    const links = Array.from(nav.querySelectorAll('a'))
    expect(links.map((a) => [a.textContent, a.getAttribute('href')])).toEqual([
      ['博客', '/'],
      ['我的秘书', 'https://mysecretary.curryxu.com'],
      ['每日 AI 新闻', 'https://curryxu.com/news'],
      ['我的秘书用说话就能管日程的 AI 秘书', 'https://curryxu.com/download'],
      ['账号', 'https://curryxu.com/account'],
    ])
    for (const link of links) expect(link).not.toHaveAttribute('target')
    expect(screen.queryByRole('link', { name: '首页' })).toBeNull()
  })

  it('components/SiteHeader.tsx 不导入 @/features（arch.md §3）', () => {
    const src = readFileSync(join(import.meta.dirname, 'SiteHeader.tsx'), 'utf-8')
    expect(src).not.toContain('@/features')
  })
})
