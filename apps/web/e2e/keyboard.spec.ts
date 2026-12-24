/**
 * Requirement: 邮箱密码登录 / 邮箱验证码注册并自动登录
 * Also proves: docs/baseline/design.md §7 (键盘、焦点、目标尺寸)
 *              docs/baseline/design.md §8 (prefers-reduced-motion)
 *              注销流程的可访问性与小屏表现 (Task 4.1)
 *
 * Uses e2e/support/stub.ts which starts a worker-scoped auth stub on port 4101
 * and resets it before each test.
 *
 * All interactions use page.keyboard only — no click() calls on interactive elements.
 */
import { test, expect } from './support/stub'
import type { Locator, Page } from '@playwright/test'
import { loginAs } from './support/session'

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
  // Then Enter submits; nickname empty → validation error → focus → nickname input
  // (nickname is validated before password, so nickname error fires first)
  await page.keyboard.press('Tab') // terms link
  await page.keyboard.press('Tab') // privacy link
  await page.keyboard.press('Tab') // submit
  await expect(submitBtn).toBeFocused()
  await page.keyboard.press('Enter')

  // Validation fails: nickname is empty; form focuses the nickname input
  const nicknameInput = page.getByLabel('昵称')
  await expect(nicknameInput).toBeFocused()

  // Type nickname, then Tab to password (assert focus)
  await page.keyboard.type('小艾')
  await page.keyboard.press('Tab')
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

// ─── 协议提示可被读屏读到：只用键盘处理未勾选的提示 ─────────────────────────────

