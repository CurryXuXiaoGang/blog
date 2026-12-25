/**
 * e2e tests for the register page.
 *
 * Uses e2e/support/stub.ts which starts a worker-scoped auth stub on port 4101
 * and resets it before each test.
 */
import type { Page } from '@playwright/test'
import { test, expect } from './support/stub'
import { E2E_SERVICE_KEY } from './support/constants'

const REGISTER_PATH = '/register'

// ─── 注册成功并自动登录 ──────────────────────────────────────────────────────
test('邮箱验证码注册并自动登录 / 注册成功并自动登录', async ({ page, stub }) => {
  stub.setLegal({ version: '2026-12-03', terms: 'Terms', privacy: 'Privacy' })
  stub.issueCode('alice@example.com', '123456')

  await page.goto(REGISTER_PATH)
  await page.getByRole('checkbox').click()
  await page.getByLabel('邮箱').fill('alice@example.com')
  await page.getByLabel('验证码').fill('123456')
  await page.getByLabel('昵称').fill('小艾')
  await page.getByLabel('密码').fill('Abc12345!')
  await page.getByRole('button', { name: '注册并登录' }).click()

  // Should redirect to '/'
  await expect(page).toHaveURL('/')
})

// ─── 注册成功后访问账号页显示昵称 ───────────────────────────────────────────
test('邮箱验证码注册并自动登录 / 注册成功后访问 /account 显示昵称', async ({ page, stub }) => {
  stub.setLegal({ version: '2026-12-03', terms: 'Terms', privacy: 'Privacy' })
  stub.issueCode('alice@example.com', '123456')

  await page.goto(REGISTER_PATH)
  await page.getByRole('checkbox').click()
  await page.getByLabel('邮箱').fill('alice@example.com')
  await page.getByLabel('验证码').fill('123456')
  await page.getByLabel('昵称').fill('小艾')
  await page.getByLabel('密码').fill('Abc12345!')
  await page.getByRole('button', { name: '注册并登录' }).click()

  // Wait for registration redirect to complete before navigating away (ensures session cookies are set).
  await expect(page).not.toHaveURL(REGISTER_PATH)
  await page.goto('/account')
  await expect(page.locator('main').getByText('小艾')).toBeVisible()
})

// ─── 昵称首尾空白被去掉 ──────────────────────────────────────────────────────
test('邮箱验证码注册并自动登录 / 昵称首尾空白被去掉', async ({ page, stub }) => {
  stub.setLegal({ version: '2026-12-03', terms: 'Terms', privacy: 'Privacy' })
  stub.issueCode('alice@example.com', '123456')

  await page.goto(REGISTER_PATH)
  await page.getByRole('checkbox').click()
  await page.getByLabel('邮箱').fill('alice@example.com')
  await page.getByLabel('验证码').fill('123456')
  // Nickname with leading and trailing spaces
  await page.getByLabel('昵称').fill('  小艾  ')
  await page.getByLabel('密码').fill('Abc12345!')
  await page.getByRole('button', { name: '注册并登录' }).click()

  // Wait for redirect to confirm success
  await expect(page).toHaveURL('/')

  // Stub must have received the trimmed nickname
  const registerReq = stub.requests.find((r) => r.op === 'register')
  expect(registerReq).toBeDefined()
  const body = registerReq!.body as Record<string, unknown>
  expect(body['nickname']).toBe('小艾')

  // /account shows the trimmed nickname
  await page.goto('/account')
  await expect(page.locator('main').getByText('小艾')).toBeVisible()
})

