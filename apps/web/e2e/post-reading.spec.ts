/**
 * e2e tests for the article page (post-reading).
 */
import AxeBuilder from '@axe-core/playwright'
import { test, expect, type CDPSession, type Locator, type Page } from '@playwright/test'
import { clearPosts, seedPosts, type SeedPost } from './seed'

test.afterEach(() => clearPosts())

const PALETTE = {
  light: {
    surface: 'rgb(255, 255, 255)',
    surfaceWarm: 'rgb(243, 244, 245)',
    border: 'rgb(230, 230, 230)',
    accentText: 'rgb(63, 87, 212)',
    successText: 'rgb(4, 120, 87)',
    warnText: 'rgb(146, 64, 14)',
    muted: 'rgb(107, 112, 120)',
  },
  dark: {
    surface: 'rgb(25, 26, 27)',
    surfaceWarm: 'rgb(35, 36, 39)',
    border: 'rgb(35, 37, 42)',
    accentText: 'rgb(130, 150, 247)',
    successText: 'rgb(52, 211, 153)',
    warnText: 'rgb(251, 191, 36)',
    muted: 'rgb(138, 143, 152)',
  },
}

const FILLER = Array.from({ length: 30 }, (_, i) => `填充段落 ${i + 1}。`).join('\n\n')
const SECTIONS = ['第一节', '第二节', '第三节']
const WITH_TOC = SECTIONS.map((title) => `## ${title}\n\n${FILLER}`).join('\n\n')
const BASH = '```bash\necho one\necho two\n```'

function article(body: string, extra: Partial<SeedPost> = {}): SeedPost {
  return { slug: 'a', title: '示例', body, publishedAt: '2026-12-20T04:00:00Z', ...extra }
}

/** Seeds one post and opens it, hydrated. */
async function open(page: Page, body: string): Promise<void> {
  seedPosts([article(body)])
  await page.goto('/posts/a/', { waitUntil: 'networkidle' })
}

const postBody = (page: Page) => page.locator('[data-post-body]')
const inlineToc = (page: Page) => page.locator('main details[data-toc="inline"]')
const asideToc = (page: Page) => page.locator('main').getByRole('navigation', { name: '目录' })
const siblings = (page: Page) => page.getByRole('navigation', { name: '上一篇与下一篇' })
const copy = (page: Page) => page.getByRole('button', { name: '复制' })

const noPageScroll = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)

async function box(locator: Locator) {
  const result = await locator.boundingBox()
  expect(result).not.toBeNull()
  return result!
}

// ─── 文章页标题区 ──────────────────────────────────────────────────────────────

test('文章页标题区 / 标题、日期、阅读时长与正文', async ({ page }) => {
  seedPosts([article('# 甲\n\n正文内容')])
  const response = await page.goto('/posts/a/?from=x')

  expect(response?.status()).toBe(200)
  await expect(page).toHaveTitle(/示例/)
  await expect(page.locator('h1')).toHaveText('示例')
  const header = page.locator('main header')
  await expect(header).toContainText('发布 2026-12-20')
  await expect(header).toContainText('约 1 分钟读完')
  await expect(postBody(page).getByRole('heading', { level: 2 })).toHaveText('甲')
})

// ─── 文章页版面 ────────────────────────────────────────────────────────────────

const rail = (page: Page) => page.getByRole('group', { name: /^(互动|Actions)$/ })
const siteName = (page: Page) => page.getByRole('banner').getByRole('link', { name: 'curryxu' })
/** The card that holds the title block and the body. */
const sheet = (page: Page) => page.locator('main header').locator('..')
const columns = (page: Page) =>
  page
    .locator('main article > div:not([role])')
    .evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(' ').length)

