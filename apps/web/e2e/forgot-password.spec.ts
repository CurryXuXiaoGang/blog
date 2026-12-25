/**
 * e2e tests for the /forgot-password page and login-page entry.
 * Proves: 登录页提供忘记密码入口 / 忘记密码页的内容与访问
 *        发送重置密码验证码 / 重置流程不泄露邮箱是否已注册（发码侧）
 *        重置页的提示就近显示并在小屏可见 / 获取验证码的提示紧邻按钮所在行
 *
 * Uses e2e/support/stub.ts which starts a worker-scoped auth stub on port 4101
 * and resets it before each test.
 */
import { test, expect } from './support/stub'
import type { Page, Locator } from '@playwright/test'
import { loginAs } from './support/session'
import { RESET_CODE_SENT_MESSAGE, RESET_DONE_MESSAGE } from '../src/features/account/reset-copy'

// ── Scroll helpers ────────────────────────────────────────────────────────────

/** Scrolls the page so the button's bottom edge is exactly 8 px above the viewport bottom,
 *  then asserts the precondition (within 1 px tolerance). */
async function scrollButtonBottomTo8pxAboveViewportBottom(page: Page, button: Locator) {
  const scrollAmount = await button.evaluate((el) => {
    const rect = el.getBoundingClientRect()
    const target = window.innerHeight - 8
    return rect.bottom - target
  })
  if (scrollAmount !== 0) {
    await page.evaluate((amount: number) => window.scrollBy(0, amount), scrollAmount)
  }
  const bottom = await button.evaluate((el) => el.getBoundingClientRect().bottom)
  const innerHeight = await page.evaluate(() => window.innerHeight)
  expect(Math.abs(bottom - (innerHeight - 8))).toBeLessThanOrEqual(1)
}

/** Polls scrollY until it has not changed for 500 ms. */
async function waitForScrollStop(page: Page) {
  let lastY = await page.evaluate(() => window.scrollY)
  for (;;) {
    await page.waitForTimeout(500)
    const currentY = await page.evaluate(() => window.scrollY)
    if (currentY === lastY) return
    lastY = currentY
  }
}

const LOGIN_PATH = '/login'
const FORGOT_PATH = '/forgot-password'

// ─── 登录页提供忘记密码入口 / 入口保留来源页 ─────────────────────────────────────

test('登录页提供忘记密码入口 / 入口保留来源页', async ({ page }) => {
  await page.goto(`${LOGIN_PATH}?next=%2Faccount`)
  const link = page.getByRole('link', { name: '忘记密码？' })
  await expect(link).toBeVisible()
  await link.click()
  await expect(page).toHaveURL(`${FORGOT_PATH}?next=%2Faccount`)
})

// ─── 登录页提供忘记密码入口 / 不合法的 next 不被带到重置页 ──────────────────────────

test('登录页提供忘记密码入口 / 不合法的 next 不被带到重置页', async ({ page }) => {
  await page.goto(`${LOGIN_PATH}?next=https%3A%2F%2Fevil.example%2F`)
  const link = page.getByRole('link', { name: '忘记密码？' })
  await expect(link).toBeVisible()
  await expect(link).toHaveAttribute('href', FORGOT_PATH)
})

// ─── 忘记密码页的内容与访问 / 访客看到的重置表单 ────────────────────────────────────

test('忘记密码页的内容与访问 / 访客看到的重置表单', async ({ page }) => {
  await page.goto(FORGOT_PATH)

  // h1
  await expect(page.getByRole('heading', { level: 1, name: '重置密码' })).toBeVisible()

  // Three inputs in order
  const emailInput = page.getByLabel('邮箱', { exact: true })
  const codeInput = page.getByLabel('验证码', { exact: true })
  const newPasswordInput = page.getByLabel('新密码', { exact: true })
  await expect(emailInput).toBeVisible()
  await expect(codeInput).toBeVisible()
  await expect(newPasswordInput).toBeVisible()

  // No checkbox
  await expect(page.getByRole('checkbox')).toHaveCount(0)

  // Buttons present
  await expect(page.getByRole('button', { name: '获取验证码' })).toBeVisible()
  await expect(page.getByRole('button', { name: '重置密码' })).toBeVisible()

  // Show/hide password toggle
  await expect(page.getByRole('button', { name: '显示密码' })).toBeVisible()

  // 返回登录 link
  const backLink = page.getByRole('link', { name: '返回登录' })
  await expect(backLink).toBeVisible()
  await expect(backLink).toHaveAttribute('href', LOGIN_PATH)
})