// ─── 验证码错误时不创建账号 ──────────────────────────────────────────────────
test('邮箱验证码注册并自动登录 / 验证码错误时不创建账号', async ({ page, stub }) => {
  stub.setLegal({ version: '2026-12-03', terms: 'Terms', privacy: 'Privacy' })
  // No issueCode — code will not match

  await page.goto(REGISTER_PATH)
  await page.getByRole('checkbox').click()
  await page.getByLabel('邮箱').fill('alice@example.com')
  await page.getByLabel('验证码').fill('000000')
  await page.getByLabel('昵称').fill('小艾')
  await page.getByLabel('密码').fill('Abc12345!')
  await page.getByRole('button', { name: '注册并登录' }).click()

  // Error is shown
  await expect(page.locator('main').getByRole('alert')).toContainText('验证码错误或已过期')

  // All four inputs retain content
  await expect(page.getByLabel('邮箱')).toHaveValue('alice@example.com')
  await expect(page.getByLabel('验证码')).toHaveValue('000000')
  await expect(page.getByLabel('昵称')).toHaveValue('小艾')
  await expect(page.getByLabel('密码')).toHaveValue('Abc12345!')

  // Nickname input is not marked invalid (the error is about the code, not nickname)
  await expect(page.getByLabel('昵称')).not.toHaveAttribute('aria-invalid', 'true')

  // Address still /register
  await expect(page).toHaveURL(REGISTER_PATH)
})

// ─── 验证码错误后 /account 引导到 /login ────────────────────────────────────
test('邮箱验证码注册并自动登录 / 验证码错误后访问 /account 被引导到 /login', async ({
  page,
  stub,
}) => {
  stub.setLegal({ version: '2026-12-03', terms: 'Terms', privacy: 'Privacy' })

  await page.goto(REGISTER_PATH)
  await page.getByRole('checkbox').click()
  await page.getByLabel('邮箱').fill('alice@example.com')
  await page.getByLabel('验证码').fill('000000')
  await page.getByLabel('昵称').fill('小艾')
  await page.getByLabel('密码').fill('Abc12345!')
  await page.getByRole('button', { name: '注册并登录' }).click()

  await page.goto('/account')
  await expect(page).toHaveURL('/login?next=%2Faccount')
})

// ─── 未勾选时请求验证码 ─────────────────────────────────────────────────────
test('注册须同意协议 / 未勾选时请求验证码', async ({ page }) => {
  await page.goto(REGISTER_PATH)
  await page.getByLabel('邮箱').fill('alice@example.com')
  await page.getByRole('button', { name: '获取验证码' }).click()

  // Wait for feedback to appear before measuring positions
  await expect(page.locator('main')).toContainText('请先勾选同意《用户协议》和《隐私政策》')

  // Verify the hint is scoped inside main as a role="alert" (not the Next.js route announcer)
  const alerts = page.locator('main').getByRole('alert')
  await expect(alerts).toHaveCount(1)
  await expect(alerts.first()).toContainText('请先勾选同意《用户协议》和《隐私政策》')

  // Measure both rects in one evaluate to avoid inter-frame drift
  const gap = await page.evaluate(() => {
    const btn = Array.from(document.querySelectorAll('button[type="button"]')).find(
      (el) => el.textContent?.trim() === '获取验证码',
    ) as HTMLElement | undefined
    const hint = document.getElementById('agreement-hint')
    if (!btn || !hint) return -1
    const { bottom: btnBottom } = btn.getBoundingClientRect()
    const { top: hintTop } = hint.getBoundingClientRect()
    return hintTop - btnBottom
  })
  expect(gap).toBeGreaterThanOrEqual(0)
  expect(gap).toBeLessThanOrEqual(40)
})

// ─── 注册成功后记录协议版本 ──────────────────────────────────────────────────
test('注册须同意协议 / 注册成功后记录协议版本', async ({ page, stub }) => {
  stub.setLegal({ version: '2026-12-03', terms: 'Terms', privacy: 'Privacy' })
  stub.issueCode('alice@example.com', '123456')

  await page.goto(REGISTER_PATH)
  await page.getByRole('checkbox').click()
  await page.getByLabel('邮箱').fill('alice@example.com')
  await page.getByLabel('验证码').fill('123456')
  await page.getByLabel('昵称').fill('小艾')
  await page.getByLabel('密码').fill('Abc12345!')
  await page.getByRole('button', { name: '注册并登录' }).click()

  await expect(page).toHaveURL('/')

  const agreeReq = stub.requests.find((r) => r.op === 'agree')
  expect(agreeReq).toBeDefined()
  const body = agreeReq!.body as Record<string, unknown>
  expect(body['version']).toBe('2026-12-03')
})

