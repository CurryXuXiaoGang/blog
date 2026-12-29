import { test, expect, type Page, type Locator } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { signIn } from './auth'
import { clearPosts, seedPosts } from './seed'

type Scheme = 'light' | 'dark'

const PALETTE: Record<
  Scheme,
  {
    bg: string
    fg: string
    surface: string
    border: string
    fg2: string
    accent: string
    accentText: string
  }
> = {
  light: {
    bg: 'rgb(247, 248, 248)',
    fg: 'rgb(15, 16, 17)',
    surface: 'rgb(255, 255, 255)',
    border: 'rgb(230, 230, 230)',
    fg2: 'rgb(91, 96, 104)',
    accent: 'rgb(79, 106, 240)',
    accentText: 'rgb(63, 87, 212)',
  },
  dark: {
    bg: 'rgb(15, 16, 17)',
    fg: 'rgb(247, 248, 248)',
    surface: 'rgb(25, 26, 27)',
    border: 'rgb(35, 37, 42)',
    fg2: 'rgb(208, 214, 224)',
    accent: 'rgb(130, 150, 247)',
    accentText: 'rgb(130, 150, 247)',
  },
}

/** Emulate color scheme then navigate to home. */
async function openHome(page: Page, scheme: Scheme | 'no-preference'): Promise<void> {
  await page.emulateMedia({ colorScheme: scheme })
  await page.goto('/')
}

// ─── 外观跟随系统偏好 ───────────────────────────────────────────────────────

test('外观跟随系统偏好__系统为浅色时使用浅色配色', async ({ page }) => {
  await openHome(page, 'light')
  await expect(page.locator('html')).toHaveCSS('background-color', PALETTE.light.bg)
  await expect(page.locator('h1')).toHaveCSS('color', PALETTE.light.fg)
  // Why: color-scheme tells the browser to render scrollbars and built-in
  // controls in the matching scheme (docs/baseline/design.md §2.5).
  await expect(page.locator('html')).toHaveCSS('color-scheme', 'light dark')
})

test('外观跟随系统偏好__系统为深色时使用深色配色', async ({ page }) => {
  await openHome(page, 'dark')
  await expect(page.locator('html')).toHaveCSS('background-color', PALETTE.dark.bg)
  await expect(page.locator('h1')).toHaveCSS('color', PALETTE.dark.fg)
  await expect(page.locator('html')).toHaveCSS('color-scheme', 'light dark')
})

test('外观跟随系统偏好__未设置偏好时使用浅色', async ({ page }) => {
  await openHome(page, 'no-preference')
  await expect(page.locator('html')).toHaveCSS('background-color', PALETTE.light.bg)
  await expect(page.locator('h1')).toHaveCSS('color', PALETTE.light.fg)
})

test('外观跟随系统偏好__页面打开后偏好改变', async ({ page }) => {
  await openHome(page, 'light')
  // Change scheme without reloading — CSS media query must react.
  await page.emulateMedia({ colorScheme: 'dark' })
  await expect(page.locator('html')).toHaveCSS('background-color', PALETTE.dark.bg)
  await expect(page.locator('h1')).toHaveCSS('color', PALETTE.dark.fg)
})

test('外观跟随系统偏好__没有手动切换入口', async ({ page }) => {
  await openHome(page, 'light')
  // Guard: no button, switch, or link named after theme-toggle concepts.
  await expect(page.getByRole('button', { name: /主题|外观|浅色|深色/ })).toHaveCount(0)
  await expect(page.getByRole('switch', { name: /主题|外观|浅色|深色/ })).toHaveCount(0)
  await expect(page.getByRole('link', { name: /主题|外观|浅色|深色/ })).toHaveCount(0)
})

// ─── 配色取值 ──────────────────────────────────────────────────────────────────