// ─── 忘记密码页的内容与访问 / 返回登录保留来源页 ────────────────────────────────────

test('忘记密码页的内容与访问 / 返回登录保留来源页', async ({ page }) => {
  await page.goto(`${FORGOT_PATH}?next=%2Faccount`)
  await page.getByRole('link', { name: '返回登录' }).click()
  await expect(page).toHaveURL(`${LOGIN_PATH}?next=%2Faccount`)
})

// ─── 忘记密码页的内容与访问 / 已登录用户访问重置页 ───────────────────────────────────

test('忘记密码页的内容与访问 / 已登录用户访问重置页', async ({ page, stub }) => {
  await loginAs(page, stub)
  await page.goto(`${FORGOT_PATH}?next=%2Faccount`)
  await expect(page).toHaveURL('/account')
  await expect(page.getByRole('button', { name: '重置密码' })).toHaveCount(0)
})

test('忘记密码页的内容与访问 / 已登录用户访问重置页且没有 next', async ({ page, stub }) => {
  await loginAs(page, stub)
  await page.goto(FORGOT_PATH)
  await expect(page).toHaveURL('/')
  await expect(page.getByRole('button', { name: '重置密码' })).toHaveCount(0)
})

// ─── 发送重置密码验证码 / 发送成功后进入冷却 ─────────────────────────────────────

test('发送重置密码验证码 / 发送成功后进入冷却', async ({ page, stub }) => {
  stub.seedUser({ email: 'alice@example.com', password: 'Abc12345!' })

  await page.goto(FORGOT_PATH)
  await page.getByLabel('邮箱', { exact: true }).fill('alice@example.com')
  await page.getByRole('button', { name: '获取验证码' }).click()

  // Success message appears
  await expect(page.locator('main').getByText(RESET_CODE_SENT_MESSAGE)).toBeVisible()

  // Button shows cooldown
  await expect(page.getByRole('button', { name: '60 秒后重发' })).toBeDisabled()

  // Stub received correct request
  const req = stub.requests.find((r) => r.op === 'sendCode')
  expect(req).toBeDefined()
  const body = req!.body as Record<string, unknown>
  expect(body['email']).toBe('alice@example.com')
  expect(body['purpose']).toBe('reset_password')
})

// ─── 发送重置密码验证码 / 请求过于频繁 ──────────────────────────────────────────

test('发送重置密码验证码 / 请求过于频繁', async ({ page, stub }) => {
  stub.failNext('sendCode', {
    status: 429,
    body: {
      statusCode: 429,
      message: '发送太频繁，请 40 秒后再试',
      retryAfterSeconds: 40,
    },
  })

  await page.goto(FORGOT_PATH)
  await page.getByLabel('邮箱', { exact: true }).fill('alice@example.com')
  await page.getByRole('button', { name: '获取验证码' }).click()

  // Alert appears with correct text
  const alert = page.locator('main').getByRole('alert')
  await expect(alert).toHaveCount(1)
  await expect(alert).toContainText('发送太频繁，请 40 秒后再试')

  // Button shows cooldown
  await expect(page.getByRole('button', { name: '40 秒后重发' })).toBeDisabled()

  // Alert is within 40px of the .codeRow bottom edge
  const gap = await page.evaluate(() => {
    const btn = Array.from(document.querySelectorAll('button')).find((el) =>
      el.textContent?.includes('秒后重发'),
    ) as HTMLElement | undefined
    const codeRow = btn?.parentElement as HTMLElement | undefined
    const alertEl = document.querySelector('[role="alert"]') as HTMLElement | null
    if (!codeRow || !alertEl) return -1
    const { bottom: rowBottom } = codeRow.getBoundingClientRect()
    const { top: alertTop } = alertEl.getBoundingClientRect()
    return alertTop - rowBottom
  })
  expect(gap).toBeGreaterThanOrEqual(0)
  expect(gap).toBeLessThanOrEqual(40)
})

// ─── 发送重置密码验证码 / 每小时发送次数用尽 ─────────────────────────────────────

