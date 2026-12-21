/**
 * Requirement: 邮箱密码登录 / 邮箱验证码注册并自动登录
 * Also proves: docs/baseline/design.md §7 (键盘、焦点、目标尺寸)
 *              docs/baseline/design.md §8 (prefers-reduced-motion)
 *
 * Uses e2e/support/stub.ts which starts a worker-scoped auth stub on port 4101
 * and resets it before each test.
 *
 * All interactions use page.keyboard only — no click() calls on interactive elements.
 */
import { test, expect } from './support/stub'
import type { Locator, Page } from '@playwright/test'

/** Tab forward until `locator` is the active element; maximum `maxTabs` presses. */
async function tabUntilFocused(page: Page, locator: Locator, maxTabs = 12): Promise<boolean> {
  for (let i = 0; i < maxTabs; i++) {
    await page.keyboard.press('Tab')
    if (await locator.evaluate((el) => el === document.activeElement)) return true
  }
  return false
}

// ─── 邮箱密码登录：只用键盘完成登录 ──────────────────────────────────────────

test('邮箱密码登录 / 只用键盘完成登录', async ({ page, stub }) => {
  stub.seedUser({ email: 'alice@example.com', password: 'Abc12345!', nickname: 'alice' })
  await page.goto('/login')

  const emailInput = page.getByLabel('邮箱')
  const passwordInput = page.getByLabel('密码')
  const submitBtn = page.getByRole('button', { name: '登录' })

  // Tab from page start to the email input
  const emailFocused = await tabUntilFocused(page, emailInput)
  expect(emailFocused, '邮箱输入框应在12次Tab内获得焦点').toBe(true)

  // Type email (keyboard typing, not fill/click)
  await page.keyboard.type('alice@example.com')

  // Tab to password
  await page.keyboard.press('Tab')
  await expect(passwordInput).toBeFocused()
  await page.keyboard.type('Abc12345!')

  // Tab past the toggle button to reach the submit button
  await page.keyboard.press('Tab') // toggle "显示密码"
  await page.keyboard.press('Tab') // submit "登录"
  await expect(submitBtn).toBeFocused()

  // Enter to submit
  await page.keyboard.press('Enter')
  await expect(page).not.toHaveURL('/login')
})

// ─── 邮箱验证码注册并自动登录：只用键盘完成注册 ──────────────────────────────

test('邮箱验证码注册并自动登录 / 只用键盘完成注册', async ({ page, stub }) => {
  stub.setLegal({ version: '2026-12-03', terms: '<p>Terms</p>', privacy: '<p>Privacy</p>' })
  // Pre-issue the code so the form can be submitted without polling an email inbox
  stub.issueCode('alice@example.com', '123456')

  await page.goto('/register')

  const emailInput = page.getByLabel('邮箱')
  const codeInput = page.getByLabel('验证码')
  const getCodeBtn = page.getByRole('button', { name: '获取验证码' })
  const checkbox = page.getByRole('checkbox')
  const submitBtn = page.getByRole('button', { name: '注册并登录' })

  // Tab to email
  const emailFocused = await tabUntilFocused(page, emailInput)
  expect(emailFocused, '邮箱输入框应在12次Tab内获得焦点').toBe(true)
  await page.keyboard.type('alice@example.com')

  // Tab to code input, fill the pre-issued code
  await page.keyboard.press('Tab')
  await expect(codeInput).toBeFocused()
  await page.keyboard.type('123456')

  // Tab to get-code button, press Enter
  // This triggers handleSendCode; since agreed=false, focus is moved to checkbox
  await page.keyboard.press('Tab')
  await expect(getCodeBtn).toBeFocused()
  await page.keyboard.press('Enter')

  // Form moves focus to checkbox (agreed error fires first)
  await expect(checkbox).toBeFocused()

  // Space to tick the checkbox
  await page.keyboard.press('Space')
  await expect(checkbox).toBeChecked()

  // Tab forward: terms link, privacy link, submit button
  // Then Enter submits; password empty → validation error → focus → password input
  await page.keyboard.press('Tab') // terms link
  await page.keyboard.press('Tab') // privacy link
  await page.keyboard.press('Tab') // submit
  await expect(submitBtn).toBeFocused()
  await page.keyboard.press('Enter')

  // Validation fails: password is empty; form focuses the password input
  const passwordInput = page.getByLabel('密码')
  await expect(passwordInput).toBeFocused()

  // Fill password and re-Tab through the remaining fields to submit
  await page.keyboard.type('Abc12345!')
  await page.keyboard.press('Tab') // toggle
  await page.keyboard.press('Tab') // checkbox (already checked)
  await page.keyboard.press('Tab') // terms link
  await page.keyboard.press('Tab') // privacy link
  await page.keyboard.press('Tab') // submit
  await expect(submitBtn).toBeFocused()
  await page.keyboard.press('Enter')

  // Successful registration redirects away from /register
  await expect(page).not.toHaveURL('/register')
})