// ─── 认证请求来源限流 ────────────────────────────────────────────────────────
test('认证请求来源限流 / 发送验证码与注册同样带上（端到端）', async ({ page, stub }) => {
  stub.setLegal({ version: '2026-12-03', terms: 'Terms', privacy: 'Privacy' })
  stub.issueCode('alice@example.com', '123456')

  // Inject X-Forwarded-For
  await page.setExtraHTTPHeaders({ 'X-Forwarded-For': '198.51.100.9, 203.0.113.7' })
  await page.goto(REGISTER_PATH)
  await page.getByRole('checkbox').click()
  await page.getByLabel('邮箱').fill('alice@example.com')

  // Click getCode to trigger sendCode; cooldown button confirms the response arrived.
  await page.getByRole('button', { name: '获取验证码' }).click()
  await expect(page.getByRole('button', { name: /秒后重发/ })).toBeVisible()

  // Now fill and submit
  await page.getByLabel('验证码').fill('123456')
  await page.getByLabel('昵称').fill('小艾')
  await page.getByLabel('密码').fill('Abc12345!')
  await page.getByRole('button', { name: '注册并登录' }).click()

  await expect(page).toHaveURL('/')

  const sendCodeReq = stub.requests.find((r) => r.op === 'sendCode')
  expect(sendCodeReq).toBeDefined()
  expect(sendCodeReq!.headers['x-service-key']).toBe(E2E_SERVICE_KEY)
  expect(sendCodeReq!.headers['x-trusted-client-ip']).toBe('203.0.113.7')

  const registerReq = stub.requests.find((r) => r.op === 'register')
  expect(registerReq).toBeDefined()
  expect(registerReq!.headers['x-service-key']).toBe(E2E_SERVICE_KEY)
  expect(registerReq!.headers['x-trusted-client-ip']).toBe('203.0.113.7')
})

// ─── 已登录用户访问注册页 ────────────────────────────────────────────────────
test('登录后的去向 / 已登录用户访问注册页', async ({ page, stub }) => {
  // Log in first via the login page
  stub.seedUser({ email: 'alice@example.com', password: 'Abc12345!' })
  await page.goto('/login')
  await page.getByLabel('邮箱').fill('alice@example.com')
  await page.getByLabel('密码').fill('Abc12345!')
  await page.getByRole('button', { name: '登录' }).click()
  await expect(page).not.toHaveURL('/login')

  // Now visit /register — should redirect away
  await page.goto(REGISTER_PATH)
  await expect(page).not.toHaveURL(REGISTER_PATH)
  await expect(page).toHaveURL('/')
})

// ─── 注册输入校验：昵称为空 ──────────────────────────────────────────────────
test('注册输入校验 / 昵称为空', async ({ page, stub }) => {
  stub.setLegal({ version: '2026-12-03', terms: 'Terms', privacy: 'Privacy' })
  stub.issueCode('alice@example.com', '123456')

  await page.goto(REGISTER_PATH)
  await page.getByRole('checkbox').click()
  await page.getByLabel('邮箱').fill('alice@example.com')
  await page.getByLabel('验证码').fill('123456')
  // Intentionally leave nickname empty
  await page.getByLabel('密码').fill('Abc12345!')
  await page.getByRole('button', { name: '注册并登录' }).click()

  // Nickname input gets focus and shows error
  await expect(page.getByLabel('昵称')).toBeFocused()
  await expect(page.locator('main')).toContainText('请输入昵称')

  // No register request was made
  const registerReq = stub.requests.find((r) => r.op === 'register')
  expect(registerReq).toBeUndefined()
})