for (const scheme of ['light', 'dark'] as const) {
  test(`文章页版面 / 宽屏 — ${scheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme })
    await open(page, WITH_TOC)
    const colour = PALETTE[scheme]

    for (const width of [1440, 1280, 1024]) {
      await page.setViewportSize({ width, height: 800 })
      const siteX = (await box(siteName(page))).x
      expect(Math.abs((await box(rail(page))).x - siteX)).toBeLessThanOrEqual(1)
      const card = sheet(page)
      await expect(card).toHaveCSS('background-color', colour.surface)
      await expect(card).toHaveCSS('border-radius', '12px')
      await expect(card).toHaveCSS('box-shadow', 'none')
      for (const side of ['top', 'right', 'bottom', 'left']) {
        await expect(card).toHaveCSS(`border-${side}-width`, '1px')
        await expect(card).toHaveCSS(`border-${side}-color`, colour.border)
      }
      expect((await box(card)).x).toBeGreaterThan((await box(rail(page))).x)
      const text = await box(postBody(page))
      expect(Math.abs((await box(page.locator('h1'))).x - text.x)).toBeLessThanOrEqual(1)
      expect(text.width).toBeLessThanOrEqual(42 * 16)
      const section = postBody(page).locator('h2').first()
      await expect(section).toHaveCSS('border-bottom-width', '1px')
      await expect(section).toHaveCSS('border-bottom-color', colour.border)
      expect(await noPageScroll(page)).toBe(true)
    }
  })
}

test('文章页版面 / 宽屏：没有目录时右栏只有作者卡片', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await open(page, '## 一\n\n正文')

  expect(await columns(page)).toBe(2)
  await expect(page.getByRole('region', { name: '关于作者' })).toBeVisible()
  await expect(page.locator('main [data-toc]')).toHaveCount(0)
})

for (const scheme of ['light', 'dark'] as const) {
  for (const width of [375, 320]) {
    test(`文章页版面 / 手机 — ${width}px ${scheme}`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme })
      await page.setViewportSize({ width, height: 700 })
      await open(page, WITH_TOC)

      const siteX = (await box(siteName(page))).x
      for (const part of [page.locator('h1'), postBody(page)]) {
        expect(Math.abs((await box(part)).x - siteX)).toBeLessThanOrEqual(1)
      }
      for (const part of [page.locator('main article'), sheet(page), postBody(page)]) {
        await expect(part).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
        for (const side of ['top', 'right', 'bottom', 'left']) {
          await expect(part).toHaveCSS(`border-${side}-width`, '0px')
        }
      }
      const bar = await box(rail(page))
      expect(Math.abs(bar.y + bar.height - 700)).toBeLessThanOrEqual(1)
      expect(bar.x).toBe(0)
      expect(bar.width).toBe(width)
      await expect(rail(page)).toHaveCSS('background-color', PALETTE[scheme].surface)
      expect(await noPageScroll(page)).toBe(true)
    })
  }
}

type Insets = { left?: number; right?: number; bottom?: number }

/** Takes parts of the screen away, as a notch and a home bar do. */
async function cover(page: Page, insets: Insets): Promise<CDPSession> {
  const session = await page.context().newCDPSession(page)
  await session.send('Emulation.setSafeAreaInsetsOverride', { insets })
  return session
}

/** Neither end reaches into the parts of the screen that are taken. */
async function expectBetween(locator: Locator, left: number, right: number): Promise<void> {
  const { x, width } = await box(locator)
  expect(x).toBeGreaterThanOrEqual(left)
  expect(x + width).toBeLessThanOrEqual(right)
}

for (const { locale, skip, contents, like } of [
  { locale: 'zh-CN', skip: '跳到正文', contents: '目录', like: /^点赞/ },
  { locale: 'en-US', skip: 'Skip to content', contents: 'Contents', like: /^Like/ },
]) {
  test.describe(`横屏 ${locale}`, () => {
    test.use({ locale, viewport: { width: 874, height: 402 } })

    test(`文章页版面 / 手机横过来 — ${locale}`, async ({ page }) => {
      await cover(page, { left: 62, right: 62, bottom: 20 })
      await open(page, WITH_TOC)
      const inside = (part: Locator) => expectBetween(part, 62, 874 - 62)

      const header = page.getByRole('banner')
      for (const control of await header.locator('a:visible, button:visible').all()) {
        await inside(control)
      }
      // A menu of the header opens inside too.
      const menu = header.locator('button[aria-expanded]:visible').first()
      await menu.click()
      await inside(page.locator(`[id="${await menu.getAttribute('aria-controls')}"]`))
      await page.keyboard.press('Escape')

      await page.goto('/posts/a/', { waitUntil: 'networkidle' })
      await page.keyboard.press('Tab')
      const link = page.getByRole('link', { name: skip })
      await expect(link).toBeFocused()
      await inside(link)
      await inside(page.locator('h1'))
      await inside(postBody(page))
      await inside(inlineToc(page).filter({ hasText: contents }))

      await postBody(page).evaluate((el) => el.scrollIntoView({ block: 'end' }))
      const bar = await box(rail(page))
      expect(bar.x).toBe(0)
      expect(bar.width).toBe(874)
      for (const button of await rail(page).locator('[data-action]').all()) {
        await inside(button)
        const { y, height } = await box(button)
        expect(y + height).toBeLessThanOrEqual(402 - 20)
      }
      // The notice of a button stays inside as well.
      await page.getByRole('button', { name: like }).click()
      await inside(rail(page).locator('[role="status"] > div:visible'))
      expect(await noPageScroll(page)).toBe(true)
    })
  })
}

test('文章页版面 / 手机横过来：竖屏时按钮在底部横条以上', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await cover(page, { bottom: 34 })
  await open(page, WITH_TOC)

  for (const button of await rail(page).locator('[data-action]').all()) {
    const { y, height } = await box(button)
    expect(y + height).toBeLessThanOrEqual(844 - 34)
  }
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
  await expect(page.getByRole('contentinfo')).toBeInViewport({ ratio: 1 })
  const bar = await box(rail(page))
  const text = await box(postBody(page))
  expect(text.y + text.height).toBeLessThanOrEqual(bar.y)
  expect(bar.y + bar.height).toBeLessThanOrEqual((await box(page.getByRole('contentinfo'))).y)
  for (const link of await page.getByRole('contentinfo').getByRole('link').all()) {
    const { y, height } = await box(link)
    expect(y + height).toBeLessThanOrEqual(844 - 34)
  }
})

for (const [width, gutter] of [
  [390, 12],
  [874, 16],
] as const) {
  test(`文章页版面 / 没有刘海的手机与别的页面 — ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 700 })
    seedPosts([article(WITH_TOC)])

    for (const path of ['/posts/a/', '/', '/archive']) {
      await page.goto(path)
      expect((await box(siteName(page))).x).toBe(gutter)
      await expect(page.locator('body')).toHaveCSS('padding-left', '0px')
      await expect(page.locator('body')).toHaveCSS('padding-right', '0px')
      await expect(page.locator('main')).toHaveCSS('padding-left', `${gutter}px`)
      await expect(page.locator('main')).toHaveCSS('padding-right', `${gutter}px`)
      const viewport = await page.locator('meta[name="viewport"]').getAttribute('content')
      expect(viewport).toContain('width=device-width')
      expect(viewport).toContain('initial-scale=1')
      expect(viewport!.includes('viewport-fit=cover')).toBe(path === '/posts/a/')
    }
  })
}

