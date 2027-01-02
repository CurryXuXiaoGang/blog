import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { SortTabs } from './SortTabs'
import Pagination from './Pagination'
import sortStyles from './SortTabs.module.css'
import styles from './PostList.module.css'

const css = (path: string) => readFileSync(join(__dirname, path), 'utf8')
/** The declarations of every rule for `selector`, comments aside. */
const rules = (sheet: string, selector: string) =>
  [...sheet.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .filter(([, named]) => named!.trim() === selector)
    .map(([, , body]) => body!.trim())
    .join('\n')

describe('关注默认关闭 / 别的页面样子不变', () => {
  it('翻页的输出与原来相同', () => {
    const { container } = render(<Pagination page={2} pages={3} base="/ranking" />)

    expect(container.innerHTML).toBe(
      `<nav class="${styles.pagination}" aria-label="分页">` +
        `<a class="${styles.pageStep}" href="/ranking?page=1">上一页</a>` +
        '<span>第 2 页</span>' +
        `<a class="${styles.pageStep}" href="/ranking?page=3">下一页</a></nav>`,
    )
  })

  it('翻页链接的最小宽与居中只用在「喜欢」页上', () => {
    const shared = rules(css('PostList.module.css'), '.pageStep')
    expect(shared).not.toMatch(/min-width|justify-content/)

    const own = rules(css('../author-follows/following.module.css'), '.following nav a')
    expect(own).toContain('min-width: var(--tap-target)')
    expect(own).toContain('justify-content: center')
  })

  it('没有「喜欢」页签时，排序导航不带那个类名', () => {
    const { container } = render(<SortTabs base="/" current="latest" hot following={false} />)

    expect(container.querySelector('nav')!.className).toBe(sortStyles.tabs)
  })
})