// ─── 注册输入校验：昵称含换行类字符 ──────────────────────────────────────────
test('注册输入校验 / 昵称含换行类字符', async ({ page, stub }) => {
  stub.setLegal({ version: '2026-12-03', terms: 'Terms', privacy: 'Privacy' })
  stub.issueCode('alice@example.com', '123456')

  await page.goto(REGISTER_PATH)
  await page.getByRole('checkbox').click()
  await page.getByLabel('邮箱').fill('alice@example.com')
  await page.getByLabel('验证码').fill('123456')
  // Nickname with line separator U+2028 between 小 and 艾
  await page.getByLabel('昵称').fill('小' + String.fromCodePoint(0x2028) + '艾')
  await page.getByLabel('密码').fill('Abc12345!')
  await page.getByRole('button', { name: '注册并登录' }).click()

  // Shows newline error
  await expect(page.locator('main')).toContainText('昵称不能包含换行')

  // No register request was made
  const registerReq = stub.requests.find((r) => r.op === 'register')
  expect(registerReq).toBeUndefined()
})

// ─── 注册输入校验：表情按一个字符计算 ────────────────────────────────────────
test('注册输入校验 / 表情按一个字符计算', async ({ page, stub }) => {
  stub.setLegal({ version: '2026-12-03', terms: 'Terms', privacy: 'Privacy' })
  stub.issueCode('alice@example.com', '123456')

  await page.goto(REGISTER_PATH)
  await page.getByRole('checkbox').click()
  await page.getByLabel('邮箱').fill('alice@example.com')
  await page.getByLabel('验证码').fill('123456')
  // 20 emoji — each counts as 1 character → valid, should succeed
  await page.getByLabel('昵称').fill('😀'.repeat(20))
  await page.getByLabel('密码').fill('Abc12345!')
  await page.getByRole('button', { name: '注册并登录' }).click()

  // Should succeed (redirect to '/')
  await expect(page).toHaveURL('/')

  // Stub received the emoji nickname
  const registerReq = stub.requests.find((r) => r.op === 'register')
  expect(registerReq).toBeDefined()
  const body = registerReq!.body as Record<string, unknown>
  expect(body['nickname']).toBe('😀'.repeat(20))
})

// ─── 认证服务拒绝昵称时就地提示：昵称被拒绝 ─────────────────────────────────
test('认证服务拒绝昵称时就地提示 / 昵称被认证服务拒绝', async ({ page, stub }) => {
  stub.setLegal({ version: '2026-12-03', terms: 'Terms', privacy: 'Privacy' })
  stub.issueCode('alice@example.com', '123456')
  stub.failNext('register', {
    status: 400,
    body: {
      statusCode: 400,
      message: ['名字需要 1 到 20 个字符，不能包含换行'],
      error: 'Bad Request',
    },
  })

  await page.goto(REGISTER_PATH)
  await page.getByRole('checkbox').click()
  await page.getByLabel('邮箱').fill('alice@example.com')
  await page.getByLabel('验证码').fill('123456')
  await page.getByLabel('昵称').fill('小艾')
  await page.getByLabel('密码').fill('Abc12345!')
  await page.getByRole('button', { name: '注册并登录' }).click()

  // Page shows the translated error (not the service's raw message 「名字」)
  await expect(page.getByText('昵称需要 1 到 20 个字符，不能包含换行')).toBeVisible()
  await expect(page.locator('main')).not.toContainText('名字')

  // Nickname input is focused
  await expect(page.getByLabel('昵称')).toBeFocused()

  // All four inputs retain their values
  await expect(page.getByLabel('邮箱')).toHaveValue('alice@example.com')
  await expect(page.getByLabel('验证码')).toHaveValue('123456')
  await expect(page.getByLabel('昵称')).toHaveValue('小艾')
  await expect(page.getByLabel('密码')).toHaveValue('Abc12345!')

  // URL still /register
  await expect(page).toHaveURL(REGISTER_PATH)

  // Visit /account → redirected to login (not logged in)
  await page.goto('/account')
  await expect(page).toHaveURL('/login?next=%2Faccount')
})

