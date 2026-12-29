/** The 「图片」 page, through the real API into the local stand-in for S3 (media / 图片页). */
import { randomUUID } from 'node:crypto'
import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { signIn } from './auth'
import { screenshot } from './image-samples'
import { clearMedia, clearPosts, clearWorkingCopies } from './seed'

const SITE = 'http://localhost:3100'
const LIST = '**/api/v1/admin/media?*'
const LONG =
  '示例：一篇标题很长很长很长很长很长很长很长很长的文章 with-a-very-long-unbroken-word-in-it'

test.beforeEach(async ({ context }) => {
  clearPosts()
  clearWorkingCopies()
  clearMedia()
  await signIn(context, 'author')
})

test.afterAll(() => {
  clearPosts()
  clearWorkingCopies()
  clearMedia()
})

/** Uploads one image and, with a title, publishes a post that uses it. */
async function seedImage(page: Page, title?: string): Promise<string> {
  const { buffer, mimeType } = await screenshot(page, 600, 400)
  const headers = { Origin: SITE }
  const uploaded = await page.request.put(`/api/v1/admin/media/${randomUUID()}`, {
    headers: { ...headers, 'Content-Type': mimeType },
    data: buffer,
  })
  expect(uploaded.status()).toBe(201)
  const { url } = (await uploaded.json()) as { url: string }
  if (title === undefined) return url
  const created = await page.request.post('/api/v1/admin/posts', {
    headers,
    data: {
      id: randomUUID(),
      title,
      summary: '摘要',
      slug: 'e2e-library',
      bodyMarkdown: `![示例树林](${url})`,
    },
  })
  expect(created.status()).toBe(201)
  const { id, version } = (await created.json()) as { id: string; version: number }
  const published = await page.request.post(`/api/v1/admin/posts/${id}/publish`, {
    headers,
    data: { version },
  })
  expect(published.status()).toBe(200)
  return url
}

const cards = (page: Page) => page.getByRole('list', { name: '图片' }).locator(':scope > li')

/** No sideways scrolling, nothing too small for a finger, nothing serious for axe. */
async function expectFits(page: Page, screen: string) {
  const [content, visible] = await page.evaluate(() => {
    const { scrollWidth, clientWidth } = document.documentElement
    return [scrollWidth, clientWidth]
  })
  expect.soft(content, `${screen}：横向滚动`).toBeLessThanOrEqual(visible!)
  const small = await page.locator('main').evaluate((main) =>
    [...main.querySelectorAll<HTMLElement>('a, button')]
      .filter((each) => each.checkVisibility())
      .map((each) => ({ text: each.innerText, box: each.getBoundingClientRect() }))
      .filter(({ box }) => box.width < 44 || box.height < 44)
      .map(({ text, box }) => `${text} ${box.width}×${box.height}`),
  )
  expect.soft(small, `${screen}：小于 44×44`).toEqual([])
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme })
    const { violations } = await new AxeBuilder({ page }).analyze()
    expect
      .soft(
        violations.filter(({ impact }) => impact === 'serious' || impact === 'critical'),
        `${screen}，${colorScheme}`,
      )
      .toEqual([])
  }
}

test('从写作页进来：没有图片，读取失败后重试', async ({ page }) => {
  await page.goto('/write')
  await page.getByRole('main').getByRole('link', { name: '图片' }).click()
  await expect(page.getByText('还没有图片')).toBeVisible()
  expect(page.url()).toBe(`${SITE}/write/images`)

  await page.route(LIST, (route) => route.abort())
  await page.reload()
  await expect(page.getByText('图片列表读不出来')).toBeVisible()
  await page.unroute(LIST)
  await page.getByRole('button', { name: '重试' }).click()
  await expect(page.getByText('还没有图片')).toBeVisible()
})