test('发送重置密码验证码 / 每小时发送次数用尽', async ({ page, stub }) => {
  stub.failNext('sendCode', {
    status: 429,
    body: {
      statusCode: 429,
      message: '该邮箱发送验证码次数过多，请稍后再试',
      retryAfterSeconds: 1800,
    },
  })

  await page.goto(FORGOT_PATH)
  await page.getByLabel('邮箱', { exact: true }).fill('alice@example.com')
  await page.getByRole('button', { name: '获取验证码' }).click()

  await expect(page.locator('main').getByRole('alert')).toContainText(
    '该邮箱发送验证码次数过多，请稍后再试',
  )
  await expect(page.getByRole('button', { name: '获取验证码' })).not.toBeDisabled()
  await expect(page.locator('main')).not.toContainText(/\d+ 秒后重发/)
})

// ─── 发送重置密码验证码 / 邮件发送失败时可立即重试 ───────────────────────────────

test('发送重置密码验证码 / 邮件发送失败时可立即重试', async ({ page, stub }) => {
  stub.failNext('sendCode', {
    status: 503,
    body: { statusCode: 503, message: '邮件发送失败，请稍后重试' },
  })

  await page.goto(FORGOT_PATH)
  await page.getByLabel('邮箱', { exact: true }).fill('alice@example.com')
  await page.getByRole('button', { name: '获取验证码' }).click()

  await expect(page.locator('main').getByRole('alert')).toContainText('邮件发送失败，请稍后重试')
  await expect(page.getByRole('button', { name: '获取验证码' })).not.toBeDisabled()
})

// ─── 重置流程不泄露邮箱是否已注册 / 未注册邮箱发送验证码的表现与已注册邮箱相同 ──────

test('重置流程不泄露邮箱是否已注册 / 未注册邮箱发送验证码的表现与已注册邮箱相同', async ({
  page,
  stub,
}) => {
  // Unregistered email — no seedUser
  await page.goto(FORGOT_PATH)
  await page.getByLabel('邮箱', { exact: true }).fill('nobody@example.com')
  await page.getByRole('button', { name: '获取验证码' }).click()

  // Same success message as registered email
  await expect(page.locator('main').getByText(RESET_CODE_SENT_MESSAGE)).toBeVisible()
  await expect(page.getByRole('button', { name: '60 秒后重发' })).toBeDisabled()

  // No leak words (RESET_CODE_SENT_MESSAGE contains "如果该邮箱已注册" as a conditional, which is correct)
  await expect(page.locator('main')).not.toContainText('未注册')
  await expect(page.locator('main')).not.toContainText('没有账号')
  // Success prompt is a plain <p>, not an alert; no alert may contain "该邮箱已注册"
  await expect(page.locator('main [role="alert"]').filter({ hasText: '该邮箱已注册' })).toHaveCount(
    0,
  )
  await expect(page.locator('main').getByRole('link', { name: '去登录' })).toHaveCount(0)
  await expect(page.locator('main').getByRole('link', { name: '去注册' })).toHaveCount(0)

  // Stub received request with correct purpose
  const req = stub.requests.find((r) => r.op === 'sendCode')
  expect(req).toBeDefined()
  const body = req!.body as Record<string, unknown>
  expect(body['purpose']).toBe('reset_password')

  stub.reset()

  // Compare with registered email (same response text)
  stub.seedUser({ email: 'alice@example.com', password: 'Abc12345!' })
  await page.goto(FORGOT_PATH)
  await page.getByLabel('邮箱', { exact: true }).fill('alice@example.com')
  await page.getByRole('button', { name: '获取验证码' }).click()
  await expect(page.locator('main').getByText(RESET_CODE_SENT_MESSAGE)).toBeVisible()
})

// ─── 重置流程不泄露邮箱是否已注册 / 已注册邮箱发送验证码也不出现已注册提示 ──────────

test('重置流程不泄露邮箱是否已注册 / 已注册邮箱发送验证码也不出现已注册提示', async ({
  page,
  stub,
}) => {
  stub.seedUser({ email: 'alice@example.com', password: 'Abc12345!' })

  await page.goto(FORGOT_PATH)
  await page.getByLabel('邮箱', { exact: true }).fill('alice@example.com')
  await page.getByRole('button', { name: '获取验证码' }).click()

  await expect(page.locator('main').getByText(RESET_CODE_SENT_MESSAGE)).toBeVisible()
  // Success prompt is a plain <p>, not an alert; no alert may contain "该邮箱已注册"
  await expect(page.locator('main [role="alert"]').filter({ hasText: '该邮箱已注册' })).toHaveCount(
    0,
  )
  await expect(page.locator('main').getByRole('link', { name: '去登录' })).toHaveCount(0)
})