// ─── 勾选框错误态的外观 ──────────────────────────────────────────────────────
test('注册须同意协议 / 勾选框错误态的外观', async ({ page }) => {
  for (const [colorScheme, expectedBorder, expectedAlertColor] of [
    ['light', 'rgb(239, 68, 68)', 'rgb(185, 28, 28)'],
    ['dark', 'rgb(248, 113, 113)', 'rgb(248, 113, 113)'],
  ] as const) {
    await page.emulateMedia({ colorScheme })
    await page.goto(REGISTER_PATH)
    await page.getByLabel('邮箱').fill('alice@example.com')
    await page.getByRole('button', { name: '获取验证码' }).click()
    await expect(page.locator('main').getByRole('alert')).toBeVisible()

    const borderTopColor = await page.evaluate(() => {
      const label = document.querySelector('label[data-invalid="true"]')
      return label ? getComputedStyle(label).borderTopColor : null
    })
    expect(borderTopColor, `${colorScheme} mode: label[data-invalid="true"] border-top-color`).toBe(
      expectedBorder,
    )

    const alertFgColor = await page.evaluate(() => {
      const alert = document.querySelector('main [role="alert"]')
      return alert ? getComputedStyle(alert).color : null
    })
    expect(alertFgColor, `${colorScheme} mode: main [role="alert"] color`).toBe(expectedAlertColor)
  }
})

// ─── 勾选框错误态的外观（提交时边框不遮挡提示）──────────────────────────────
test('注册须同意协议 / 勾选框错误态的外观（提交时边框不遮挡提示）', async ({ page }) => {
  await page.goto(REGISTER_PATH)
  // Fill all four fields but do NOT check the checkbox — submit click must reach agreement check
  await page.getByLabel('邮箱').fill('alice@example.com')
  await page.getByLabel('验证码').fill('123456')
  await page.getByLabel('昵称').fill('小艾')
  await page.getByLabel('密码').fill('Abc12345!')
  await page.getByRole('button', { name: '注册并登录' }).click()
  await expect(page.locator('main').getByRole('alert')).toBeVisible()

  const { labelBottom, hintTop } = await page.evaluate(() => {
    const label = document.querySelector('label[data-invalid="true"]')
    const hint = document.getElementById('agreement-hint')
    if (!label || !hint) return { labelBottom: -1, hintTop: -1 }
    return {
      labelBottom: label.getBoundingClientRect().bottom,
      hintTop: hint.getBoundingClientRect().top,
    }
  })
  expect(hintTop, 'hint top edge must be below label bottom edge (no overlap)').toBeGreaterThan(
    labelBottom,
  )
})

