/**
 * Proves: site-language / 语言按钮、英文界面的文字（页眉）、写作页面固定中文；
 * site-shell / 页眉导航入口与主页一致
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, describe, it, expect, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { usePathname } from 'next/navigation'
import type { Lang } from '@/lib/i18n/lang'
import { LanguageProvider } from '@/lib/i18n/LanguageProvider'
import SiteHeader from './SiteHeader'

vi.mock('next/navigation', () => ({ usePathname: vi.fn() }))

beforeEach(() => {
  vi.mocked(usePathname).mockReturnValue('/')
  document.cookie = 'blog_lang=; Path=/; Max-Age=0'
})

const renderIn = (lang: Lang) =>
  render(
    <LanguageProvider initialLang={lang}>
      <SiteHeader />
    </LanguageProvider>,
  )

const TEXT = {
  zh: {
    main: '主导航',
    menu: '菜单',
    download: '下载',
    links: ['博客', '我的秘书', '每日 AI 新闻', '我的秘书用说话就能管日程的 AI 秘书', '账号'],
    other: 'English',
    otherLang: 'en',
  },
  en: {
    main: 'Main',
    menu: 'Menu',
    download: 'Download',
    links: [
      'Blog',
      'mysecretary',
      'Daily AI News',
      'mysecretaryAn AI secretary that runs your schedule by conversation',
      'Account',
    ],
    other: '中文',
    otherLang: 'zh-CN',
  },
}

function expectHeaderIn(lang: Lang) {
  const text = TEXT[lang]
  const nav = screen.getByRole('navigation', { name: text.main })
  expect(Array.from(nav.querySelectorAll('a'), (a) => a.textContent)).toEqual(text.links)
  expect(screen.getByRole('button', { name: text.download })).toBeInTheDocument()

  const menu = screen.getByRole('button', { name: text.menu })
  const sheet = document.getElementById(menu.getAttribute('aria-controls')!)!
  expect(sheet).toHaveAttribute('aria-label', text.main)
  expect(sheet.querySelector('p')).toHaveTextContent(text.download)

  const language = screen.getByRole('button', { name: text.other })
  expect(language).toHaveAttribute('lang', text.otherLang)
  expect(language).toHaveAttribute('type', 'button')
  // Beside the navigation, not one of its entries: after the wide row, before the menu button.
  expect(nav.nextElementSibling).toBe(language)
  expect(language.nextElementSibling).toBe(menu)
}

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

  it.each(['zh', 'en'] as const)('%s 界面的页眉文字与语言按钮', (lang) => {
    renderIn(lang)
    expectHeaderIn(lang)
  })

  it('语言按钮 / 切到英文再切回，焦点留在按钮上', () => {
    renderIn('zh')
    const button = screen.getByRole('button', { name: 'English' })
    button.focus()

    fireEvent.click(button)
    expectHeaderIn('en')
    expect(button).toHaveFocus()

    fireEvent.click(button)
    expectHeaderIn('zh')
    expect(button).toHaveFocus()
  })

  it.each(['/write', '/write/edit'])('写作页面固定中文 / %s 没有语言按钮', (path) => {
    vi.mocked(usePathname).mockReturnValue(path)
    renderIn('en')
    expect(screen.getByRole('navigation', { name: '主导航' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /English|中文/ })).toBeNull()
  })

  it('components/SiteHeader.tsx 不导入 @/features（arch.md §3）', () => {
    const src = readFileSync(join(import.meta.dirname, 'SiteHeader.tsx'), 'utf-8')
    expect(src).not.toContain('@/features')
  })
})
