/**
 * e2e tests for the article page (post-reading).
 */
import { test, expect, type Locator, type Page } from '@playwright/test'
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
const inlineToc = (page: Page) => page.locator('main details')
const asideToc = (page: Page) => page.locator('main').getByRole('navigation', { name: '目录' })
const siblings = (page: Page) => page.getByRole('navigation', { name: '上一篇与下一篇' })
const copy = (page: Page) => page.getByRole('button', { name: '复制' })

async function box(locator: Locator) {
  const result = await locator.boundingBox()
  expect(result).not.toBeNull()
  return result!
}

// ─── 文章页内容 ────────────────────────────────────────────────────────────────

test('文章页内容 / 标题、日期、阅读时长与正文', async ({ page }) => {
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

for (const scheme of ['light', 'dark'] as const) {
  test(`文章页内容 / 正文左对齐且不加卡片底 — ${scheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme })
    await page.setViewportSize({ width: 1280, height: 800 })
    await open(page, WITH_TOC)

    const siteX = (await box(page.getByRole('link', { name: 'curryxu' }))).x
    for (const part of [page.locator('h1'), postBody(page)]) {
      expect(Math.abs((await box(part)).x - siteX)).toBeLessThanOrEqual(1)
    }
    expect((await box(postBody(page))).width).toBeLessThanOrEqual(42 * 16)
    for (const part of [page.locator('main article'), postBody(page)]) {
      await expect(part).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
      for (const side of ['top', 'right', 'bottom', 'left']) {
        await expect(part).toHaveCSS(`border-${side}-width`, '0px')
      }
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
    expect(toc.width).toBe(16 * 16)
    await expect(asideToc(page)).toHaveCSS('background-color', PALETTE.light.surface)
    await expect(asideToc(page)).toHaveCSS('border-top-color', PALETTE.light.border)
    await expect(asideToc(page)).toHaveCSS('border-radius', '12px')
  })
}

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

test('文章页内容 / 正文带控制字符时原样显示，页面接管时不报错', async ({ page, context }) => {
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
    const header = page.locator('main header p')
    await expect(header).toHaveText(
      /^Published 2026-12-20( · Updated \d{4}-\d{2}-\d{2})? · \d+ min read$/,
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