// ─── 协议提示在小屏上可见 ─────────────────────────────────────────────────────
test.describe('协议提示在小屏上可见', () => {
  test.use({ viewport: { width: 375, height: 480 } })

  test('手机视口下请求验证码的提示可见', async ({ page }) => {
    await page.goto(REGISTER_PATH)
    await page.getByLabel('邮箱').fill('alice@example.com')

    const checkboxBottom = await page.evaluate(() => {
      const cb = document.querySelector('input[type="checkbox"]')
      return cb ? cb.getBoundingClientRect().bottom : -1
    })
    expect(checkboxBottom).toBeGreaterThan(480)

    await page.getByRole('button', { name: '获取验证码' }).click()

    await expect(page.locator('#agreement-hint')).toBeInViewport({ ratio: 1 })
    await expect(page.getByRole('checkbox')).toBeInViewport({ ratio: 1 })
    await expect(page.locator('label[data-invalid="true"]')).toBeInViewport({ ratio: 1 })
  })

  test('手机视口下提交注册时复选框可见', async ({ page }) => {
    await page.goto(REGISTER_PATH)
    await page.getByLabel('邮箱').fill('alice@example.com')
    await page.getByLabel('验证码').fill('123456')
    await page.getByLabel('昵称').fill('小艾')
    await page.getByLabel('密码').fill('Abc12345!')

    await page.evaluate(() => {
      window.scrollTo(0, document.documentElement.scrollHeight)
    })

    await page.getByRole('button', { name: '注册并登录' }).click()

    await expect(page.locator('#agreement-hint')).toBeInViewport({ ratio: 1 })
    await expect(page.getByRole('checkbox')).toBeInViewport({ ratio: 1 })
    await expect(page.locator('label[data-invalid="true"]')).toBeInViewport({ ratio: 1 })
  })

  test('减少动效偏好下滚动不带动画', async ({ page }) => {
    await page.goto(REGISTER_PATH)
    await page.getByLabel('邮箱').fill('alice@example.com')

    const checkboxBottom = await page.evaluate(() => {
      const cb = document.querySelector('input[type="checkbox"]')
      return cb ? cb.getBoundingClientRect().bottom : -1
    })
    expect(checkboxBottom).toBeGreaterThan(480)

    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.getByRole('button', { name: '获取验证码' }).click()

    // Wait for the effect's scrollIntoView to settle before reading — instant
    // scroll (behavior:'auto') means the position is already final at this point.
    const scrollYFirst = await (
      await page.waitForFunction(() => (window.scrollY > 0 ? window.scrollY : false))
    ).jsonValue()
    await page.waitForTimeout(500)
    const scrollYSecond = await page.evaluate(() => window.scrollY)

    expect(scrollYFirst).toBeGreaterThan(0)
    expect(scrollYFirst).toBe(scrollYSecond)
  })
})

// ─── 验证码前后的空白被去掉 ──────────────────────────────────────────────────
test('验证码前后的空白被去掉 / 注册页的验证码前后空白被去掉', async ({ page, stub }) => {
  stub.setLegal({ version: '2026-12-03', terms: 'Terms', privacy: 'Privacy' })
  stub.issueCode('alice@example.com', '123456')

  await page.goto(REGISTER_PATH)
  await page.getByRole('checkbox').click()
  await page.getByLabel('邮箱').fill('alice@example.com')
  // Code with leading and trailing spaces
  await page.getByLabel('验证码').fill(' 123456 ')
  await page.getByLabel('昵称').fill('小艾')
  await page.getByLabel('密码').fill('Abc12345!')
  await page.getByRole('button', { name: '注册并登录' }).click()

  // Should succeed
  await expect(page).toHaveURL('/')

  // Stub must have received trimmed code
  const registerReq = stub.requests.find((r) => r.op === 'register')
  expect(registerReq).toBeDefined()
  expect((registerReq!.body as Record<string, unknown>)['code']).toBe('123456')
})

test('验证码前后的空白被去掉 / 只有空白的验证码不合格', async ({ page, stub }) => {
  stub.setLegal({ version: '2026-12-03', terms: 'Terms', privacy: 'Privacy' })
  stub.issueCode('alice@example.com', '123456')

  await page.goto(REGISTER_PATH)
  await page.getByRole('checkbox').click()
  await page.getByLabel('邮箱').fill('alice@example.com')
  await page.getByLabel('验证码').fill('      ')
  await page.getByLabel('昵称').fill('小艾')
  await page.getByLabel('密码').fill('Abc12345!')
  await page.getByRole('button', { name: '注册并登录' }).click()

  // Should show code error
  await expect(page.locator('main')).toContainText('请输入邮箱收到的 6 位验证码')

  // No register request was made
  expect(stub.requests).toHaveLength(0)
})