// ─── 重置页的提示就近显示并在小屏可见 / 获取验证码的提示紧邻按钮所在行 ────────────

test('重置页的提示就近显示并在小屏可见 / 获取验证码的提示紧邻按钮所在行', async ({
  page,
  stub,
}) => {
  stub.failNext('sendCode', {
    status: 429,
    body: {
      statusCode: 429,
      message: '发送太频繁，请 40 秒后再试',
      retryAfterSeconds: 40,
    },
  })

  await page.goto(FORGOT_PATH)
  await page.getByLabel('邮箱', { exact: true }).fill('alice@example.com')
  await page.getByRole('button', { name: '获取验证码' }).click()

  // Only one alert in main
  const alerts = page.locator('main').getByRole('alert')
  await expect(alerts).toHaveCount(1)
  await expect(alerts.first()).toContainText('发送太频繁，请 40 秒后再试')

  // Alert top edge ≤ 40px from .codeRow bottom edge
  const gap = await page.evaluate(() => {
    const btn = Array.from(document.querySelectorAll('button')).find((el) =>
      el.textContent?.includes('秒后重发'),
    ) as HTMLElement | undefined
    const codeRow = btn?.parentElement as HTMLElement | undefined
    const alertEl = document.querySelector('[role="alert"]') as HTMLElement | null
    if (!codeRow || !alertEl) return -1
    const { bottom: rowBottom } = codeRow.getBoundingClientRect()
    const { top: alertTop } = alertEl.getBoundingClientRect()
    return alertTop - rowBottom
  })
  expect(gap).toBeGreaterThanOrEqual(0)
  expect(gap).toBeLessThanOrEqual(40)
})

// ─── 用验证码重置密码 / 提交的内容 ───────────────────────────────────────────

test('用验证码重置密码 / 提交的内容', async ({ page, stub }) => {
  stub.seedUser({ email: 'alice@example.com', password: 'Abc12345!' })
  stub.issueCode('alice@example.com', '123456', 'reset_password')

  await page.goto(FORGOT_PATH)
  await page.getByLabel('邮箱', { exact: true }).fill('  alice@example.com  ')
  await page.getByLabel('验证码', { exact: true }).fill('123456')
  await page.getByLabel('新密码', { exact: true }).fill('Newpass123')
  await page.getByRole('button', { name: '重置密码' }).click()

  await expect(page).toHaveURL('/login?reset=1')

  const req = stub.requests.find((r) => r.op === 'resetPassword')
  expect(req).toBeDefined()
  const body = req!.body as Record<string, unknown>
  expect(body['email']).toBe('alice@example.com')
  expect(body['code']).toBe('123456')
  expect(body['newPassword']).toBe('Newpass123')
})

// ─── 用验证码重置密码 / 新密码首尾空格原样提交 ──────────────────────────────

test('用验证码重置密码 / 新密码首尾空格原样提交', async ({ page, stub }) => {
  stub.seedUser({ email: 'alice@example.com', password: 'Abc12345!' })
  stub.issueCode('alice@example.com', '123456', 'reset_password')

  await page.goto(FORGOT_PATH)
  await page.getByLabel('邮箱', { exact: true }).fill('alice@example.com')
  await page.getByLabel('验证码', { exact: true }).fill('123456')
  await page.getByLabel('新密码', { exact: true }).fill(' Abc12345 ')
  await page.getByRole('button', { name: '重置密码' }).click()

  await expect(page).toHaveURL('/login?reset=1')

  const req = stub.requests.find((r) => r.op === 'resetPassword')
  expect(req).toBeDefined()
  const body = req!.body as Record<string, unknown>
  expect(body['newPassword']).toBe(' Abc12345 ')
})

// ─── 用验证码重置密码 / 验证码错误时不改变登录态 ────────────────────────────

test('用验证码重置密码 / 验证码错误时不改变登录态', async ({ page, stub }) => {
  stub.seedUser({ email: 'alice@example.com', password: 'Abc12345!' })

  await page.goto(FORGOT_PATH)
  await page.getByLabel('邮箱', { exact: true }).fill('alice@example.com')
  await page.getByLabel('验证码', { exact: true }).fill('000000')
  await page.getByLabel('新密码', { exact: true }).fill('Newpass123')
  await page.getByRole('button', { name: '重置密码' }).click()

  await expect(page.locator('main').getByRole('alert')).toContainText('验证码错误或已过期')
  await expect(page).toHaveURL(FORGOT_PATH)

  await expect(page.getByLabel('邮箱', { exact: true })).toHaveValue('alice@example.com')
  await expect(page.getByLabel('验证码', { exact: true })).toHaveValue('000000')
  await expect(page.getByLabel('新密码', { exact: true })).toHaveValue('Newpass123')
  await expect(page.getByRole('button', { name: '重置密码' })).not.toBeDisabled()

  const cookies = await page.context().cookies()
  expect(cookies.find((c) => c.name === 'cx_access_token')).toBeUndefined()

  await page.goto('/account')
  await expect(page).toHaveURL(/\/login/)
})