test('Markdown 呈现 / 脚注标题只给读屏，不占版面', async ({ page }) => {
  await open(page, '正文[^1]\n\n[^1]: 说明')

  const heading = postBody(page).getByRole('heading', { name: '脚注' })
  await expect(heading).toHaveCount(1)
  const size = await box(heading)
  expect(size.width).toBeLessThanOrEqual(1)
  expect(size.height).toBeLessThanOrEqual(1)
})

// ─── 代码高亮与复制 ────────────────────────────────────────────────────────────

test.describe('代码高亮与复制', () => {
  test.use({ permissions: ['clipboard-read', 'clipboard-write'] })

  test('代码高亮与复制 / 复制代码', async ({ page }) => {
    await open(page, BASH)

    await expect(postBody(page).getByText('bash', { exact: true })).toBeVisible()
    await copy(page).click()

    await expect(page.getByText('已复制')).toBeVisible()
    await expect(page.locator('[aria-live="polite"]').filter({ hasText: '已复制' })).toHaveCount(1)
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('echo one\necho two')
    // The button sits at the top right of the block.
    const button = await box(copy(page))
    const pre = await box(page.locator('pre'))
    expect(button.y + button.height).toBeLessThanOrEqual(pre.y)
    expect(button.x + button.width / 2).toBeGreaterThan(pre.x + pre.width / 2)
  })

  test('代码高亮与复制 / 剪贴板不可用', async ({ page }) => {
    await page.addInitScript(() => {
      navigator.clipboard.writeText = () => Promise.reject(new Error('denied'))
    })
    await open(page, BASH)

    await copy(page).click()

    await expect(page.getByText('复制失败')).toBeVisible()
    await expect(page.locator('pre')).toHaveText('echo one\necho two\n')
    await expect(page.locator('pre')).not.toHaveCSS('user-select', 'none')
  })
})