// ─── 认证服务拒绝昵称时就地提示：改正后重新提交 ──────────────────────────────
test('认证服务拒绝昵称时就地提示 / 改正昵称后重新提交', async ({ page, stub }) => {
  stub.setLegal({ version: '2026-12-03', terms: 'Terms', privacy: 'Privacy' })
  stub.issueCode('alice@example.com', '123456')
  stub.failNext('register', {
    status: 400,
    body: {
      statusCode: 400,
      message: ['名字需要 1 到 20 个字符，不能包含换行'],
      error: 'Bad Request',
    },
  })

  await page.goto(REGISTER_PATH)
  await page.getByRole('checkbox').click()
  await page.getByLabel('邮箱').fill('alice@example.com')
  await page.getByLabel('验证码').fill('123456')
  await page.getByLabel('昵称').fill('小艾')
  await page.getByLabel('密码').fill('Abc12345!')
  await page.getByRole('button', { name: '注册并登录' }).click()

  // First attempt shows nickname error (failNext is consumed after one use)
  await expect(page.getByText('昵称需要 1 到 20 个字符，不能包含换行')).toBeVisible()

  // Change nickname and re-submit; stub now accepts the registration
  await page.getByLabel('昵称').fill('小艾二号')
  await page.getByRole('button', { name: '注册并登录' }).click()

  // Should succeed now
  await expect(page).toHaveURL('/')

  // /account shows the corrected nickname
  await page.goto('/account')
  await expect(page.locator('main').getByText('小艾二号')).toBeVisible()
})

// ─── 倒计时按钮保持键盘焦点 ──────────────────────────────────────────────────
async function requestCodeByKeyboard(page: Page) {
  await page.goto(REGISTER_PATH)
  await page.getByLabel('邮箱').fill('alice@example.com')
  await page.getByRole('checkbox').click()
  await page.getByRole('button', { name: '获取验证码' }).focus()
  await page.keyboard.press('Enter')
}

// Chromium drops focus from a newly disabled button only at a later rendering step,
// so let two frames pass before asserting focus; an immediate check can pass falsely.
async function waitTwoFrames(page: Page) {
  await page.evaluate(
    () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
  )
}

test('发送注册验证码 / 发送成功进入冷却后焦点仍在按钮上', async ({ page, stub }) => {
  stub.setLegal({ version: '2026-12-03', terms: 'Terms', privacy: 'Privacy' })

  await requestCodeByKeyboard(page)

  const cooldownBtn = page.getByRole('button', { name: /\d+ 秒后重发/ })
  await expect(cooldownBtn).toBeVisible()
  await waitTwoFrames(page)
  await expect(cooldownBtn).toBeFocused()
})

test('发送注册验证码 / 请求过于频繁进入冷却后焦点仍在按钮上', async ({ page, stub }) => {
  stub.setLegal({ version: '2026-12-03', terms: 'Terms', privacy: 'Privacy' })
  stub.failNext('sendCode', {
    status: 429,
    body: { statusCode: 429, message: '发送太频繁，请 40 秒后再试', retryAfterSeconds: 40 },
  })

  await requestCodeByKeyboard(page)

  await expect(page.locator('main').getByRole('alert')).toContainText('发送太频繁，请 40 秒后再试')
  const cooldownBtn = page.getByRole('button', { name: /\d+ 秒后重发/ })
  await expect(cooldownBtn).toBeVisible()
  await waitTwoFrames(page)
  await expect(cooldownBtn).toBeFocused()
})

test('发送注册验证码 / 冷却期间按键不会重复发送', async ({ page, stub }) => {
  stub.setLegal({ version: '2026-12-03', terms: 'Terms', privacy: 'Privacy' })

  await requestCodeByKeyboard(page)

  const cooldownBtn = page.getByRole('button', { name: /\d+ 秒后重发/ })
  await expect(cooldownBtn).toBeVisible()
  await waitTwoFrames(page)
  await expect(cooldownBtn).toBeFocused()
  expect(stub.requests.filter((r) => r.op === 'sendCode')).toHaveLength(1)

  await page.keyboard.press('Enter')
  await page.keyboard.press('Space')
  // A stray request would reach the stub within a few milliseconds; wait well past that.
  await page.waitForTimeout(500)

  expect(stub.requests.filter((r) => r.op === 'sendCode')).toHaveLength(1)
  await expect(cooldownBtn).toBeFocused()
})