// ─── 用验证码重置密码 / 连续点击只发一次重置请求 ────────────────────────────

test('用验证码重置密码 / 连续点击只发一次重置请求', async ({ page, stub }) => {
  stub.seedUser({ email: 'alice@example.com', password: 'Abc12345!' })
  stub.issueCode('alice@example.com', '123456', 'reset_password')
  stub.delayNext('resetPassword', 1000)

  await page.goto(FORGOT_PATH)
  await page.getByLabel('邮箱', { exact: true }).fill('alice@example.com')
  await page.getByLabel('验证码', { exact: true }).fill('123456')
  await page.getByLabel('新密码', { exact: true }).fill('Newpass123')
  await page.getByRole('button', { name: '重置密码' }).dblclick()

  await expect(page).toHaveURL('/login?reset=1', { timeout: 5000 })

  const resetRequests = stub.requests.filter((r) => r.op === 'resetPassword')
  expect(resetRequests).toHaveLength(1)
})

// ─── 重置成功后回到登录页 / 重置成功后回到登录页并提示 ──────────────────────

test('重置成功后回到登录页 / 重置成功后回到登录页并提示', async ({ page, stub }) => {
  stub.seedUser({ email: 'alice@example.com', password: 'Abc12345!' })
  stub.issueCode('alice@example.com', '123456', 'reset_password')

  await page.goto(FORGOT_PATH)
  await page.getByLabel('邮箱', { exact: true }).fill('alice@example.com')
  await page.getByLabel('验证码', { exact: true }).fill('123456')
  await page.getByLabel('新密码', { exact: true }).fill('Newpass123')
  await page.getByRole('button', { name: '重置密码' }).click()

  await expect(page).toHaveURL('/login?reset=1')

  await expect(page.locator('main').getByRole('status')).toContainText(RESET_DONE_MESSAGE)

  const cookies = await page.context().cookies()
  expect(cookies.find((c) => c.name === 'cx_access_token')).toBeUndefined()
  expect(cookies.find((c) => c.name === 'cx_refresh_token')).toBeUndefined()

  await page.goto('/account')
  await expect(page).toHaveURL('/login?next=%2Faccount')
})

// ─── 重置成功后回到登录页 / 新密码生效且旧密码失效 ──────────────────────────

test('重置成功后回到登录页 / 新密码生效且旧密码失效', async ({ page, stub }) => {
  stub.seedUser({ email: 'alice@example.com', password: 'Abc12345!' })
  stub.issueCode('alice@example.com', '123456', 'reset_password')

  await page.goto(FORGOT_PATH)
  await page.getByLabel('邮箱', { exact: true }).fill('alice@example.com')
  await page.getByLabel('验证码', { exact: true }).fill('123456')
  await page.getByLabel('新密码', { exact: true }).fill('Newpass123')
  await page.getByRole('button', { name: '重置密码' }).click()

  await expect(page).toHaveURL('/login?reset=1')

  await page.getByLabel('邮箱').fill('alice@example.com')
  await page.getByLabel('密码').fill('Abc12345!')
  await page.getByRole('button', { name: '登录' }).click()

  await expect(page.locator('main').getByRole('alert')).toContainText('邮箱或密码错误')

  await page.getByLabel('密码').fill('Newpass123')
  await page.getByRole('button', { name: '登录' }).click()

  await expect(page).toHaveURL('/')
})

// ─── 重置成功后回到登录页 / 重置成功后保留来源页 ────────────────────────────