for (const scheme of ['light', 'dark'] as const) {
  test(`代码高亮与复制 / 按语言着色 — ${scheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme })
    await open(page, '```js\n// 注释\nconst a = "x" + 1\n```')

    const colour = PALETTE[scheme]
    await expect(page.locator('pre')).toHaveCSS('background-color', colour.surfaceWarm)
    await expect(page.locator('.hljs-keyword')).toHaveCSS('color', colour.accentText)
    await expect(page.locator('.hljs-string')).toHaveCSS('color', colour.successText)
    await expect(page.locator('.hljs-number')).toHaveCSS('color', colour.warnText)
    await expect(page.locator('.hljs-comment')).toHaveCSS('color', colour.muted)
  })
}

test('代码高亮与复制 / 长行在块内横向滚动', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 720 })
  await open(page, `\`\`\`\n${'a'.repeat(300)}\n\`\`\``)

  const pre = page.locator('pre')
  await expect(pre).toHaveCSS('white-space', 'pre')
  await expect(pre).toHaveCSS('overflow-x', 'auto')
  expect(await pre.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true)
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
    ),
  ).toBe(true)
})

// ─── text 代码块换行 ───────────────────────────────────────────────────────────

/** What a `text` block holds: long lines, an unbreakable address, indentation and blank lines. */
const TEXT = [
  `${'这是一句很长的中文，'.repeat(24)}完。`,
  `${'a long English sentence that has to wrap '.repeat(6)}done.`,
  `https://example.com/${'a'.repeat(200)}`,
  '    行首有四个空格',
  '',
  '',
  '两个空行之后',
].join('\n')
const TEXT_BLOCK = `\`\`\`text\n${TEXT}\n\`\`\``

const textBlock = (page: Page) => page.getByRole('group', { name: '代码，text' })

/** Where the character at `index` of the block's text is drawn. */
const characterAt = (block: Locator, index: number) =>
  block.evaluate((el, index) => {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
    let left = index
    while (walker.nextNode()) {
      const node = walker.currentNode as Text
      if (left < node.length) {
        const range = document.createRange()
        range.setStart(node, left)
        range.setEnd(node, left + 1)
        const { x, y, width, height } = range.getBoundingClientRect()
        return { x, y, width, height }
      }
      left -= node.length
    }
    throw new Error('no character there')
  }, index)

for (const width of [390, 320]) {
  test(`代码高亮与复制 / text 代码块换行 — ${width}px 不用左右滚动，其他代码块照旧`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 800 })
    const long = 'a'.repeat(300)
    await open(
      page,
      [TEXT_BLOCK, ...['', 'bash', 'js'].map((each) => `\`\`\`${each}\n${long}\n\`\`\``)].join(
        '\n\n',
      ),
    )

    const pre = textBlock(page)
    await expect(pre).toHaveCSS('white-space', 'pre-wrap')
    expect(await pre.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
    expect(await noPageScroll(page)).toBe(true)
    await expect(pre).not.toHaveAttribute('tabindex')

    // The author's spaces and empty lines are on screen, not only in the text.
    expect(await pre.evaluate((el) => el.textContent)).toBe(`${TEXT}\n`)
    const indented = await characterAt(pre, TEXT.indexOf('行首'))
    const flush = await characterAt(pre, TEXT.indexOf('两个空行之后'))
    // Monospace: a space is as wide as the h that starts the address.
    const column = (await characterAt(pre, TEXT.indexOf('https'))).width
    expect(Math.abs(indented.x - flush.x - 4 * column)).toBeLessThanOrEqual(1)
    const lineHeight = await pre.evaluate((el) => parseFloat(getComputedStyle(el).lineHeight))
    // The indented line and the two empty ones.
    expect(Math.abs(flush.y - indented.y - 3 * lineHeight)).toBeLessThanOrEqual(2)

    // Tab goes from the block's own copy button straight to the next block's.
    await copy(page).first().focus()
    await page.keyboard.press('Tab')
    await expect(copy(page).nth(1)).toBeFocused()

    const others = [
      page.getByRole('group', { name: '代码', exact: true }),
      page.getByRole('group', { name: '代码，bash' }),
      page.getByRole('group', { name: '代码，js' }),
    ]
    for (const other of others) {
      await expect(other).toHaveCSS('white-space', 'pre')
      expect(await other.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true)
      await expect(other).toHaveAttribute('tabindex', '0')
    }
  })
}