test('配色取值__浅色下的页眉', async ({ page }) => {
  await openHome(page, 'light')
  const header = page.locator('header')
  await expect(header).toHaveCSS('background-color', PALETTE.light.surface)
  await expect(header).toHaveCSS('border-bottom-width', '1px')
  await expect(header).toHaveCSS('border-bottom-style', 'solid')
  await expect(header).toHaveCSS('border-bottom-color', PALETTE.light.border)
  await expect(page.getByRole('link', { name: 'curryxu' })).toHaveCSS('color', PALETTE.light.fg)
  await expect(
    page.getByRole('navigation', { name: '主导航' }).getByRole('link', { name: '博客' }),
  ).toHaveCSS('color', PALETTE.light.fg2)
})

test('配色取值__深色下的页眉', async ({ page }) => {
  await openHome(page, 'dark')
  const header = page.locator('header')
  await expect(header).toHaveCSS('background-color', PALETTE.dark.bg)
  await expect(header).toHaveCSS('border-bottom-width', '1px')
  await expect(header).toHaveCSS('border-bottom-style', 'solid')
  await expect(header).toHaveCSS('border-bottom-color', PALETTE.dark.border)
  await expect(page.getByRole('link', { name: 'curryxu' })).toHaveCSS('color', PALETTE.dark.fg)
  await expect(
    page.getByRole('navigation', { name: '主导航' }).getByRole('link', { name: '博客' }),
  ).toHaveCSS('color', PALETTE.dark.fg2)
})

test('配色取值__下载下拉与页眉同一底色', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await openHome(page, 'light')
  const button = page.getByRole('button', { name: '下载' })
  await button.click()
  const panel = page.locator(`[id="${await button.getAttribute('aria-controls')}"]`)
  await expect(panel).toHaveCSS('background-color', PALETTE.light.surface)
  await page.emulateMedia({ colorScheme: 'dark' })
  await expect(panel).toHaveCSS('background-color', PALETTE.dark.bg)
})

// ─── 页眉版式与主页一致 ─────────────────────────────────────────────────────

/** The five entries of the header navigation: four links and the 「下载」 button. */
const navItems = (page: Page) =>
  page.getByRole('navigation', { name: '主导航' }).locator(':scope > ul > li > :is(a, button)')

for (const { lang, out, signedIn } of [
  { lang: 'zh', out: '登录', signedIn: '账号' },
  { lang: 'en', out: 'Sign in', signedIn: 'Account' },
]) {
  test(`页眉导航入口与主页一致__「${out}」与「${signedIn}」占同样的位置`, async ({
    page,
    context,
    baseURL,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 })
    await context.addCookies([{ name: 'blog_lang', value: lang, url: baseURL! }])
    const header = page.getByRole('banner')
    const entry = (name: string) => header.getByRole('link', { name, exact: true })
    /** The left edges of the five entries and of the language button after them. */
    async function lefts(name: string) {
      await page.goto('/')
      await expect(entry(name)).toBeVisible()
      const controls = header.locator(
        'nav:visible > ul > li > :is(a, button), nav:visible + button',
      )
      await expect(controls).toHaveCount(6)
      return controls.evaluateAll((nodes) => nodes.map((n) => n.getBoundingClientRect().left))
    }

    const before = await lefts(out)
    await signIn(context, 'author')
    const after = await lefts(signedIn)

    for (const [index, left] of after.entries()) {
      expect(Math.abs(left - before[index]), `第 ${index + 1} 项`).toBeLessThanOrEqual(1)
    }
  })
}

test('页眉版式与主页一致__宽屏尺寸', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await openHome(page, 'light')
  // Why rounded: fonts and sub-pixel layout differ between macOS and Linux.
  const header = (await page.locator('header').boundingBox())!
  expect(Math.round(header.height), '页眉高').toBe(65)

  const siteName = page.getByRole('link', { name: 'curryxu' })
  await expect(siteName).toHaveCSS('font-size', '20px')
  await expect(siteName).toHaveCSS('line-height', '30px')
  expect(Math.round((await siteName.boundingBox())!.height), '站名高').toBe(48)

  const items = await navItems(page).all()
  expect(items).toHaveLength(5)
  for (const item of items) {
    await expect(item).toHaveCSS('font-size', '15px')
    await expect(item).toHaveCSS('line-height', '22.5px')
  }
  const boxes = await Promise.all(items.map(async (item) => (await item.boundingBox())!))
  expect(boxes.map((box) => Math.round(box.height))).toEqual([48, 48, 48, 48, 48])
  const gaps = boxes.slice(1).map((box, i) => Math.round(box.x - (boxes[i].x + boxes[i].width)))
  expect(gaps, '相邻项间距').toEqual([32, 32, 32, 32])
})

