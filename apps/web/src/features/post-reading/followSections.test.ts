import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { followSections } from './followSections'

const SECTIONS = ['前言', '一、先找到把手', '二、力气用多大', '三、怎么办', '小结']
/** Far enough apart for one heading at a time to cross the line. */
const GAP = 500
const ITEM = 32
const BOX = { top: 16, height: 320 }
/** The title row, which stays at the top of the box and covers what scrolls under it. */
const HEAD = 50

let stop: () => void
let scrollY: number
/** How far the page can be scrolled; as good as without end unless a test says so. */
let pageEnd: number
/** How high the list is under the title row. */
let listHeight: number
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
    <nav data-toc-scroll><details data-toc="aside" open><summary>目录</summary><ul>${list}</ul></details></nav>
    <details data-toc="inline"><summary>目录</summary><ul>${list}</ul></details>
    <main>${names.map((n) => `<h2 id="${n}">${n}</h2>`).join('')}</main>`
  document.querySelectorAll('h2').forEach((heading, i) => {
    heading.getBoundingClientRect = () => {
      if (i === 0) passes += 1
      return rect(100 + i * GAP - scrollY, 30)
    }
  })
  Object.defineProperties(scrollBox(), {
    clientHeight: { get: () => BOX.height },
    scrollHeight: {
      get: () => Math.max(BOX.height, HEAD + (aside().open ? listHeight : 0)),
    },
  })
  listHeight = count * ITEM
  scrollBox().getBoundingClientRect = () => rect(BOX.top, BOX.height)
  aside().querySelector('summary')!.getBoundingClientRect = () => rect(BOX.top, HEAD)
  aside()
    .querySelectorAll('li')
    .forEach((item, i) => {
      item.getBoundingClientRect = () =>
        aside().open ? rect(BOX.top + HEAD + i * ITEM - scrollBox().scrollTop, ITEM) : rect(0, 0)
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

/** Presses an item as the browser does: the page jumps to its section, as far as it can. */
function press(index: number, init: MouseEventInit = {}) {
  const link = aside().querySelectorAll('a')[index]!
  // Following a link is not what jsdom does.
  link.addEventListener('click', (event) => event.preventDefault(), { once: true })
  link.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ...init }))
  if (init.ctrlKey || init.metaKey || init.shiftKey) return frame()
  const to = Math.min(100 + index * GAP, pageEnd)
  // Where it already stands, the page does not move and says nothing.
  if (to === scrollY) return frame()
  scrollTo(to)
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
  pageEnd = 1e6
  passes = 0
  frames = new Map()
  let id = 0
  vi.stubGlobal('requestAnimationFrame', (run: FrameRequestCallback) => {
    frames.set(++id, run)
    return id
  })
  vi.stubGlobal('cancelAnimationFrame', (frameId: number) => frames.delete(frameId))
  vi.spyOn(window, 'scrollY', 'get').mockImplementation(() => scrollY)
  vi.spyOn(document.documentElement, 'scrollHeight', 'get').mockImplementation(
    () => pageEnd + innerHeight,
  )
  page()
})

afterEach(() => {
  stop()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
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

  it('末节很短、滚到底也越不过那条线：标最后一节', () => {
    pageEnd = 1700
    stop = followSections()
    scrollTo(1698)
    expect(current()).toEqual(both('三、怎么办'))
    // Not quite at the end, as the page is measured in whole pixels.
    scrollTo(1699)
    expect(current()).toEqual(both('小结'))
  })

  it('一屏就放得下、没滚过：没有当前项', () => {
    pageEnd = 0
    stop = followSections()
    expect(current()).toEqual([[], []])
  })

  it('点了哪一项就标哪一项，跳不到它的标题也一样；读者再滚才按平常的规则', () => {
    pageEnd = 1000
    stop = followSections()
    press(4)
    expect(scrollY).toBe(1000)
    expect(current()).toEqual(both('小结'))
    // The page is at its end already, and stays there.
    press(3)
    expect(current()).toEqual(both('三、怎么办'))
    press(2)
    expect(current()).toEqual(both('二、力气用多大'))

    scrollTo(700)
    expect(current()).toEqual(both('一、先找到把手'))
    // What was asked for is over, also when the page comes back to the same place.
    scrollTo(1000)
    expect(current()).toEqual(both('小结'))
  })

  it('点正好停着的那一项、一屏放得下的文章里的一项：页面不动也标它', () => {
    stop = followSections()
    scrollTo(600)
    press(1)
    expect(current()).toEqual(both('一、先找到把手'))

    stop()
    page()
    scrollY = 0
    pageEnd = 0
    stop = followSections()
    press(3)
    expect(current()).toEqual(both('三、怎么办'))
  })

  it('点了以后改变窗口大小：页面被动地挪了，仍标点的那一项', () => {
    pageEnd = 1000
    stop = followSections()
    press(3)
    pageEnd = 1200
    scrollY = 1100
    window.dispatchEvent(new Event('resize'))
    window.dispatchEvent(new Event('scroll'))
    frame()
    expect(current()).toEqual(both('三、怎么办'))
  })

  it.each([{ ctrlKey: true }, { metaKey: true }, { shiftKey: true }])(
    '带 %o 的点击是开新标签页：不标',
    (init) => {
      stop = followSections()
      scrollTo(600)
      press(3, init)
      expect(current()).toEqual(both('一、先找到把手'))
    },
  )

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
  /** Whether the whole item is inside the box, and below its title row. */
  function inBox(index: number) {
    const top = HEAD + index * ITEM - scrollBox().scrollTop
    return top >= HEAD && top + ITEM <= BOX.height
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

  it('标题行下面才算看得见：被它盖住的当前项滚出来，没盖住的不动', () => {
    page(40)
    stop = followSections()
    scrollTo(5)
    // The 11th item stands right under the title row; the 10th is behind it.
    scrollBox().scrollTop = 10 * ITEM
    scrollTo(10 * GAP + 5)
    expect(scrollBox().scrollTop).toBe(10 * ITEM)

    scrollTo(9 * GAP + 5)
    expect(inBox(9)).toBe(true)
    // In the middle of what the title row leaves free.
    expect(scrollBox().scrollTop).toBe(9 * ITEM - (BOX.height - HEAD - ITEM) / 2)
  })

  it('键盘正停在某一项上：换了当前项也不把它带出框', () => {
    page(40)
    stop = followSections()
    scrollBox().scrollTop = 20 * ITEM
    const link = aside().querySelectorAll('a')[22]!
    link.focus()
    expect(link.matches(':focus-visible')).toBe(true)
    scrollTo(5)
    expect(current()).toEqual(both('前言'))
    expect(scrollBox().scrollTop).toBe(20 * ITEM)

    link.blur()
    scrollTo(GAP + 5)
    expect(inBox(1)).toBe(true)
  })

  it('目录滚到头以后，页面不跟着滚：比框高时才有标记，收起、展开、改窗口大小后重算', () => {
    const marked = () => scrollBox().hasAttribute('data-overflowing')
    stop = followSections()
    expect(marked()).toBe(false)
    stop()

    page(40)
    stop = followSections()
    expect(marked()).toBe(true)
    const toggle = (open: boolean) => {
      aside().open = open
      aside().dispatchEvent(new Event('toggle'))
      frame()
    }
    toggle(false)
    expect(marked()).toBe(false)
    toggle(true)
    expect(marked()).toBe(true)

    for (const [height, expected] of [
      [BOX.height - HEAD, false],
      [BOX.height - HEAD + 1, true],
    ] as const) {
      listHeight = height
      window.dispatchEvent(new Event('resize'))
      frame()
      expect(marked()).toBe(expected)
    }
    stop()
    expect(marked()).toBe(false)
  })

  it('回到第一个标题之前、没有当前项了：目录框回到最上面，只在那一刻', () => {
    page(40)
    const moved = vi.spyOn(window, 'scrollTo')
    stop = followSections()
    scrollTo(34 * GAP + 5)
    expect(scrollBox().scrollTop).toBeGreaterThan(0)
    scrollTo(4)
    expect(current()).toEqual([[], []])
    expect(scrollBox().scrollTop).toBe(0)

    // The reader may look further down the contents from there.
    scrollBox().scrollTop = 5 * ITEM
    scrollTo(0)
    expect(scrollBox().scrollTop).toBe(5 * ITEM)
    expect(moved).not.toHaveBeenCalled()
  })

  it('没有当前项了，但键盘正停在某一项上：目录框不动', () => {
    page(40)
    stop = followSections()
    scrollTo(5)
    scrollBox().scrollTop = 20 * ITEM
    aside().querySelectorAll('a')[22]!.focus()
    scrollTo(0)
    expect(current()).toEqual([[], []])
    expect(scrollBox().scrollTop).toBe(20 * ITEM)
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