test.describe('text 代码块的复制', () => {
  test.use({ permissions: ['clipboard-read', 'clipboard-write'] })

  const clipboard = (page: Page) => page.evaluate(() => navigator.clipboard.readText())
  /** The block itself ends with a line break, which a selection may take along. */
  const withoutLastBreak = async (page: Page) => (await clipboard(page)).replace(/\n$/, '')

  test('代码高亮与复制 / text 代码块换行：点「复制」得到原文', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 800 })
    await open(page, TEXT_BLOCK)

    await copy(page).click()

    await expect(page.getByText('已复制')).toBeVisible()
    expect(await clipboard(page)).toBe(TEXT)
  })

  test('代码高亮与复制 / text 代码块换行：全选后用键盘复制得到原文', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 800 })
    await open(page, TEXT_BLOCK)
    await page.evaluate(() => navigator.clipboard.writeText(''))

    await textBlock(page).evaluate((el) => getSelection()!.selectAllChildren(el))
    await page.keyboard.press('ControlOrMeta+c')

    await expect.poll(() => withoutLastBreak(page)).toBe(TEXT)
  })

  test('代码高亮与复制 / text 代码块换行：鼠标拖选后用键盘复制得到原文', async ({ page }) => {
    // Tall enough for the whole block, so that the drag does not scroll.
    await page.setViewportSize({ width: 390, height: 1600 })
    await open(page, TEXT_BLOCK)
    await page.evaluate(() => navigator.clipboard.writeText(''))

    const first = await characterAt(textBlock(page), 0)
    const last = await characterAt(textBlock(page), TEXT.length - 1)
    await page.mouse.move(first.x + 1, first.y + first.height / 2)
    await page.mouse.down()
    await page.mouse.move(last.x + last.width - 1, last.y + last.height / 2, { steps: 20 })
    await page.mouse.up()
    await page.keyboard.press('ControlOrMeta+c')

    await expect.poll(() => withoutLastBreak(page)).toBe(TEXT)
  })
})

for (const scheme of ['light', 'dark'] as const) {
  test(`代码高亮与复制 / text 代码块换行：无障碍检查 — ${scheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme })
    await page.setViewportSize({ width: 320, height: 800 })
    await open(page, `${TEXT_BLOCK}\n\n\`\`\`bash\necho ${'a'.repeat(300)}\n\`\`\``)

    const { violations } = await new AxeBuilder({ page }).analyze()
    expect(
      violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id),
    ).toEqual([])
  })
}

// ─── 文章目录 ──────────────────────────────────────────────────────────────────

for (const width of [1280, 1024]) {
  test(`文章目录 / 宽屏与手机 — ${width}px 目录在正文右侧`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 })
    await open(page, WITH_TOC)

    await expect(inlineToc(page)).toBeHidden()
    await expect(asideToc(page)).toBeVisible()
    await expect(asideToc(page).getByRole('link')).toHaveText(SECTIONS)
    const toc = await box(asideToc(page))
    const body = await box(postBody(page))
    expect(toc.x).toBeGreaterThanOrEqual(body.x + body.width)
    // The side column takes what is left: 16rem where there is nothing to spare.
    expect(toc.width).toBeCloseTo(width === 1280 ? 318 : 16 * 16, 0)
    await expect(asideToc(page)).toHaveCSS('background-color', PALETTE.light.surface)
    await expect(asideToc(page)).toHaveCSS('border-top-color', PALETTE.light.border)
    await expect(asideToc(page)).toHaveCSS('border-radius', '12px')
  })
}

