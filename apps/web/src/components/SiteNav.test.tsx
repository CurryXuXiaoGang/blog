import { act, fireEvent, render, screen } from '@testing-library/react'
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
})