test('重置成功后回到登录页 / 重置成功后保留来源页', async ({ page, stub }) => {
  stub.seedUser({ email: 'alice@example.com', password: 'Abc12345!' })
  stub.issueCode('alice@example.com', '123456', 'reset_password')

  await page.goto(`${FORGOT_PATH}?next=%2Faccount`)
  await page.getByLabel('邮箱', { exact: true }).fill('alice@example.com')
  await page.getByLabel('验证码', { exact: true }).fill('123456')
  await page.getByLabel('新密码', { exact: true }).fill('Newpass123')
  await page.getByRole('button', { name: '重置密码' }).click()

  await expect(page).toHaveURL('/login?reset=1&next=%2Faccount')

  await expect(page.locator('main').getByRole('status')).toContainText(RESET_DONE_MESSAGE)
  await expect(page.locator('main')).not.toContainText('需要登录后才能访问该页面')

  await page.getByLabel('邮箱').fill('alice@example.com')
  await page.getByLabel('密码').fill('Newpass123')
  await page.getByRole('button', { name: '登录' }).click()

  await expect(page).toHaveURL('/account')
})

// ─── 重置成功后回到登录页 / 地址不含 reset=1 时不显示重置提示 ───────────────

test('重置成功后回到登录页 / 地址不含 reset=1 时不显示重置提示', async ({ page }) => {
  await page.goto('/login?reset=yes')
  await expect(page.locator('main')).not.toContainText(RESET_DONE_MESSAGE)
})

// ─── 验证码前后的空白被去掉 / 重置页 ────────────────────────────────────────

test('验证码前后的空白被去掉 / 重置页的验证码前后空白被去掉', async ({ page, stub }) => {
  stub.seedUser({ email: 'alice@example.com', password: 'Abc12345!' })
  stub.issueCode('alice@example.com', '123456', 'reset_password')

  await page.goto(FORGOT_PATH)
  await page.getByLabel('邮箱', { exact: true }).fill('alice@example.com')
  await page.getByLabel('验证码', { exact: true }).fill('　123456 ')
  await page.getByLabel('新密码', { exact: true }).fill('Newpass123')
  await page.getByRole('button', { name: '重置密码' }).click()

  await expect(page).toHaveURL('/login?reset=1')
  await expect(page.locator('main')).not.toContainText('请输入邮箱收到的 6 位验证码')

  const req = stub.requests.find((r) => r.op === 'resetPassword')
  expect(req).toBeDefined()
  const body = req!.body as Record<string, unknown>
  expect(body['code']).toBe('123456')
})

// ─── 重置页的提示就近显示并在小屏可见 / 手机视口 ───────────────────────────────────

test('重置页的提示就近显示并在小屏可见 / 手机视口下获取验证码的提示可见', async ({
  page,
  stub,
}) => {
  stub.failNext('sendCode', {
    status: 429,
    body: {
      statusCode: 429,
      message: '发送太频繁，请 40 秒后再试',
      retryAfterSeconds: 40,
    },
  })

  await page.setViewportSize({ width: 375, height: 320 })
  await page.goto(FORGOT_PATH)
  await page.getByLabel('邮箱', { exact: true }).fill('alice@example.com')

  const getCodeBtn = page.getByRole('button', { name: '获取验证码' })
  await scrollButtonBottomTo8pxAboveViewportBottom(page, getCodeBtn)

  await getCodeBtn.click()

  const alert = page.locator('main').getByRole('alert')
  await expect(alert).toBeVisible()
  await waitForScrollStop(page)

  await expect(alert).toBeInViewport({ ratio: 1 })

  // The cooldown button text counts down every second; match any "N 秒后重发" to avoid a
  // race when smooth-scroll takes > 1 s on a loaded CI runner.
  const resendBtn = page.getByRole('button', { name: /\d+ 秒后重发/ })
  await expect(resendBtn).toBeInViewport({ ratio: 1 })
})

test('重置页的提示就近显示并在小屏可见 / 手机视口下重置失败时提示与按钮可见', async ({
  page,
  stub,
}) => {
  stub.seedUser({ email: 'alice@example.com', password: 'Abc12345!' })
  stub.failNext('resetPassword', {
    status: 400,
    body: { statusCode: 400, message: '验证码错误或已过期' },
  })

  await page.setViewportSize({ width: 375, height: 320 })
  await page.goto(FORGOT_PATH)
  await page.getByLabel('邮箱', { exact: true }).fill('alice@example.com')
  await page.getByLabel('验证码', { exact: true }).fill('000000')
  await page.getByLabel('新密码', { exact: true }).fill('Newpass123')

  // Page "scrolled to the very bottom" also passes without any scroll code (84 px bottom padding),
  // so the spec's GIVEN puts the button's bottom edge 8 px above the viewport bottom instead.
  const submitBtn = page.getByRole('button', { name: '重置密码' })
  await scrollButtonBottomTo8pxAboveViewportBottom(page, submitBtn)

  await submitBtn.click()
  await expect(page.locator('main').getByRole('alert')).toBeVisible()
  await waitForScrollStop(page)

  const alert = page.locator('main').getByRole('alert')
  await expect(alert).toBeInViewport({ ratio: 1 })
  await expect(submitBtn).toBeInViewport({ ratio: 1 })
})