test('文章目录 / 宽屏与手机 — 1280px 键盘先到标题区与正文，再到右边的目录', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  seedPosts([article(`[正文里的链接](#nowhere)\n\n${WITH_TOC}`, { tags: ['示例标签'] })])
  await page.goto('/posts/a/', { waitUntil: 'networkidle' })

  const header = page.locator('main header')
  await rail(page).getByRole('button', { name: '分享', exact: true }).focus()
  for (const link of [
    header.getByRole('link', { name: 'curry' }),
    header.getByRole('link', { name: '示例标签' }),
    postBody(page).getByRole('link', { name: '正文里的链接' }),
    page.getByRole('region', { name: '关于作者' }).getByRole('link', { name: 'curry' }),
    page.getByRole('region', { name: '关于作者' }).getByRole('button', { name: '关注' }),
    asideToc(page).locator('summary'),
    asideToc(page).getByRole('link').first(),
  ]) {
    await page.keyboard.press('Tab')
    await expect(link).toBeFocused()
  }
})

for (const width of [1023, 375]) {
  test(`文章目录 / 宽屏与手机 — ${width}px 正文前收起，点第 2 项跳到第 2 个标题`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 700 })
    await open(page, WITH_TOC)

    const toc = inlineToc(page)
    await expect(asideToc(page)).toBeHidden()
    await expect(toc).toBeVisible()
    await expect(toc).not.toHaveAttribute('open')
    await expect(toc.getByRole('link').first()).toBeHidden()
    expect((await box(toc)).y).toBeLessThan((await box(postBody(page))).y)
    await expect(toc).toHaveCSS('border-top-width', '1px')
    await expect(toc).toHaveCSS('border-radius', '12px')

    await toc.getByText('目录', { exact: true }).click()
    await toc.getByRole('link').nth(1).click()

    const second = postBody(page).getByRole('heading', { name: '第二节' })
    await expect(second).toBeInViewport()
    await expect.poll(async () => Math.abs((await box(second)).y)).toBeLessThanOrEqual(40)
  })
}

test('文章目录 / 标题不足', async ({ page }) => {
  await open(page, '## 一\n\n## 二')

  await expect(postBody(page).getByRole('heading', { level: 2 })).toHaveCount(2)
  await expect(page.getByText('目录')).toHaveCount(0)
})

// ─── 上一篇与下一篇 ────────────────────────────────────────────────────────────

test('上一篇与下一篇 / 中间一篇与最新一篇', async ({ page }) => {
  seedPosts([
    { slug: 'a', title: '甲', publishedAt: '2026-12-12T04:00:00Z' },
    { slug: 'b', title: '乙', publishedAt: '2026-12-20T04:00:00Z' },
    { slug: 'c', title: '丙', publishedAt: '2026-12-27T04:00:00Z' },
  ])
  await page.goto('/posts/b/')

  await expect(siblings(page).getByRole('link', { name: '甲' })).toHaveAttribute(
    'href',
    '/posts/a/',
  )
  const next = siblings(page).getByRole('link', { name: '丙' })
  await expect(next).toHaveAttribute('href', '/posts/c/')
  await expect(next).toHaveCSS('text-decoration-line', 'underline')

  await next.click()

  await expect(page.locator('h1')).toHaveText('丙')
  await expect(siblings(page)).toContainText('没有更新的文章了')
  await expect(siblings(page).getByRole('link')).toHaveText(['乙'])

  await page.goto('/posts/a/')
  await expect(siblings(page)).toContainText('没有更早的文章了')
  await expect(siblings(page).getByRole('link')).toHaveText(['乙'])
})