test('页眉版式与主页一致__在博客首页', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await openHome(page, 'light')
  await page.mouse.move(0, 400)
  const looks = await navItems(page).evaluateAll((nodes) =>
    nodes.map((n) => [getComputedStyle(n).color, getComputedStyle(n).textDecorationLine]),
  )
  expect(looks).toEqual(Array(5).fill([PALETTE.light.fg2, 'none']))
})

test.describe('页眉版式与主页一致__滚动', () => {
  test.beforeEach(() => {
    clearPosts()
    seedPosts([
      {
        slug: 'long',
        title: '长文样例',
        body: '一段正文。\n\n'.repeat(80),
        publishedAt: '2026-01-01T00:00:00Z',
      },
    ])
  })
  test.afterEach(() => clearPosts())

  test('页眉随页面滚走', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 })
    await page.goto('/posts/long/')
    // Why the role: the article has a <header> of its own; only the site's is the banner.
    await expect(page.getByRole('banner')).toBeInViewport()
    await page.evaluate(() => window.scrollTo(0, 400))
    await expect(page.getByRole('banner')).not.toBeInViewport()
  })
})

// ─── 文字与控件边界对比度 ────────────────────────────────────────────────────

test('文字与控件边界对比度__浅色首页的文字对比度达标', async ({ page }) => {
  await openHome(page, 'light')
  const { violations } = await new AxeBuilder({ page }).withRules(['color-contrast']).analyze()
  const selectors = violations.flatMap((v) => v.nodes.map((n) => n.target.join(' ')))
  expect(violations, `对比度违规节点：${selectors.join(', ')}`).toHaveLength(0)
})

test('文字与控件边界对比度__深色首页的文字对比度达标', async ({ page }) => {
  await openHome(page, 'dark')
  const { violations } = await new AxeBuilder({ page }).withRules(['color-contrast']).analyze()
  const selectors = violations.flatMap((v) => v.nodes.map((n) => n.target.join(' ')))
  expect(violations, `对比度违规节点：${selectors.join(', ')}`).toHaveLength(0)
})

// ─── 键盘焦点可见 ───────────────────────────────────────────────────────────

/** Press Tab until `locator` is document.activeElement; max 5 presses. */
async function tabUntilFocused(page: Page, locator: Locator): Promise<boolean> {
  for (let i = 0; i < 5; i++) {
    await page.keyboard.press('Tab')
    // Why: :focus pseudo-class is not queryable via CSS in Playwright; compare
    // DOM references instead.
    if (await locator.evaluate((el) => el === document.activeElement)) return true
  }
  return false
}

test('键盘焦点可见__浅色下的焦点环', async ({ page }) => {
  await openHome(page, 'light')
  const navLink = page
    .getByRole('navigation', { name: '主导航' })
    .getByRole('link', { name: '博客' })
  expect(await tabUntilFocused(page, navLink), '「博客」链接在5次Tab内未获得焦点').toBe(true)
  await expect(navLink).toHaveCSS('outline-style', 'solid')
  await expect(navLink).toHaveCSS('outline-width', '2px')
  await expect(navLink).toHaveCSS('outline-offset', '2px')
  await expect(navLink).toHaveCSS('outline-color', PALETTE.light.accent)
})

test('键盘焦点可见__深色下的焦点环', async ({ page }) => {
  await openHome(page, 'dark')
  const navLink = page
    .getByRole('navigation', { name: '主导航' })
    .getByRole('link', { name: '博客' })
  expect(await tabUntilFocused(page, navLink), '「博客」链接在5次Tab内未获得焦点').toBe(true)
  await expect(navLink).toHaveCSS('outline-style', 'solid')
  await expect(navLink).toHaveCSS('outline-width', '2px')
  await expect(navLink).toHaveCSS('outline-offset', '2px')
  await expect(navLink).toHaveCSS('outline-color', PALETTE.dark.accent)
})

