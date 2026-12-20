import { execFileSync } from 'node:child_process'
import { test, expect, type APIRequestContext } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'

// --- 首页测试 ---

test('首页__状态码200', async ({ page }) => {
  const response = await page.goto('/')
  expect(response?.status()).toBe(200)
})

test('首页__只有一个h1', async ({ page }) => {
  await page.goto('/')
  const h1s = page.locator('h1')
  await expect(h1s).toHaveCount(1)
})

test('首页__html的lang为zh-CN', async ({ page }) => {
  await page.goto('/')
  const lang = await page.locator('html').getAttribute('lang')
  expect(lang).toBe('zh-CN')
})

test('首页__第一次Tab聚焦跳到正文', async ({ page }) => {
  await page.goto('/')
  await page.keyboard.press('Tab')
  const focusedText = await page.evaluate(() => document.activeElement?.textContent?.trim())
  expect(focusedText).toBe('跳到正文')
})

test('首页__320px宽度无横向滚动', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 })
  await page.goto('/')
  const hasScroll = await page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
  )
  expect(hasScroll).toBe(false)
})

test('首页__axe无serious或critical', async ({ page }) => {
  await page.goto('/')
  const results = await new AxeBuilder({ page })
    .options({ runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa'] } })
    .analyze()
  const violations = results.violations.filter(
    (v) => v.impact === 'serious' || v.impact === 'critical',
  )
  expect(violations, `axe violations: ${violations.map((v) => v.id).join(', ')}`).toHaveLength(0)
})

// --- compose 栈测试 ---
// 这两个测试依赖 scripts/e2e.sh 传入的环境变量。
// 如果变量缺失，测试会明确失败，不会静默跳过。

function requireEnv(name: string): string {
  const value = process.env[name]
  if (!value) {
    throw new Error(`环境变量 ${name} 未设置，请通过 scripts/e2e.sh 或 make e2e 运行本测试。`)
  }
  return value
}

test('compose栈__readyz返回200', async ({ request }: { request: APIRequestContext }) => {
  const apiBaseUrl = requireEnv('API_BASE_URL')
  const readyzUrl = new URL('/readyz', apiBaseUrl).toString()
  const response = await request.get(readyzUrl)
  expect(response.status()).toBe(200)
})

test('compose栈__能读到API容器的输出', async () => {
  const composeProject = requireEnv('E2E_COMPOSE_PROJECT')
  const composeFile = requireEnv('E2E_COMPOSE_FILE')
  const apiService = requireEnv('E2E_API_SERVICE')

  // execFileSync with an argument array — no shell expansion, no injection risk.
  const output = execFileSync('docker', [
    'compose',
    '-p',
    composeProject,
    '-f',
    composeFile,
    'logs',
    '--no-color',
    '--no-log-prefix',
    apiService,
  ]).toString()

  expect(output).toContain('startup complete')
})
