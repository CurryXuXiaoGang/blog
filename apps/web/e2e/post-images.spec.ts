/**
 * Images where they are read: on the article page and in the preview (post-reading,
 * post-authoring), and the sizes of what is pressed in the preview.
 */
import { expect, test, type Locator, type Page } from '@playwright/test'
import { refreshCount, signIn } from './auth'
import { screenshot } from './image-samples'
import { clearMedia, clearPosts, clearWorkingCopies, seedPosts } from './seed'

const LOCAL = `/media/${'0123456789abcdef'.repeat(2)}-1600x1200.png`
const BELOW = '图片下面的一段文字'
const SECTIONS = '## 一\n\n## 二\n\n## 三\n\n```bash\necho one\n```'

const field = (page: Page, name: string) => page.getByRole('textbox', { name })
const body = (page: Page) => field(page, '正文（Markdown）')
const button = (page: Page, name: string) =>
  page.locator('main').getByRole('button', { name, exact: true })
const postBody = (page: Page) => page.locator('[data-post-body]')

const loaded = (image: Locator) =>
  image.evaluate((each: HTMLImageElement) => (each.complete ? each.naturalWidth : 0))
const fitsAcross = (page: Page) =>
  page.evaluate(() => {
    const { scrollWidth, clientWidth } = document.documentElement
    return scrollWidth <= clientWidth
  })

/** Whether a finger anywhere in the 44px square around its middle would press it. */
const pressable = (target: Locator) =>
  target.evaluate((element) => {
    element.scrollIntoView({ block: 'center' })
    const { left, top, width, height } = element.getBoundingClientRect()
    return [-21.5, 21.5].every((across) =>
      [-21.5, 21.5].every(
        (down) =>
          document.elementFromPoint(left + width / 2 + across, top + height / 2 + down) === element,
      ),
    )
  })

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

for (const found of [true, false]) {
  test(`图片晚到，下面的文字不动 — ${found ? '打得开' : '404，原处显示描述'}`, async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 800 })
    seedPosts([
      {
        slug: 'late',
        title: '示例',
        body: `![示例树林](${LOCAL})\n\n${BELOW}`,
        publishedAt: '2026-12-20T00:00:00Z',
      },
    ])
    await page.goto('/write')
    const png = (await screenshot(page, 1600, 1200)).buffer
    let release = () => {}
    const held = new Promise<void>((resolve) => (release = resolve))
    await page.route('**/media/**', async (route) => {
      await held
      // With nothing behind the address, the real answer is 404.
      await (found ? route.fulfill({ contentType: 'image/png', body: png }) : route.continue())
    })
    await page.goto('/posts/late/', { waitUntil: 'domcontentloaded' })
    const image = page.getByRole('img', { name: '示例树林' })
    const below = page.getByText(BELOW)
    await page.evaluate(() => document.fonts.ready)
    const before = (await below.boundingBox())!.y
    await page.waitForTimeout(3000)

    const answered = page.waitForResponse('**/media/**')
    release()
    expect((await answered).status()).toBe(found ? 200 : 404)
    await expect.poll(() => image.evaluate((each: HTMLImageElement) => each.complete)).toBe(true)

    expect(await loaded(image)).toBe(found ? 1600 : 0)
    expect((await below.boundingBox())!.y - before).toBe(0)
    const box = (await image.boundingBox())!
    expect(box.height).toBeCloseTo((box.width * 3) / 4, 0)
    expect(await fitsAcross(page)).toBe(true)
  })
}