test('键盘焦点可见__第一次按 Tab 键出现「跳到正文」', async ({ page }) => {
  await openHome(page, 'light')
  await page.keyboard.press('Tab')
  const skipLink = page.getByRole('link', { name: '跳到正文' })
  await expect(skipLink).toBeInViewport()
  await expect(skipLink).toHaveCSS('outline-style', 'solid')
  await expect(skipLink).toHaveCSS('outline-width', '2px')
  await expect(skipLink).toHaveCSS('outline-color', PALETTE.light.accent)
})

// ─── 链接可辨识 ─────────────────────────────────────────────────────────────────

test('链接可辨识__正文链接始终带下划线', async ({ page }) => {
  await openHome(page, 'light')
  // Why: the home page has no body link, so inject a probe paragraph to observe one.
  await page.evaluate(() => {
    const main = document.querySelector('main')!
    const p = document.createElement('p')
    p.innerHTML = '<a href="#probe">正文链接</a>'
    main.appendChild(p)
  })
  const link = page.locator('main a[href="#probe"]')
  // Light scheme: underline with accent-text colour.
  await expect(link).toHaveCSS('text-decoration-line', 'underline')
  await expect(link).toHaveCSS('color', PALETTE.light.accentText)
  // Hover: colour unchanged, underline thickness bumped to 2px (docs/baseline/design.md §5).
  await link.hover()
  await expect(link).toHaveCSS('color', PALETTE.light.accentText)
  await expect(link).toHaveCSS('text-decoration-thickness', '2px')
  // Switch to dark: underline persists, colour switches to dark accent-text.
  await page.emulateMedia({ colorScheme: 'dark' })
  await expect(link).toHaveCSS('text-decoration-line', 'underline')
  await expect(link).toHaveCSS('color', PALETTE.dark.accentText)
})

test('链接可辨识__导航链接悬停时出现下划线', async ({ page }) => {
  await openHome(page, 'light')
  const navLink = page
    .getByRole('navigation', { name: '主导航' })
    .getByRole('link', { name: '博客' })
  // Move mouse away so the link is not in hover state.
  await page.mouse.move(0, 400)
  await expect(navLink).toHaveCSS('text-decoration-line', 'none')
  // Hover reveals underline (docs/baseline/design.md §5).
  await navLink.hover()
  await expect(navLink).toHaveCSS('text-decoration-line', 'underline')
})

test('链接可辨识__导航链接悬停时文字变为前景色', async ({ page }) => {
  await openHome(page, 'light')
  const navLink = page
    .getByRole('navigation', { name: '主导航' })
    .getByRole('link', { name: '博客' })
  await page.mouse.move(0, 400)
  await expect(navLink).toHaveCSS('color', PALETTE.light.fg2)
  await navLink.hover()
  await expect(navLink).toHaveCSS('color', PALETTE.light.fg)
  await page.emulateMedia({ colorScheme: 'dark' })
  await expect(navLink).toHaveCSS('color', PALETTE.dark.fg)
})

test('链接可辨识__导航链接键盘聚焦时出现下划线', async ({ page }) => {
  await openHome(page, 'light')
  const navLink = page
    .getByRole('navigation', { name: '主导航' })
    .getByRole('link', { name: '博客' })
  // Before focus: no underline at rest.
  await expect(navLink).toHaveCSS('text-decoration-line', 'none')
  // Tab to the nav link; underline appears on keyboard focus (docs/baseline/design.md §5).
  expect(await tabUntilFocused(page, navLink), '「博客」链接在5次Tab内未获得焦点').toBe(true)
  await expect(navLink).toHaveCSS('text-decoration-line', 'underline')
  await expect(navLink).toHaveCSS('outline-width', '2px')
  await expect(navLink).toHaveCSS('color', PALETTE.light.fg)
})

// ─── 层级不靠阴影与渐变 ─────────────────────────────────────────────────────

