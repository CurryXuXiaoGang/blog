import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { LanguageProvider } from '@/lib/i18n/LanguageProvider'
import ItemStats from './ItemStats'

function show(views?: number | null, likes?: number | null, lang: 'zh' | 'en' = 'zh') {
  return render(
    <LanguageProvider initialLang={lang}>
      <ItemStats views={views} likes={likes} />
    </LanguageProvider>,
  ).container
}

describe('列表每项的内容', () => {
  it('中文：可见短写法，读屏读完整数字', () => {
    const container = show(1204, 46)

    expect(screen.getByText('1.2k')).toHaveAttribute('aria-hidden', 'true')
    expect(screen.getByText('46')).toHaveAttribute('aria-hidden', 'true')
    expect(screen.getByText('阅读 1,204')).not.toHaveAttribute('aria-hidden')
    expect(screen.getByText('点赞 46')).not.toHaveAttribute('aria-hidden')
    const icons = container.querySelectorAll('svg')
    expect(icons).toHaveLength(2)
    icons.forEach((icon) => expect(icon).toHaveAttribute('aria-hidden', 'true'))
  })

  it.each([
    [1204, 46, '1,204 views', '46 likes'],
    [1, 1, '1 view', '1 like'],
    [0, 0, '0 views', '0 likes'],
  ])('英文界面 %i %i', (views, likes, viewsText, likesText) => {
    show(views, likes, 'en')

    expect(screen.getByText(viewsText)).toBeInTheDocument()
    expect(screen.getByText(likesText)).toBeInTheDocument()
  })

  it.each([
    ['null', null],
    ['undefined', undefined],
  ])('都关着 %s：什么都不渲染', (_, off) => {
    expect(show(off, off)).toBeEmptyDOMElement()
  })

  it.each([
    ['阅读量', null, 46, '点赞 46'],
    ['点赞', 1204, null, '阅读 1,204'],
  ])('只关%s：没有它的图标和数字', (_, views, likes, left) => {
    const both = show(1204, 46).querySelectorAll('svg')
    const [eye, thumb] = [both[0]!.innerHTML, both[1]!.innerHTML]
    document.body.innerHTML = ''

    const container = show(views, likes)

    const icons = container.querySelectorAll('svg')
    expect(icons).toHaveLength(1)
    expect(icons[0]!.innerHTML).toBe(views === null ? thumb : eye)
    expect(screen.getByText(left)).toBeInTheDocument()
    expect(container.querySelectorAll('span[aria-hidden]')).toHaveLength(1)
  })

  it('真的是 0：显示两个 0', () => {
    show(0, 0)

    expect(screen.getAllByText('0')).toHaveLength(2)
    expect(screen.getByText('阅读 0')).toBeInTheDocument()
    expect(screen.getByText('点赞 0')).toBeInTheDocument()
  })
})