test('重置页的提示就近显示并在小屏可见 / 减少动效偏好下滚动不带动画', async ({ page, stub }) => {
  stub.failNext('sendCode', {
    status: 429,
    body: {
      statusCode: 429,
      message: '发送太频繁，请 40 秒后再试',
      retryAfterSeconds: 40,
    },
  })

  await page.setViewportSize({ width: 375, height: 320 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto(FORGOT_PATH)
  await page.getByLabel('邮箱', { exact: true }).fill('alice@example.com')

  const getCodeBtn = page.getByRole('button', { name: '获取验证码' })
  await scrollButtonBottomTo8pxAboveViewportBottom(page, getCodeBtn)

  const scrollYBefore = await page.evaluate(() => window.scrollY)

  await getCodeBtn.click()
  // Wait for the alert to appear: React has re-rendered and the effect has fired
  await expect(page.locator('main').getByRole('alert')).toBeVisible()

  // With behavior:'auto', scroll is instantaneous — scrollY is already at final position
  const scrollYAfterClick = await page.evaluate(() => window.scrollY)
  expect(scrollYAfterClick).toBeGreaterThan(scrollYBefore)

  // 500 ms later: no ongoing animation, position must not have changed
  await page.waitForTimeout(500)
  const scrollYFinal = await page.evaluate(() => window.scrollY)
  expect(scrollYFinal).toBe(scrollYAfterClick)
})

test('验证码前后的空白被去掉 / 验证码中间的空白不合格（重置页）', async ({ page, stub }) => {
  stub.seedUser({ email: 'alice@example.com', password: 'Abc12345!' })

  await page.goto(FORGOT_PATH)
  await page.getByLabel('邮箱', { exact: true }).fill('alice@example.com')
  await page.getByLabel('验证码', { exact: true }).fill('123 456')
  await page.getByLabel('新密码', { exact: true }).fill('Newpass123')
  await page.getByRole('button', { name: '重置密码' }).click()

  await expect(page.getByLabel('验证码', { exact: true })).toHaveAttribute('aria-invalid', 'true')
  await expect(page).toHaveURL(FORGOT_PATH)
  expect(stub.requests.filter((r) => r.op === 'resetPassword')).toHaveLength(0)
})

// ─── 重置流程不泄露邮箱是否已注册 / 未注册邮箱重置失败的提示与验证码错误相同

test('重置流程不泄露邮箱是否已注册 / 未注册邮箱重置失败的提示与验证码错误相同', async ({
  page,
  stub,
}) => {
  stub.failNext('resetPassword', {
    status: 400,
    body: { statusCode: 400, message: '验证码错误或已过期' },
  })

  await page.goto(FORGOT_PATH)
  await page.getByLabel('邮箱', { exact: true }).fill('nobody@example.com')
  await page.getByLabel('验证码', { exact: true }).fill('123456')
  await page.getByLabel('新密码', { exact: true }).fill('Newpass123')
  await page.getByRole('button', { name: '重置密码' }).click()

  await expect(page.locator('main').getByRole('alert')).toContainText('验证码错误或已过期')
  await expect(page.locator('main')).not.toContainText('未注册')
  await expect(page.locator('main')).not.toContainText('没有账号')
})

// ─── 重置页的提示就近显示并在小屏可见 / 重置失败的提示紧邻重置按钮 ──────────

test('重置页的提示就近显示并在小屏可见 / 重置失败的提示紧邻重置按钮', async ({ page, stub }) => {
  stub.seedUser({ email: 'alice@example.com', password: 'Abc12345!' })

  await page.goto(FORGOT_PATH)
  await page.getByLabel('邮箱', { exact: true }).fill('alice@example.com')
  await page.getByLabel('验证码', { exact: true }).fill('000000')
  await page.getByLabel('新密码', { exact: true }).fill('Newpass123')
  await page.getByRole('button', { name: '重置密码' }).click()

  const alerts = page.locator('main').getByRole('alert')
  await expect(alerts).toHaveCount(1)
  await expect(alerts.first()).toContainText('验证码错误或已过期')

  const gap = await page.evaluate(() => {
    const alertEl = document.querySelector('[role="alert"]') as HTMLElement | null
    const submitBtn = Array.from(document.querySelectorAll('button[type="submit"]')).find(
      (el) => el.textContent?.trim() === '重置密码',
    ) as HTMLElement | undefined
    if (!alertEl || !submitBtn) return -1
    const { bottom: alertBottom } = alertEl.getBoundingClientRect()
    const { top: btnTop } = submitBtn.getBoundingClientRect()
    return btnTop - alertBottom
  })
  expect(gap).toBeGreaterThanOrEqual(0)
  expect(gap).toBeLessThanOrEqual(40)
})

// ─── 重置页的提示就近显示并在小屏可见 / 提示出现后焦点仍在触发它的按钮上 ──────
// design D5：被禁用的按钮在 Chromium 里会让焦点落回 BODY，jsdom 里复现不了，所以只能在这里证明。

test('重置页的提示就近显示并在小屏可见 / 重置失败的提示出现后焦点仍在「重置密码」按钮上', async ({
  page,
  stub,
}) => {
  stub.seedUser({ email: 'alice@example.com', password: 'Abc12345!' })

  await page.goto(FORGOT_PATH)
  await page.getByLabel('邮箱', { exact: true }).fill('alice@example.com')
  await page.getByLabel('验证码', { exact: true }).fill('000000')
  await page.getByLabel('新密码', { exact: true }).fill('Newpass123')

  const submitBtn = page.getByRole('button', { name: '重置密码' })
  await submitBtn.click()

  await expect(page.locator('main').getByRole('alert')).toContainText('验证码错误或已过期')
  await expect(submitBtn).toBeFocused()
})

test('重置页的提示就近显示并在小屏可见 / 发码失败进入冷却后焦点仍在倒计时按钮上', async ({
  page,
  stub,
}) => {
  stub.failNext('sendCode', {
    status: 429,
    body: {
      statusCode: 429,
      message: '发送太频繁，请 40 秒后再试',
      retryAfterSeconds: 40,
    },
  })

  await page.goto(FORGOT_PATH)
  await page.getByLabel('邮箱', { exact: true }).fill('alice@example.com')
  await page.getByRole('button', { name: '获取验证码' }).click()

  await expect(page.locator('main').getByRole('alert')).toContainText('发送太频繁，请 40 秒后再试')
  await expect(page.getByRole('button', { name: /\d+ 秒后重发/ })).toBeFocused()
})

test('重置页的提示就近显示并在小屏可见 / 发码成功进入冷却后焦点仍在倒计时按钮上', async ({
  page,
  stub,
}) => {
  stub.seedUser({ email: 'alice@example.com', password: 'Abc12345!' })

  await page.goto(FORGOT_PATH)
  await page.getByLabel('邮箱', { exact: true }).fill('alice@example.com')
  await page.getByRole('button', { name: '获取验证码' }).click()

  await expect(page.locator('main').getByText(RESET_CODE_SENT_MESSAGE)).toBeVisible()
  await expect(page.getByRole('button', { name: /\d+ 秒后重发/ })).toBeFocused()
})

test('重置页的提示就近显示并在小屏可见 / 冷却期间焦点在倒计时按钮上时按 Enter 或空格不会再发一次验证码', async ({
  page,
  stub,
}) => {
  stub.seedUser({ email: 'alice@example.com', password: 'Abc12345!' })

  await page.goto(FORGOT_PATH)
  await page.getByLabel('邮箱', { exact: true }).fill('alice@example.com')
  await page.getByRole('button', { name: '获取验证码' }).click()

  const cooldownBtn = page.getByRole('button', { name: /\d+ 秒后重发/ })
  await expect(cooldownBtn).toBeFocused()
  expect(stub.requests.filter((r) => r.op === 'sendCode')).toHaveLength(1)

  await page.keyboard.press('Enter')
  await page.keyboard.press('Space')
  // A stray request would reach the stub within a few milliseconds; wait well past that.
  await page.waitForTimeout(500)

  expect(stub.requests.filter((r) => r.op === 'sendCode')).toHaveLength(1)
  await expect(page.locator('main').getByText(RESET_CODE_SENT_MESSAGE)).toBeVisible()
  await expect(cooldownBtn).toBeFocused()
})
