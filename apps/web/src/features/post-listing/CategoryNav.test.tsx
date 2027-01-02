import { act, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CATEGORIES } from '@/lib/categories'
import { LanguageProvider } from '@/lib/i18n/LanguageProvider'
import type { Lang } from '@/lib/i18n/lang'
import CategoryNav from './CategoryNav'
import { CategoryName } from './CategoryName'

const HREFS = [
  '/',
  ...CATEGORIES.map((name) => `/tags?${new URLSearchParams({ name })}`),
  '/tags',
  '/archive',
]

const inLang = (lang: Lang, node: React.ReactNode) =>
  render(<LanguageProvider initialLang={lang}>{node}</LanguageProvider>)

const links = (name: string) =>
  within(screen.getByRole('navigation', { name })).getAllByRole('link')

const currentOnes = () =>
  links('分类')
    .filter((link) => link.getAttribute('aria-current') === 'page')
    .map((link) => link.textContent)

/** jsdom lays nothing out: a row of 100px items, in a box of the given width. */
function layOut(boxWidth: number) {
  const row = () => [...document.querySelectorAll('li')]
  vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockImplementation(() => row().length * 100)
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(boxWidth)
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const index = row().indexOf(this.closest('li')!)
    return (index < 0 ? { left: 0, width: boxWidth } : { left: index * 100, width: 100 }) as DOMRect
  })
}

afterEach(() => {
  vi.restoreAllMocks()
  // jsdom has none of its own; one test stubs it.
  delete (Element.prototype as Partial<Element>).scrollIntoView
})

describe('分类导航', () => {
  it('中文界面依次是综合、九个分类、全部标签、归档', () => {
    inLang('zh', <CategoryNav current={null} />)
    expect(links('分类').map((link) => link.textContent)).toEqual([
      '综合',
      ...CATEGORIES,
      '全部标签',
      '归档',
    ])
    expect(links('分类').map((link) => link.getAttribute('href'))).toEqual(HREFS)
  })

  it('英文界面：名称与各项是英文，地址与中文界面相同', () => {
    inLang('en', <CategoryNav current={null} />)
    expect(links('Categories').map((link) => link.textContent)).toEqual([
      'All',
      'AI',
      'Software',
      'Hardware',
      'Embodied AI',
      'Developer tools',
      'Project management',
      'Careers',
      'Business',
      'Life',
      'All tags',
      'Archive',
    ])
    expect(links('Categories').map((link) => link.getAttribute('href'))).toEqual(HREFS)
  })

  it('中文界面：阅读量开着时第一项是「排行榜」，排在「综合」之前', () => {
    inLang('zh', <CategoryNav current={null} ranking />)
    expect(links('分类').map((link) => link.textContent)).toEqual([
      '排行榜',
      '综合',
      ...CATEGORIES,
      '全部标签',
      '归档',
    ])
    expect(links('分类').map((link) => link.getAttribute('href'))).toEqual(['/ranking', ...HREFS])
    expect(currentOnes()).toEqual(['综合'])
    const icon = links('分类')[0]!.querySelector('svg')
    expect(icon).toHaveAttribute('aria-hidden', 'true')
  })

  it('英文界面：阅读量开着时第一项是「Most read」', () => {
    inLang('en', <CategoryNav current={null} ranking />)
    const [first, second] = links('Categories')
    expect(first).toHaveTextContent(/^Most read$/)
    expect(first).toHaveAttribute('href', '/ranking')
    expect(second).toHaveTextContent(/^All$/)
  })

  it('中文界面：在排行榜上只有「排行榜」标为当前页', () => {
    inLang('zh', <CategoryNav current="ranking" ranking />)
    expect(currentOnes()).toEqual(['排行榜'])
  })

  it('阅读量关着：第一项是「综合」，没有「排行榜」', () => {
    inLang('zh', <CategoryNav current={null} />)
    expect(links('分类')[0]).toHaveTextContent(/^综合$/)
    expect(screen.queryByRole('link', { name: '排行榜' })).not.toBeInTheDocument()
  })

  it('英文界面：分类页标题里的名字是英文', () => {
    inLang('en', <CategoryName category="软件" />)
    expect(screen.getByText('Software')).toBeInTheDocument()
  })

  it('点分类再后退：只有当前分类标为当前页', () => {
    inLang('zh', <CategoryNav current="硬件" />)
    expect(currentOnes()).toEqual(['硬件'])
  })

  it('点分类再后退：首页只有「综合」标为当前页', () => {
    inLang('zh', <CategoryNav current={null} />)
    expect(currentOnes()).toEqual(['综合'])
  })

  it('图标不给读屏', () => {
    const { container } = inLang('zh', <CategoryNav current={null} />)
    const icons = [...container.querySelectorAll('svg')]
    expect(icons).toHaveLength(1 + CATEGORIES.length)
    for (const icon of icons) expect(icon).toHaveAttribute('aria-hidden', 'true')
  })

  it('还没有的功能不出现', () => {
    const { container } = inLang('zh', <CategoryNav current={null} />)
    expect(container).not.toHaveTextContent(/最热|喜欢/)
  })

  it('手机上当前项看得见：一排放不下时滚到当前项，不带动整页', () => {
    layOut(300)
    const scrollIntoView = vi.fn()
    Element.prototype.scrollIntoView = scrollIntoView
    inLang('zh', <CategoryNav current="商业" />)
    // 「商业」 is the ninth item: its middle, 850px, goes to the middle of the 300px box.
    expect(screen.getByRole('list').scrollLeft).toBe(700)
    expect(scrollIntoView).not.toHaveBeenCalled()
  })

  it('手机上当前项看得见：焦点移到没露全的一项时，这一排滚到它', () => {
    layOut(300)
    inLang('zh', <CategoryNav current={null} />)
    const row = screen.getByRole('list')
    // jsdom does not clamp what centring the first item wrote on opening.
    row.scrollLeft = 0
    // The second item is whole inside the 300px box: nothing moves.
    act(() => links('分类')[1]!.focus())
    expect(row.scrollLeft).toBe(0)
    // The fourth starts where the box ends: its middle, 350px, goes to the middle of the box.
    act(() => links('分类')[3]!.focus())
    expect(row.scrollLeft).toBe(200)
  })

  it('手机上当前项看得见：指针带来的焦点不移动这一排', () => {
    layOut(300)
    // jsdom takes every focus for a visible one.
    const matches = Element.prototype.matches
    vi.spyOn(Element.prototype, 'matches').mockImplementation(function (this: Element, selector) {
      return selector !== ':focus-visible' && matches.call(this, selector)
    })
    inLang('zh', <CategoryNav current={null} />)
    const row = screen.getByRole('list')
    row.scrollLeft = 0
    act(() => links('分类')[3]!.focus())
    expect(links('分类')[3]).toHaveFocus()
    expect(row.scrollLeft).toBe(0)
  })

  it('手机上当前项看得见：放得下时不滚', () => {
    layOut(2000)
    inLang('zh', <CategoryNav current="商业" />)
    expect(screen.getByRole('list').scrollLeft).toBe(0)
  })
})