test('协议提示可被读屏读到 / 只用键盘处理未勾选的提示', async ({ page, stub }) => {
  stub.setLegal({ version: '2026-12-03', terms: '<p>Terms</p>', privacy: '<p>Privacy</p>' })
  await page.goto('/register')

  const emailInput = page.getByLabel('邮箱')
  const getCodeBtn = page.getByRole('button', { name: '获取验证码' })
  const checkbox = page.getByRole('checkbox')

  const emailFocused = await tabUntilFocused(page, emailInput)
  expect(emailFocused, '邮箱输入框应在12次Tab内获得焦点').toBe(true)
  await page.keyboard.type('alice@example.com')

  await page.keyboard.press('Tab')
  await page.keyboard.press('Tab')
  await expect(getCodeBtn).toBeFocused()
  await page.keyboard.press('Enter')

  await expect(checkbox).toBeFocused()
  await expect(page.locator('main').getByRole('alert')).toContainText(
    '请先勾选同意《用户协议》和《隐私政策》',
  )

  await page.keyboard.press('Space')
  await expect(checkbox).toBeChecked()
  await expect(page.locator('main').getByRole('alert')).toHaveCount(0)

  await page.keyboard.press('Tab')
  await expect(page.getByRole('link', { name: '《用户协议》' })).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(page.getByRole('link', { name: '《隐私政策》' })).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(page.getByRole('button', { name: '注册并登录' })).toBeFocused()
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

// ─── 注销流程的可访问性与小屏表现 ─────────────────────────────────────────────

test('注销流程的可访问性与小屏表现 / 只用键盘完成注销', async ({ page, stub }) => {
  await loginAs(page, stub)
  await page.goto('/account')

  const entryBtn = page.getByRole('button', { name: '注销账号' })
  const heading = page.getByRole('heading', { name: '确认注销账号' })
  const cancelBtn = page.getByRole('button', { name: '取消' })
  const confirmBtn = page.getByRole('button', { name: '确认注销' })

  // Tab to entry button (header nav links come first; use maxTabs=25)
  const reached = await tabUntilFocused(page, entryBtn, 25)
  expect(reached, '注销账号 应在 25 次 Tab 内获得焦点').toBe(true)

  // Enter to open the confirmation panel
  await page.keyboard.press('Enter')

  // h2 「确认注销账号」 must receive focus (via useEffect)
  await expect(heading).toBeFocused()

  // Tab from h2 → 「取消」 (first interactive element in the panel)
  await page.keyboard.press('Tab')
  await expect(cancelBtn).toBeFocused()
  await expect(cancelBtn).toHaveCSS('outline-width', '2px')
  await expect(cancelBtn).toHaveCSS('outline-style', 'solid')

  // Tab from 「取消」 → 「确认注销」
  await page.keyboard.press('Tab')
  await expect(confirmBtn).toBeFocused()
  await expect(confirmBtn).toHaveCSS('outline-width', '2px')
  await expect(confirmBtn).toHaveCSS('outline-style', 'solid')

  // Enter to confirm deletion; expect redirect to home
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL('/?notice=account-deleted')
})

test('注销流程的可访问性与小屏表现 / 取消后焦点回到入口', async ({ page, stub }) => {
  await loginAs(page, stub)
  await page.goto('/account')

  const entryBtn = page.getByRole('button', { name: '注销账号' })
  const heading = page.getByRole('heading', { name: '确认注销账号' })
  const cancelBtn = page.getByRole('button', { name: '取消' })

  // Tab to entry button, Enter to open panel
  const reached = await tabUntilFocused(page, entryBtn, 25)
  expect(reached, '注销账号 应在 25 次 Tab 内获得焦点').toBe(true)
  await page.keyboard.press('Enter')

  // h2 must receive focus
  await expect(heading).toBeFocused()

  // Tab to 「取消」
  await page.keyboard.press('Tab')
  await expect(cancelBtn).toBeFocused()

  // Enter on 「取消」 — panel closes, focus returns to entry button
  await page.keyboard.press('Enter')
  await expect(heading).not.toBeVisible()
  await expect(entryBtn).toBeFocused()
})

test('注销流程的可访问性与小屏表现 / 失败提示会被读屏朗读', async ({ page, stub }) => {
  await loginAs(page, stub)
  await page.goto('/account')

  const entryBtn = page.getByRole('button', { name: '注销账号' })
  const heading = page.getByRole('heading', { name: '确认注销账号' })
  const confirmBtn = page.getByRole('button', { name: '确认注销' })

  // Open panel via keyboard
  const reached = await tabUntilFocused(page, entryBtn, 25)
  expect(reached, '注销账号 应在 25 次 Tab 内获得焦点').toBe(true)
  await page.keyboard.press('Enter')
  await expect(heading).toBeFocused()

  // Tab past 「取消」 to reach 「确认注销」
  await page.keyboard.press('Tab')
  await page.keyboard.press('Tab')
  await expect(confirmBtn).toBeFocused()

  // Make the next deleteAccount request fail with 500
  stub.failNext('deleteAccount', { status: 500 })

  // Enter to submit — failure alert must appear with role="alert"
  await page.keyboard.press('Enter')
  await expect(page.getByRole('alert').filter({ hasText: '注销失败，请稍后重试' })).toBeVisible()
})

// ─── 重置页的可访问性与外观：只用键盘完成重置 ─────────────────────────────────

test('重置页的可访问性与外观 / 只用键盘完成重置', async ({ page, stub }) => {
  stub.seedUser({ email: 'alice@example.com', password: 'Abc12345!', nickname: 'alice' })
  stub.issueCode('alice@example.com', '123456', 'reset_password')

  await page.goto('/forgot-password')

  const emailInput = page.getByLabel('邮箱')
  const codeInput = page.getByLabel('验证码')
  const getCodeBtn = page.getByRole('button', { name: '获取验证码' })
  const newPasswordInput = page.getByLabel('新密码')
  const toggleBtn = page.getByRole('button', { name: /显示密码|隐藏密码/ })
  const submitBtn = page.getByRole('button', { name: '重置密码' })

  // Tab from page start to email input, then fill
  const emailFocused = await tabUntilFocused(page, emailInput)
  expect(emailFocused, '邮箱输入框应在12次Tab内获得焦点').toBe(true)
  await page.keyboard.type('alice@example.com')

  // Tab to 验证码 input
  await page.keyboard.press('Tab')
  await expect(codeInput).toBeFocused()
  await expect(codeInput).toHaveCSS('outline-style', 'solid')
  await expect(codeInput).toHaveCSS('outline-width', '2px')
  await page.keyboard.type('123456')

  // Tab to 获取验证码 button
  await page.keyboard.press('Tab')
  await expect(getCodeBtn).toBeFocused()
  await expect(getCodeBtn).toHaveCSS('outline-style', 'solid')
  await expect(getCodeBtn).toHaveCSS('outline-width', '2px')

  // Tab to 新密码 input
  await page.keyboard.press('Tab')
  await expect(newPasswordInput).toBeFocused()
  await expect(newPasswordInput).toHaveCSS('outline-style', 'solid')
  await expect(newPasswordInput).toHaveCSS('outline-width', '2px')
  await page.keyboard.type('Newpass123')

  // Tab to 显示密码 toggle button
  await page.keyboard.press('Tab')
  await expect(toggleBtn).toBeFocused()
  await expect(toggleBtn).toHaveCSS('outline-style', 'solid')
  await expect(toggleBtn).toHaveCSS('outline-width', '2px')

  // Tab to 重置密码 submit button
  await page.keyboard.press('Tab')
  await expect(submitBtn).toBeFocused()
  await expect(submitBtn).toHaveCSS('outline-style', 'solid')
  await expect(submitBtn).toHaveCSS('outline-width', '2px')

  // Enter to submit; expect redirect to /login?reset=1
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL('/login?reset=1')
})

test('注销流程的可访问性与小屏表现 / 成功提示会被读屏朗读', async ({ page, stub }) => {
  await loginAs(page, stub)
  await page.goto('/account')

  const entryBtn = page.getByRole('button', { name: '注销账号' })
  const heading = page.getByRole('heading', { name: '确认注销账号' })
  const confirmBtn = page.getByRole('button', { name: '确认注销' })

  // Open panel via keyboard
  const reached = await tabUntilFocused(page, entryBtn, 25)
  expect(reached, '注销账号 应在 25 次 Tab 内获得焦点').toBe(true)
  await page.keyboard.press('Enter')
  await expect(heading).toBeFocused()

  // Tab past 「取消」 to reach 「确认注销」
  await page.keyboard.press('Tab')
  await page.keyboard.press('Tab')
  await expect(confirmBtn).toBeFocused()

  // Enter to confirm — success redirect and alert
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL('/?notice=account-deleted')
  await expect(
    page.getByRole('alert').filter({ hasText: '账号已注销，「我的秘书」账号也已一并注销。' }),
  ).toBeVisible()
})