test('很宽的外部图片在 320px 不超过正文栏，地址和尺寸不改', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 })
  const url = 'https://example.com/a.png'
  seedPosts([
    { slug: 'wide', title: '示例', body: `![宽图](${url})`, publishedAt: '2026-12-20T00:00:00Z' },
  ])
  await page.goto('/write')
  const png = (await screenshot(page, 3000, 1000)).buffer
  await page.route('https://example.com/**', (route) =>
    route.fulfill({ contentType: 'image/png', body: png }),
  )
  await page.goto('/posts/wide/')
  const image = page.getByRole('img', { name: '宽图' })

  await expect.poll(() => loaded(image)).toBe(3000)
  await expect(image).toHaveAttribute('src', url)
  expect(await image.getAttribute('width')).toBeNull()
  expect(await image.getAttribute('height')).toBeNull()
  const column = (await postBody(page).boundingBox())!.width
  expect((await image.boundingBox())!.width).toBeLessThanOrEqual(column)
  expect(await fitsAcross(page)).toBe(true)
})

test('草稿预览看得到图，公开地址 404；登录过期时续期一次后照样看得到', async ({
  page,
  context,
  playwright,
  baseURL,
}) => {
  await page.goto('/write/edit', { waitUntil: 'networkidle' })
  await field(page, '标题').fill('示例')
  await body(page).fill('甲')
  await page.locator('input[type="file"]').setInputFiles(await screenshot(page, 600, 400))
  await expect(page.getByRole('list', { name: '插入的图片' })).toContainText('已传好')
  const address = /\/media\/[^)]+/.exec(await body(page).inputValue())![0]
  await expect(page.locator('main').getByRole('status')).toContainText('已保存')

  const anonymous = await playwright.request.newContext({ baseURL })
  expect((await anonymous.get(address)).status()).toBe(404)
  await anonymous.dispose()

  await context.clearCookies({ name: 'cx_access' })
  const renewals = await refreshCount()
  await button(page, '预览').click()
  const image = postBody(page).locator('img')

  await expect.poll(() => loaded(image)).toBe(600)
  await expect(image).toHaveAttribute('src', /^\/api\/v1\/admin\/media\/[0-9a-f-]{36}\/content$/)
  expect(await refreshCount()).toBe(renewals + 1)
})

test('预览里引用的图已经没有：原处显示描述，其余照常', async ({ page }) => {
  await page.goto('/write/edit', { waitUntil: 'networkidle' })
  await field(page, '标题').fill('示例')
  await body(page).fill(`![示例树林](${LOCAL})\n\n${BELOW}`)
  const answered = page.waitForResponse('**/api/v1/admin/media/*/content')
  await button(page, '预览').click()

  expect((await answered).status()).toBe(404)
  const image = page.getByRole('img', { name: '示例树林' })
  await expect(image).toBeVisible()
  expect(await loaded(image)).toBe(0)
  await expect(postBody(page)).toContainText(BELOW)
})

for (const width of [320, 375, 1280]) {
  test(`预览里「复制」与目录链接不小于 44×44 — ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 })
    await page.goto('/write/edit', { waitUntil: 'networkidle' })
    await field(page, '标题').fill('示例')
    await body(page).fill(SECTIONS)
    await button(page, '预览').click()
    await expect(postBody(page)).toBeVisible()
    if (width < 1024) await page.locator('article summary').click()

    expect(await pressable(postBody(page).getByRole('button', { name: '复制' }))).toBe(true)
    const links = page.locator('article a:visible')
    await expect(links).toHaveCount(3)
    for (const link of await links.all()) {
      const box = (await link.boundingBox())!
      expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44)
      expect(await pressable(link)).toBe(true)
    }
    expect(await fitsAcross(page)).toBe(true)
  })
}

test('文章页的「复制」还是原来的大小', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  seedPosts([{ slug: 'sizes', title: '示例', body: SECTIONS, publishedAt: '2026-12-20T00:00:00Z' }])
  await page.goto('/posts/sizes/', { waitUntil: 'networkidle' })
  const copy = postBody(page).getByRole('button', { name: '复制' })

  expect((await copy.boundingBox())!.height).toBeLessThan(44)
  expect(await copy.evaluate((each) => getComputedStyle(each, '::after').content)).toBe('none')
  expect(await pressable(copy)).toBe(false)
})