// ─── 焦点环始终可见 ───────────────────────────────────────────────────────────

test('邮箱密码登录 / 焦点环始终可见', async ({ page }) => {
  await page.goto('/login')

  const emailInput = page.getByLabel('邮箱')
  const submitBtn = page.getByRole('button', { name: '登录' })

  // Tab to email input and check focus ring
  const emailFocused = await tabUntilFocused(page, emailInput)
  expect(emailFocused, '邮箱输入框应获得焦点').toBe(true)
  await expect(emailInput).toHaveCSS('outline-style', 'solid')
  await expect(emailInput).toHaveCSS('outline-width', '2px')

  // Tab past password and toggle to reach the submit button
  await page.keyboard.press('Tab') // password
  await page.keyboard.press('Tab') // toggle
  await page.keyboard.press('Tab') // submit
  await expect(submitBtn).toBeFocused()
  await expect(submitBtn).toHaveCSS('outline-style', 'solid')
  await expect(submitBtn).toHaveCSS('outline-width', '2px')
})

// ─── prefers-reduced-motion: 无过渡动画 ──────────────────────────────────────

test('邮箱密码登录 / prefers-reduced-motion 时没有过渡动画', async ({ page }) => {
  // Emulate reduced motion before navigation so the CSS media query applies on load
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/login')

  // Submit button uses transition: background var(--motion-fast) ...
  // With --motion-fast: 0ms (via globals.css media query), duration must be 0s
  const submitBtn = page.getByRole('button', { name: '登录' })
  const duration = await submitBtn.evaluate((el) => window.getComputedStyle(el).transitionDuration)
  expect(duration, '登录按钮过渡时长在 reduced-motion 下必须为 0s').toBe('0s')
})

test('邮箱验证码注册并自动登录 / prefers-reduced-motion 时没有过渡动画', async ({ page, stub }) => {
  stub.setLegal({ version: '2026-12-03', terms: '<p>T</p>', privacy: '<p>P</p>' })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/register')

  const getCodeBtn = page.getByRole('button', { name: '获取验证码' })
  const submitBtn = page.getByRole('button', { name: '注册并登录' })

  const getCodeDuration = await getCodeBtn.evaluate(
    (el) => window.getComputedStyle(el).transitionDuration,
  )
  expect(getCodeDuration, '获取验证码按钮过渡时长在 reduced-motion 下必须为 0s').toBe('0s')

  const submitDuration = await submitBtn.evaluate(
    (el) => window.getComputedStyle(el).transitionDuration,
  )
  expect(submitDuration, '注册并登录按钮过渡时长在 reduced-motion 下必须为 0s').toBe('0s')
})

// ─── 可点击元素不小于 24 × 24 CSS px ─────────────────────────────────────────

test('邮箱密码登录 / 页眉与表单里的可点击元素不小于 24 × 24 CSS px', async ({ page }) => {
  await page.goto('/login')

  async function assertMinSize(locator: Locator, label: string): Promise<void> {
    const box = await locator.boundingBox()
    expect(box, `${label}: must be rendered`).toBeTruthy()
    expect(box!.width, `${label}: width ≥ 24px`).toBeGreaterThanOrEqual(24)
    expect(box!.height, `${label}: height ≥ 24px`).toBeGreaterThanOrEqual(24)
  }

  // Header interactive elements
  await assertMinSize(page.getByRole('link', { name: 'curryxu' }), 'site name link')
  await assertMinSize(
    page.getByRole('navigation', { name: '主导航' }).getByRole('link', { name: '首页' }),
    '首页 nav link',
  )
  await assertMinSize(
    page.getByRole('navigation', { name: '主导航' }).getByRole('link', { name: '账号' }),
    '账号 nav link',
  )

  // Form interactive elements
  await assertMinSize(page.getByLabel('邮箱'), 'email input')
  await assertMinSize(page.getByLabel('密码'), 'password input')
  await assertMinSize(page.getByRole('button', { name: /显示密码|隐藏密码/ }), 'password toggle')
  await assertMinSize(page.getByRole('button', { name: '登录' }), 'submit button')
})