for (const scheme of ['light', 'dark'] as const) {
  test(`上一篇与下一篇 / 标签单独一行，用小号次级文字 — ${scheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme })
    seedPosts([
      { slug: 'a', title: '甲', publishedAt: '2026-12-12T04:00:00Z' },
      { slug: 'b', title: '乙', publishedAt: '2026-12-20T04:00:00Z' },
    ])
    await page.goto('/posts/b/')

    const muted = PALETTE[scheme].muted
    for (const name of ['上一篇', '下一篇']) {
      const label = siblings(page).getByText(name, { exact: true })
      await expect(label).toHaveCSS('font-size', '13px')
      await expect(label).toHaveCSS('color', muted)
    }
    await expect(siblings(page).getByText('没有更新的文章了')).toHaveCSS('color', muted)
    const label = await box(siblings(page).getByText('上一篇', { exact: true }))
    const link = await box(siblings(page).getByRole('link', { name: '甲' }))
    expect(label.y + label.height).toBeLessThanOrEqual(link.y)
  })
}

for (const width of [1280, 375]) {
  test(`上一篇与下一篇 / 中间一篇的版式 — ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 })
    seedPosts([
      { slug: 'a', title: '甲', publishedAt: '2026-12-12T04:00:00Z' },
      { slug: 'b', title: '乙', publishedAt: '2026-12-20T04:00:00Z' },
      { slug: 'c', title: '丙', publishedAt: '2026-12-27T04:00:00Z' },
    ])
    await page.goto('/posts/b/')

    const nav = await box(siblings(page))
    const [previous, next] = [
      await box(siblings(page).locator('p').nth(0)),
      await box(siblings(page).locator('p').nth(1)),
    ]
    const nextLink = await box(siblings(page).getByRole('link', { name: '丙' }))
    expect(Math.abs(previous.x - nav.x)).toBeLessThanOrEqual(1)
    if (width >= 640) {
      expect(Math.abs(next.y - previous.y)).toBeLessThanOrEqual(1)
      expect(next.x).toBeGreaterThanOrEqual(previous.x + previous.width)
      expect(Math.abs(nextLink.x + nextLink.width - (nav.x + nav.width))).toBeLessThanOrEqual(1)
    } else {
      expect(next.y).toBeGreaterThanOrEqual(previous.y + previous.height)
      expect(Math.abs(next.x - nav.x)).toBeLessThanOrEqual(1)
      expect(Math.abs(nextLink.x - nav.x)).toBeLessThanOrEqual(1)
    }
  })
}

// ─── 任务列表 ──────────────────────────────────────────────────────────────────

test('Markdown 呈现 / GFM 元素：任务项前没有项目符号，复选框不放大', async ({ page }) => {
  await open(page, '- [x] 做了\n- [ ] 没做\n\n普通列表：\n\n- 甲')

  const tasks = postBody(page)
    .getByRole('listitem')
    .filter({ has: page.getByRole('checkbox') })
  await expect(tasks).toHaveCount(2)
  for (const task of await tasks.all()) {
    await expect(task).toHaveCSS('list-style-type', 'none')
    const checkbox = task.getByRole('checkbox')
    await expect(checkbox).toBeDisabled()
    expect((await box(checkbox)).width).toBeLessThan(20)
    expect((await box(checkbox)).height).toBeLessThan(20)
  }
  await expect(postBody(page).getByRole('checkbox', { name: '已完成' })).toBeChecked()
  await expect(postBody(page).getByRole('checkbox', { name: '未完成' })).not.toBeChecked()
  await expect(postBody(page).getByRole('listitem').filter({ hasText: '甲' })).toHaveCSS(
    'list-style-type',
    'disc',
  )
})

test('Markdown 呈现 / GFM 元素：任务列表与正文左对齐，嵌套仍缩进', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 })
  await open(
    page,
    [
      '正文段落',
      '- [x] 外层任务\n  - [ ] 内层任务',
      '隔开',
      '- 带子任务的条目\n  - [ ] 条目下的任务',
      '隔开',
      '- [ ] 混排任务\n- 混排普通项',
      '隔开',
      '- 甲',
    ].join('\n\n'),
  )

  const textX = (await box(postBody(page).getByText('正文段落'))).x
  const item = (text: string) =>
    postBody(page).getByRole('listitem').filter({ hasText: text }).last()
  const checkboxX = async (text: string) => (await box(item(text).getByRole('checkbox').first())).x

  const outer = (await box(postBody(page).getByRole('checkbox').first())).x
  expect(Math.abs(outer - textX)).toBeLessThanOrEqual(1)
  expect(Math.abs((await checkboxX('混排任务')) - textX)).toBeLessThanOrEqual(1)
  // Nested task lists are indented from the list they are in.
  expect((await checkboxX('内层任务')) - outer).toBeGreaterThanOrEqual(16)
  expect(
    (await checkboxX('条目下的任务')) - (await box(item('带子任务的条目'))).x,
  ).toBeGreaterThanOrEqual(16)
  // Ordinary lists keep the browser's indent, and an ordinary item beside tasks keeps room for
  // its bullet.
  expect(Math.abs((await box(item('甲'))).x - textX - 40)).toBeLessThanOrEqual(1)
  expect((await box(item('混排普通项'))).x - textX).toBeGreaterThanOrEqual(16)
})

