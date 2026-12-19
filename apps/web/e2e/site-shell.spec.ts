import { test, expect, type Page, type Locator } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'

// Shared types and helpers — Task 5–9 import these verbatim.

export type Scheme = 'light' | 'dark'

export const PALETTE: Record<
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
export async function openHome(page: Page, scheme: Scheme | 'no-preference'): Promise<void> {
  await page.emulateMedia({ colorScheme: scheme })
  await page.goto('/')
}

// ─── 外观跟随系统偏好 ───────────────────────────────────────────────────────

test('外观跟随系统偏好__系统为浅色时使用浅色配色', async ({ page }) => {
  await openHome(page, 'light')
  await expect(page.locator('html')).toHaveCSS('background-color', PALETTE.light.bg)
  await expect(page.locator('h1')).toHaveCSS('color', PALETTE.light.fg)
  // Why: color-scheme tells the browser to render scrollbars and built-in
  // controls in the matching scheme (design.md §2.1).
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
    page.getByRole('navigation', { name: '主导航' }).getByRole('link', { name: '首页' }),
  ).toHaveCSS('color', PALETTE.light.fg2)
})

test('配色取值__深色下的页眉', async ({ page }) => {
  await openHome(page, 'dark')
  const header = page.locator('header')
  await expect(header).toHaveCSS('background-color', PALETTE.dark.surface)
  await expect(header).toHaveCSS('border-bottom-width', '1px')
  await expect(header).toHaveCSS('border-bottom-style', 'solid')
  await expect(header).toHaveCSS('border-bottom-color', PALETTE.dark.border)
  await expect(page.getByRole('link', { name: 'curryxu' })).toHaveCSS('color', PALETTE.dark.fg)
  await expect(
    page.getByRole('navigation', { name: '主导航' }).getByRole('link', { name: '首页' }),
  ).toHaveCSS('color', PALETTE.dark.fg2)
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
    .getByRole('link', { name: '首页' })
  expect(await tabUntilFocused(page, navLink), '「首页」链接在5次Tab内未获得焦点').toBe(true)
  await expect(navLink).toHaveCSS('outline-style', 'solid')
  await expect(navLink).toHaveCSS('outline-width', '2px')
  await expect(navLink).toHaveCSS('outline-offset', '2px')
  await expect(navLink).toHaveCSS('outline-color', PALETTE.light.accent)
})

test('键盘焦点可见__深色下的焦点环', async ({ page }) => {
  await openHome(page, 'dark')
  const navLink = page
    .getByRole('navigation', { name: '主导航' })
    .getByRole('link', { name: '首页' })
  expect(await tabUntilFocused(page, navLink), '「首页」链接在5次Tab内未获得焦点').toBe(true)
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
  await expect(skipLink).toHaveCSS('outline-width', '2px')
  await expect(skipLink).toHaveCSS('outline-color', PALETTE.light.accent)
})

// ─── 链接可辨识 ─────────────────────────────────────────────────────────────────

test('链接可辨识__正文链接始终带下划线', async ({ page }) => {
  await openHome(page, 'light')
  // Inject a probe paragraph so we can observe a plain body link (design.md §16).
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
  // Hover: colour unchanged, underline thickness bumped to 2px (design.md §5, D9).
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
    .getByRole('link', { name: '首页' })
  // Move mouse away so the link is not in hover state.
  await page.mouse.move(0, 400)
  await expect(navLink).toHaveCSS('text-decoration-line', 'none')
  // Hover reveals underline (design.md §5, D9).
  await navLink.hover()
  await expect(navLink).toHaveCSS('text-decoration-line', 'underline')
})

test('链接可辨识__导航链接键盘聚焦时出现下划线', async ({ page }) => {
  await openHome(page, 'light')
  const navLink = page
    .getByRole('navigation', { name: '主导航' })
    .getByRole('link', { name: '首页' })
  // Before focus: no underline at rest.
  await expect(navLink).toHaveCSS('text-decoration-line', 'none')
  // Tab to the nav link; underline appears on keyboard focus (design.md §5, D9).
  expect(await tabUntilFocused(page, navLink), '「首页」链接在5次Tab内未获得焦点').toBe(true)
  await expect(navLink).toHaveCSS('text-decoration-line', 'underline')
  await expect(navLink).toHaveCSS('outline-width', '2px')
})
