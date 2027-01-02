import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { followSections } from './followSections'

const SECTIONS = ['前言', '一、先找到把手', '二、力气用多大', '三、怎么办', '小结']
/** Far enough apart for one heading at a time to cross the line. */
const GAP = 500
const ITEM = 32
const BOX = { top: 16, height: 320 }

let stop: () => void
let scrollY: number
let frames: Map<number, FrameRequestCallback>
/** How often the place of the first heading was asked for: once in each pass. */
let passes: number

const rect = (top: number, height: number) =>
  ({ top, height, bottom: top + height }) as unknown as DOMRect
const scrollBox = () => document.querySelector<HTMLElement>('[data-toc-scroll]')!
const aside = () => document.querySelector<HTMLDetailsElement>('[data-toc="aside"]')!

/** The page with both copies of the contents; headings stand at 100, 600, 1100 … */
function page(count = SECTIONS.length) {
  const names = Array.from({ length: count }, (_, i) => SECTIONS[i] ?? `第 ${i + 1} 节`)
  const list = names.map((n) => `<li><a href="#${encodeURIComponent(n)}">${n}</a></li>`).join('')
  document.body.innerHTML = `
    <nav data-toc-scroll><details data-toc="aside" open><ul>${list}</ul></details></nav>
    <details data-toc="inline"><ul>${list}</ul></details>
    <main>${names.map((n) => `<h2 id="${n}">${n}</h2>`).join('')}</main>`
  document.querySelectorAll('h2').forEach((heading, i) => {
    heading.getBoundingClientRect = () => {
      if (i === 0) passes += 1
      return rect(100 + i * GAP - scrollY, 30)
    }
  })
  scrollBox().getBoundingClientRect = () => rect(BOX.top, BOX.height)
  aside()
    .querySelectorAll('li')
    .forEach((item, i) => {
      item.getBoundingClientRect = () =>
        aside().open ? rect(BOX.top + i * ITEM - scrollBox().scrollTop, ITEM) : rect(0, 0)
    })
}

function frame() {
  const due = [...frames.values()]
  frames.clear()
  due.forEach((run) => run(0))
}

function scrollTo(y: number) {
  scrollY = y
  window.dispatchEvent(new Event('scroll'))
  frame()
}

/** The current items of each copy. */
const current = () =>
  [...document.querySelectorAll('[data-toc]')].map((toc) =>
    [...toc.querySelectorAll('[aria-current]')].map(
      (link) => `${link.textContent}:${link.getAttribute('aria-current')}`,
    ),
  )
const both = (name: string) => [[`${name}:location`], [`${name}:location`]]

beforeEach(() => {
  scrollY = 0
  passes = 0
  frames = new Map()
  let id = 0
  vi.stubGlobal('requestAnimationFrame', (run: FrameRequestCallback) => {
    frames.set(++id, run)
    return id
  })
  vi.stubGlobal('cancelAnimationFrame', (frameId: number) => frames.delete(frameId))
  page()
})

afterEach(() => {
  stop()
  vi.unstubAllGlobals()
  document.body.innerHTML = ''
})

describe('文章目录 / 看到哪一节就标哪一节', () => {
  it('标最后一个越过 96px 的标题，两份目录都标；回到最上面时没有', () => {
    stop = followSections()
    expect(current()).toEqual([[], []])

    scrollTo(4)
    expect(current()).toEqual([[], []])
    scrollTo(5)
    expect(current()).toEqual(both('前言'))
    scrollTo(1100)
    expect(current()).toEqual(both('二、力气用多大'))

    scrollTo(0)
    expect(current()).toEqual([[], []])
  })

  it('打开时已经在第 3 节：不用滚动就标第 3 项', () => {
    scrollY = 1100
    stop = followSections()
    expect(current()).toEqual(both('二、力气用多大'))
  })

  it('末节很短、滚到底也越不过那条线：标上一节', () => {
    stop = followSections()
    scrollTo(2000)
    expect(current()).toEqual(both('三、怎么办'))
  })

  it('一帧内多次滚动只算一次；改变窗口大小也会重算', () => {
    stop = followSections()
    passes = 0
    scrollY = 1100
    for (let i = 0; i < 5; i++) window.dispatchEvent(new Event('scroll'))
    frame()
    expect(passes).toBe(1)

    scrollY = 600
    window.dispatchEvent(new Event('resize'))
    frame()
    expect(current()).toEqual(both('一、先找到把手'))
  })

  it('停下以后再滚不再变，等着的那一帧也不算', () => {
    stop = followSections()
    scrollTo(1100)
    scrollY = 0
    window.dispatchEvent(new Event('scroll'))
    stop()
    frame()
    scrollTo(0)
    expect(current()).toEqual(both('二、力气用多大'))
  })
})

describe('文章目录 / 很长的目录', () => {
  /** Whether the whole item is inside the box. */
  function inBox(index: number) {
    const top = index * ITEM - scrollBox().scrollTop
    return top >= 0 && top + ITEM <= BOX.height
  }

  it('当前项在框外时只滚目录框；在框里时框不动', () => {
    page(40)
    stop = followSections()
    scrollTo(5)
    expect(scrollBox().scrollTop).toBe(0)

    scrollTo(34 * GAP + 5)
    expect(inBox(34)).toBe(true)
    const at = scrollBox().scrollTop
    scrollTo(35 * GAP + 5)
    expect(scrollBox().scrollTop).toBe(at)

    scrollTo(5)
    expect(inBox(0)).toBe(true)
  })

  it('收起时滚动不动目录框，展开后当前项在框里', () => {
    page(40)
    stop = followSections()
    aside().open = false
    scrollTo(34 * GAP + 5)
    expect(scrollBox().scrollTop).toBe(0)

    aside().open = true
    aside().dispatchEvent(new Event('toggle'))
    frame()
    expect(inBox(34)).toBe(true)
  })
})