// ─── 代码块开头的空行 ──────────────────────────────────────────────────────────

test('代码高亮与复制 / 代码块开头的空行不丢，页面接管时不报错', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text())
  })
  await open(page, '```js\n\n\nconst a = 1\n```\n\n<pre>\n\nabc<b>x</b></pre>')

  const blocks = postBody(page).locator('pre')
  expect.soft(await blocks.nth(0).evaluate((el) => el.textContent)).toBe('\n\nconst a = 1\n')
  expect.soft(await blocks.nth(1).evaluate((el) => el.textContent)).toBe('\nabcx')

  for (const [index, text] of ['\n\nconst a = 1', '\nabcx'].entries()) {
    await copy(page).nth(index).click()
    await expect.soft.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(text)
  }
  expect(errors).toEqual([])
})

test('文章页标题区 / 正文带控制字符时原样显示，页面接管时不报错', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text())
  })
  // Every C0 and C1 control the API accepts, tab and line breaks aside.
  const controls = String.fromCharCode(
    ...Array.from({ length: 0x9f }, (_, i) => i + 1).filter(
      (code) => ![9, 10, 13].includes(code) && (code < 0x20 || code >= 0x7f),
    ),
  )
  // A carriage return on its own: the server HTML reads it as a line break, React's tree does not.
  await open(
    page,
    `## 甲${controls}\n\n乙${controls}丙\n\n丁\r戊\n\n\`\`\`js\n${controls}\n\`\`\`\n\n\`\`\`\na\rb\n\`\`\``,
  )

  const text = (el: Element) => el.textContent
  expect(await postBody(page).locator('p').first().evaluate(text)).toBe(`乙${controls}丙`)
  expect(await postBody(page).locator('pre').first().evaluate(text)).toBe(`${controls}\n`)
  await copy(page).first().click()
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(controls)
  expect(errors).toEqual([])
})

// ─── 英文界面 ──────────────────────────────────────────────────────────────────

test.describe('英文界面的文章页', () => {
  test.use({ locale: 'en-US' })

  test('内容保持原文并标明语言 / 英文界面看中文文章', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 800 })
    seedPosts([article(`${WITH_TOC}\n\n${BASH}`)])
    await page.goto('/posts/a/', { waitUntil: 'networkidle' })

    await expect(page.locator('html')).toHaveAttribute('lang', 'en')
    const header = page.locator('main header > h1 + div')
    await expect(header).toHaveText(
      /^curry\s*Published 2026-12-20\s*(Updated \d{4}-\d{2}-\d{2})?\s*[\d,]+ views\s*\d+ min read$/,
    )
    // A date is one word: it does not break at its hyphens.
    for (const time of await header.locator('time').all()) {
      await expect(time).toHaveCSS('white-space', 'nowrap')
    }
    await expect(page.locator('h1')).toHaveAttribute('lang', 'zh-CN')
    await expect(postBody(page)).toHaveAttribute('lang', 'zh-CN')
    const copyButton = postBody(page).getByRole('button', { name: 'Copy', exact: true })
    await expect(copyButton).toHaveAttribute('lang', 'en')
    await expect(page.getByRole('group', { name: 'Code, bash' })).toHaveAttribute('lang', 'en')
    await expect(postBody(page).locator('pre code')).toHaveAttribute('lang', 'zh-CN')
    await inlineToc(page).getByText('Contents', { exact: true }).click()
    await expect(inlineToc(page).locator('ul')).toHaveAttribute('lang', 'zh-CN')
    const nav = page.getByRole('navigation', { name: 'Previous and next posts' })
    await expect(nav.locator('p')).toHaveText([
      'Previous postNo earlier posts',
      'Next postNo newer posts',
    ])
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
      ),
    ).toBe(true)

    await page.setViewportSize({ width: 1280, height: 800 })
    await expect(page.locator('main').getByRole('navigation', { name: 'Contents' })).toBeVisible()
  })
})
