import { act, createEvent, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import SiteNav from './SiteNav'

let pathname = '/'
vi.mock('next/navigation', () => ({ usePathname: () => pathname }))

// jsdom cannot navigate: keep link clicks on this page.
const stay = (event: Event) => event.preventDefault()

beforeEach(() => {
  pathname = '/'
  document.addEventListener('click', stay)
})
afterEach(() => document.removeEventListener('click', stay))

const button = () => screen.getByRole('button', { name: '下载' })
const panelLink = () => screen.queryByRole('link', { name: /我的秘书.*AI 秘书/ })

function expectClosed() {
  expect(button()).toHaveAttribute('aria-expanded', 'false')
  expect(panelLink()).toBeNull()
}

async function renderOpen() {
  const user = userEvent.setup()
  const view = render(
    <>
      <SiteNav />
      <p>正文</p>
    </>,
  )
  await user.click(button())
  expect(button()).toHaveAttribute('aria-expanded', 'true')
  return { user, ...view }
}

describe('SiteNav「下载」下拉', () => {
  it('默认收起', () => {
    render(<SiteNav />)
    expectClosed()
  })

  it('点开后列出「我的秘书」与说明，再点收起', async () => {
    const { user } = await renderOpen()
    const link = panelLink()
    expect(link).toBeVisible()
    expect(link).toHaveAttribute('href', 'https://curryxu.com/download')
    expect(link).not.toHaveAttribute('target')
    expect(link).toHaveTextContent('我的秘书')
    expect(link).toHaveTextContent('用说话就能管日程的 AI 秘书')
    expect(document.getElementById(button().getAttribute('aria-controls')!)).toContainElement(link)

    await user.click(button())
    expectClosed()
  })

  it('按 Esc 收起，焦点回到按钮', async () => {
    const { user } = await renderOpen()
    await user.tab()
    expect(panelLink()).toHaveFocus()
    await user.keyboard('{Escape}')
    expectClosed()
    expect(button()).toHaveFocus()
  })

  it.each([
    ['pointerdown', fireEvent.pointerDown],
    ['focusin', fireEvent.focusIn],
  ])('面板外的 %s 收起，面板内的不收起', async (_name, fire) => {
    await renderOpen()
    fire(panelLink()!)
    expect(button()).toHaveAttribute('aria-expanded', 'true')
    fire(screen.getByText('正文'))
    expectClosed()
  })

  it('点面板里的链接后收起', async () => {
    const { user } = await renderOpen()
    await user.click(panelLink()!)
    expectClosed()
  })

  it('从后退缓存回来时收起', async () => {
    await renderOpen()
    act(() => {
      window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }))
    })
    expectClosed()
  })

  it('换页后收起', async () => {
    const { rerender } = await renderOpen()
    pathname = '/posts/a/'
    rerender(
      <>
        <SiteNav />
        <p>正文</p>
      </>,
    )
    expectClosed()
  })

  it('换页后焦点留在刚点过的「博客」上', () => {
    const { rerender } = render(<SiteNav />)
    const blog = screen.getByRole('link', { name: '博客' })
    blog.focus()
    pathname = '/posts/a/'
    rerender(<SiteNav />)
    expect(blog).toHaveFocus()
  })
})

const menuButton = () => screen.getByRole('button', { name: '菜单' })
const sheet = () => document.getElementById(menuButton().getAttribute('aria-controls')!)!

function expectMenuClosed() {
  expect(menuButton()).toHaveAttribute('aria-expanded', 'false')
  expect(sheet()).not.toBeVisible()
}

async function renderMenu() {
  const user = userEvent.setup()
  const view = render(
    <>
      <SiteNav />
      <p>正文</p>
    </>,
  )
  await user.click(menuButton())
  expect(menuButton()).toHaveAttribute('aria-expanded', 'true')
  return { user, ...view }
}

describe('SiteNav 手机菜单', () => {
  it('默认收起', () => {
    render(<SiteNav />)
    expectMenuClosed()
  })

  it('依次列出链接，「下载」单独分组且不带说明', async () => {
    await renderMenu()
    expect(sheet()).toHaveAccessibleName('主导航')
    const links = within(sheet()).getAllByRole('link')
    expect(links.map((link) => link.textContent)).toEqual([
      '博客',
      '我的秘书',
      '每日 AI 新闻',
      '账号',
      '我的秘书',
    ])
    expect(links.map((link) => link.getAttribute('href'))).toEqual([
      '/',
      'https://mysecretary.curryxu.com',
      'https://curryxu.com/news',
      'https://curryxu.com/account',
      'https://curryxu.com/download',
    ])
    const group = links[4].closest('ul')!
    expect(group).toHaveAccessibleName('下载')
    expect(group).not.toHaveTextContent('用说话就能管日程的 AI 秘书')
  })

  it('再点按钮收起', async () => {
    const { user } = await renderMenu()
    await user.click(menuButton())
    expectMenuClosed()
  })

  it('按 Esc 收起，焦点回到按钮', async () => {
    const { user } = await renderMenu()
    await user.tab()
    expect(within(sheet()).getByRole('link', { name: '博客' })).toHaveFocus()
    await user.keyboard('{Escape}')
    expectMenuClosed()
    expect(menuButton()).toHaveFocus()
  })

  it.each([
    ['pointerdown', fireEvent.pointerDown],
    ['focusin', fireEvent.focusIn],
  ])('菜单外的 %s 收起，菜单内的不收起', async (_name, fire) => {
    await renderMenu()
    fire(within(sheet()).getByRole('link', { name: '账号' }))
    expect(menuButton()).toHaveAttribute('aria-expanded', 'true')
    fire(screen.getByText('正文'))
    expectMenuClosed()
  })

  it.each([0, 1, 2, 3, 4])('点菜单里第 %i 个链接后收起', async (index) => {
    const { user } = await renderMenu()
    await user.click(within(sheet()).getAllByRole('link')[index])
    expectMenuClosed()
  })

  it('换页后收起', async () => {
    const { rerender } = await renderMenu()
    pathname = '/posts/a/'
    rerender(<SiteNav />)
    expectMenuClosed()
  })
})

describe('切换语言不影响稿子', () => {
  const languageButton = () => screen.getByRole('button', { name: 'English' })

  it('切换语言不影响稿子 / 语言按钮的 mousedown 被阻止默认行为', () => {
    render(<SiteNav />)
    const event = createEvent.mouseDown(languageButton())
    fireEvent(languageButton(), event)
    expect(event.defaultPrevented).toBe(true)
  })

  it('切换语言不影响稿子 / 点语言按钮，输入框不失焦', async () => {
    const user = userEvent.setup()
    render(
      <>
        <SiteNav />
        <input aria-label="稿子" />
      </>,
    )
    const input = screen.getByRole('textbox', { name: '稿子' })
    await user.click(input)
    await user.click(languageButton())
    expect(input).toHaveFocus()
  })
})
