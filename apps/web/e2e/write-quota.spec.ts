/**
 * An invited writer's allowance on the writing page (post-authoring / 写作页显示我的额度): on the
 * narrowest phone and for assistive technology.
 */
import { randomUUID } from 'node:crypto'
import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { resetFakeAuth, setAccount, signIn } from './auth'
import { openWriting, addWriter, removeWriter, seedUsage } from './seed'

const WRITER = 'e2e-writer'

const card = (page: Page, name = '我的额度') => page.getByRole('region', { name })

const sideways = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)

async function expectNoSeriousViolations(page: Page): Promise<void> {
  const { violations } = await new AxeBuilder({ page }).analyze()
  const serious = violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')
  expect(serious).toEqual([])
}

// A writer on the list writes only while open writing is on (add-open-writing design D22).
test.beforeAll(() => {
  openWriting(true)
  removeWriter(WRITER)
  addWriter(WRITER)
  // 24 MB in 16 uploads of today, as the scenario has it, and drafts past eight tenths
  seedUsage(WRITER, { images: 16, imageBytes: 1.5 * 1024 ** 2, drafts: 80 })
})

test.beforeEach(async ({ context, page }) => {
  await resetFakeAuth()
  await signIn(context, 'writer')
  await page.setViewportSize({ width: 320, height: 640 })
})

test.afterAll(async () => {
  openWriting(false)
  removeWriter(WRITER)
  await resetFakeAuth()
})

test('写作页显示我的额度 / 显示与提示：320px、读屏可读、axe', async ({ page }) => {
  await page.goto('/write')

  await expect(card(page)).toContainText('24 / 200 MB')
  await expect(card(page)).toContainText('16 / 20 张')
  await expect(card(page)).toContainText('0 / 3 篇')
  await expect(card(page).getByRole('status')).toHaveText(
    '今天上传接近上限草稿接近上限删掉一些草稿再建',
  )
  const uploads = card(page).getByRole('progressbar', { name: '今天上传' })
  await expect(uploads).toHaveAttribute('aria-valuetext', '16 / 20 张')
  await expect(card(page).getByRole('progressbar')).toHaveCount(4)
  expect(await sideways(page)).toBe(0)
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme })
    await expectNoSeriousViolations(page)
  }
})

test('写作页显示我的额度 / 额度读取失败：320px 英文，列表照常', async ({ context, page }) => {
  await setAccount({ language: 'en' })
  await signIn(context, 'writer')
  await page.route('**/api/v1/admin/quota', (route) => route.fulfill({ status: 500 }))

  await page.goto('/write')

  const english = card(page, 'Your allowance')
  await expect(english).toContainText('Your allowance can’t be loaded right now')
  await expect(page.getByRole('main')).toContainText('示例草稿')
  await expect(page.getByRole('link', { name: 'New post' })).toBeVisible()
  expect(await sideways(page)).toBe(0)
  await expectNoSeriousViolations(page)
})

test('写作页显示我的额度 / 等待审核到上限：320px 写明怎么腾出位置', async ({ context, page }) => {
  const full = `e2e-writer-${randomUUID()}`
  addWriter(full)
  try {
    await signIn(context, 'writer', { account: full })
    const headers = { Origin: 'http://localhost:3100' }
    for (const n of [1, 2, 3]) {
      const id = randomUUID()
      const text = { title: `示例 ${n}`, summary: '示例摘要', bodyMarkdown: '示例正文' }
      const data = { id, slug: `full-${n}`, ...text }
      const made = await page.request.post('/api/v1/admin/posts', { headers, data })
      expect(made.status()).toBe(201)
      const path = `/api/v1/admin/posts/${id}/submit`
      const sent = await page.request.post(path, { headers, data: { version: 1 } })
      expect(sent.status()).toBe(200)
    }

    await page.goto('/write')

    await expect(card(page)).toContainText('3 / 3 篇')
    await expect(card(page).getByRole('status')).toHaveText(
      '等待审核已达上限撤回一篇，或者等站长处理',
    )
    expect(await sideways(page)).toBe(0)
    await expectNoSeriousViolations(page)
  } finally {
    removeWriter(full)
  }
})

test('写作页显示我的额度 / 站长看不到额度卡', async ({ context, page }) => {
  await signIn(context, 'author')

  await page.goto('/write')

  await expect(page.getByRole('link', { name: '写新文章' })).toBeVisible()
  await expect(card(page)).toHaveCount(0)
})