for (const [layout, width] of [
  ['电脑', 1280],
  ['手机菜单', 390],
] as const) {
  test(`「图片」页带着导航栏 — ${layout}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 })
    await page.goto('/write/images')
    await expect(page.getByRole('heading', { level: 1, name: '图片' })).toBeVisible()
    if (width < 768) await page.getByRole('button', { name: '菜单' }).click()

    const nav = page.getByRole('navigation', { name: '主导航' })
    await expect(nav.getByRole('link', { name: '博客' })).toBeVisible()
    await expect(nav.getByRole('link', { name: '账号' })).toBeVisible()
  })
}

test('删除在用的图片后读者看不到，恢复后又能看到', async ({ page }) => {
  await page.goto('/write/images')
  const url = await seedImage(page, '甲')
  const asReader = async () => (await page.request.get(url)).status()
  await page.reload()

  await expect(cards(page)).toHaveCount(1)
  await expect(cards(page)).toContainText('示例树林')
  await expect(cards(page)).toContainText('用在：《甲》（已发布）')
  await expect
    .poll(() => page.locator('main img').evaluate((img: HTMLImageElement) => img.naturalWidth))
    .toBe(600)

  await page.getByRole('button', { name: '删除', exact: true }).click()
  await expect(page.getByRole('dialog')).toContainText('甲（已发布，读者马上看不到这张图）')
  await page.getByRole('button', { name: '先不删' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByRole('button', { name: '删除', exact: true })).toBeFocused()
  expect(await asReader()).toBe(200)

  await page.getByRole('button', { name: '删除', exact: true }).click()
  await page.getByRole('button', { name: '删除图片' }).click()
  await expect(cards(page)).toContainText('以后找不回')
  expect(await asReader()).toBe(404)
  // Readers have lost it; the author still sees which one it is, and where it was used.
  await page.reload()
  await expect(cards(page)).toContainText('用在：《甲》（已发布）')
  await expect
    .poll(() => page.locator('main img').evaluate((img: HTMLImageElement) => img.naturalWidth))
    .toBe(600)

  await page.getByRole('button', { name: '恢复' }).click()
  await expect(page.getByRole('button', { name: '删除', exact: true })).toBeVisible()
  await expect(cards(page)).toContainText('用在：《甲》（已发布）')
  expect(await asReader()).toBe(200)
})

test('390px：已删除卡片上「…以后找不回」整段在同一行', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/write/images')
  await seedImage(page)
  await page.reload()
  await page.getByRole('button', { name: '删除', exact: true }).click()
  await page.getByRole('button', { name: '删除图片' }).click()
  await expect(cards(page)).toContainText('以后找不回')

  // The boxes of the text from the date to the last character: one row means one height.
  const rows = await cards(page)
    .getByText('以后找不回')
    .last()
    .evaluate((element) => {
      const walker = document.createTreeWalker(element.closest('li')!, NodeFilter.SHOW_TEXT)
      const texts: Text[] = []
      while (walker.nextNode()) texts.push(walker.currentNode as Text)
      const whole = texts.map((each) => each.data).join('')
      const tops = new Set<number>()
      let at = 0
      const from = whole.indexOf(' 以后找不回') - '2027-01-01'.length
      const to = whole.indexOf('以后找不回') + '以后找不回'.length
      for (const text of texts) {
        for (let i = 0; i < text.length; i++, at++) {
          if (at < from || at >= to) continue
          const range = document.createRange()
          range.setStart(text, i)
          range.setEnd(text, i + 1)
          tops.add(Math.round(range.getClientRects()[0]!.top))
        }
      }
      return tops.size
    })
  expect(rows).toBe(1)
})

test('320px：列表、确认框、出错与已删除', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 })
  await page.goto('/write/images')
  await seedImage(page)
  await seedImage(page, LONG)
  await page.reload()
  await expect(cards(page)).toHaveCount(2)
  await expectFits(page, '列表')

  const used = cards(page).filter({ hasText: '示例树林' })
  await used.getByRole('button', { name: '删除' }).click()
  await expectFits(page, '确认框')

  await page.route('**/api/v1/admin/media/*/delete', (route) => route.abort())
  await page.getByRole('button', { name: '删除图片' }).click()
  await expect(used.getByRole('alert')).toHaveText('没删成，请稍后再试')
  await expectFits(page, '没删成')

  await page.unroute('**/api/v1/admin/media/*/delete')
  await used.getByRole('button', { name: '删除' }).click()
  await page.getByRole('button', { name: '删除图片' }).click()
  await expect(page.getByRole('button', { name: '恢复' })).toBeVisible()
  await expectFits(page, '已删除')
})