/** Walk every element and return any that have box-shadow, text-shadow, or background-image. */
async function findShadowsAndGradients(
  page: Page,
): Promise<Array<{ tag: string; prop: string; value: string }>> {
  return page.evaluate((): Array<{ tag: string; prop: string; value: string }> => {
    const result: Array<{ tag: string; prop: string; value: string }> = []
    document.querySelectorAll('*').forEach((el) => {
      const s = window.getComputedStyle(el)
      if (s.boxShadow !== 'none')
        result.push({ tag: el.tagName, prop: 'box-shadow', value: s.boxShadow })
      if (s.textShadow !== 'none')
        result.push({ tag: el.tagName, prop: 'text-shadow', value: s.textShadow })
      if (s.backgroundImage !== 'none')
        result.push({ tag: el.tagName, prop: 'background-image', value: s.backgroundImage })
    })
    return result
  })
}

test('层级不靠阴影与渐变__浅色首页没有阴影与渐变', async ({ page }) => {
  await openHome(page, 'light')
  const violations = await findShadowsAndGradients(page)
  expect(violations, `检测到阴影或渐变：${JSON.stringify(violations)}`).toHaveLength(0)
})

test('层级不靠阴影与渐变__深色首页没有阴影与渐变', async ({ page }) => {
  await openHome(page, 'dark')
  const violations = await findShadowsAndGradients(page)
  expect(violations, `检测到阴影或渐变：${JSON.stringify(violations)}`).toHaveLength(0)
})

// ─── 字号、字重与行高 ─────────────────────────────────────────────────────

test('字号、字重与行高__界面正文的字号与行高', async ({ page }) => {
  await openHome(page, 'light')
  const p = page.locator('main p').first()
  await expect(p).toHaveCSS('font-size', '15px')
  await expect(p).toHaveCSS('line-height', '22.5px')
  await expect(p).toHaveCSS('font-weight', '400')
})

test('字号、字重与行高__标题与站名的字号与字体', async ({ page }) => {
  await openHome(page, 'light')
  const h1 = page.locator('h1')
  await expect(h1).toHaveCSS('font-size', '32px')
  await expect(h1).toHaveCSS('font-weight', '600')
  await expect(h1).toHaveCSS('line-height', '38.4px')
  // font-family must use system sans-serif stack, not a web font (docs/baseline/design.md §3).
  const h1FontFamily = await h1.evaluate((el) => window.getComputedStyle(el).fontFamily)
  expect(h1FontFamily).toContain('sans-serif')
  expect(h1FontFamily).not.toContain('monospace')
  const siteNameFontFamily = await page
    .getByRole('link', { name: 'curryxu' })
    .evaluate((el) => window.getComputedStyle(el).fontFamily)
  expect(siteNameFontFamily).toContain('sans-serif')
  expect(siteNameFontFamily).not.toContain('monospace')
})

test('字号、字重与行高__字号随根字号缩放', async ({ page }) => {
  await openHome(page, 'light')
  // Override root font-size; rem-based tokens must reflow.
  await page.evaluate(() => {
    document.documentElement.style.fontSize = '20px'
  })
  await expect(page.locator('main p').first()).toHaveCSS('font-size', '18.75px')
})

test('字号、字重与行高__不请求字体文件', async ({ page }) => {
  const fontRequests: string[] = []
  // Why: listener must be registered before navigation starts.
  page.on('request', (req) => {
    if (req.resourceType() === 'font') fontRequests.push(req.url())
  })
  await openHome(page, 'light')
  expect(fontRequests, `检测到字体请求：${fontRequests.join(', ')}`).toHaveLength(0)
})

test('字号、字重与行高__320px 宽放大根字号后无横向滚动', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 })
  await openHome(page, 'light')
  // Override root font-size; layout must not overflow at this narrow viewport.
  await page.evaluate(() => {
    document.documentElement.style.fontSize = '20px'
  })
  const noScroll = await page.evaluate(
    () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
  )
  expect(noScroll, '320px 视口放大根字号后出现横向滚动').toBe(true)
})
