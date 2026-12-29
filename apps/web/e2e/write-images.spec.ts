/**
 * Putting images into a post, through the real API into the local stand-in for S3, up to what a
 * reader sees (post-authoring).
 */
import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { signIn } from './auth'
import { screenshot } from './image-samples'
import { clearMedia, clearPosts, clearWorkingCopies } from './seed'

const POSTS = '/api/v1/admin/posts'
const UPLOADS = '**/api/v1/admin/media/*'

const field = (page: Page, name: string) => page.getByRole('textbox', { name })
const body = (page: Page) => field(page, '正文（Markdown）')
const status = (page: Page) => page.locator('main').getByRole('status')
const button = (page: Page, name: string) =>
  page.locator('main').getByRole('button', { name, exact: true })
const images = (page: Page) => page.getByRole('list', { name: '插入的图片' })
const picker = (page: Page) => page.locator('input[type="file"]')

/** Reads through the page, so that the browser adds the login cookie. */
const read = (page: Page, url: string) =>
  page.evaluate(async (from) => (await (await fetch(from)).json()) as unknown, url)
const savedBody = async (page: Page) => {
  const id = new URL(page.url()).searchParams.get('id')
  return ((await read(page, `${POSTS}/${id}`)) as { bodyMarkdown: string }).bodyMarkdown
}
const total = async (page: Page) =>
  ((await read(page, '/api/v1/admin/media')) as { total: number }).total

const sample = (page: Page) => screenshot(page, 600, 400)
const asksBeforeLeaving = (page: Page) =>
  page.evaluate(() => {
    const event = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(event)
    return event.defaultPrevented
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

test('多选两张后继续打字，填描述，发布后读者看得到', async ({ page, browser }) => {
  await page.goto('/write/edit')
  await field(page, '标题').fill('示例')
  await field(page, '摘要').fill('一句话')
  await field(page, '地址').fill('with-images')
  await body(page).fill('甲')
  const file = await sample(page)

  await picker(page).setInputFiles([file, file])
  await expect(body(page)).toHaveValue(/!\[\]\(\/media\/[\s\S]*!\[\]\(\/media\//)
  await body(page).pressSequentially('乙')
  await expect(images(page).getByText('已传好')).toHaveCount(2)

  await expect(body(page)).toHaveValue(
    /^甲\n!\[\]\(\/media\/[0-9a-f]{32}-600x400\.png\)\n!\[\]\(\/media\/[0-9a-f]{32}-600x400\.png\)\n乙$/,
  )
  await expect(status(page)).toContainText('已保存')
  expect(await savedBody(page)).toBe(await body(page).inputValue())
  expect(await total(page)).toBe(2)
  expect(await asksBeforeLeaving(page)).toBe(false)

  await button(page, '发布').click()
  await expect(page.getByRole('dialog')).toContainText('有 2 张图片没写描述')
  await page.getByRole('dialog').getByRole('button', { name: '先不发布' }).click()
  const first = images(page).getByRole('textbox').first()
  await first.fill('示例树林')
  await expect(body(page)).toHaveValue(/!\[示例树林\]/)
  await button(page, '发布').click()
  await expect(page.getByRole('dialog')).toContainText('有 1 张图片没写描述')
  await page.getByRole('dialog').getByRole('button', { name: '发布', exact: true }).click()
  await expect(page.getByRole('link', { name: '查看文章' })).toBeVisible()

  const reader = await browser.newContext()
  const article = await reader.newPage()
  await article.goto('/posts/with-images/')
  const shown = article.locator('article img')
  await expect(shown).toHaveCount(2)
  await expect(shown.first()).toHaveAttribute('alt', '示例树林')
  for (const image of await shown.all()) {
    await image.scrollIntoViewIfNeeded()
    await expect.poll(() => image.evaluate((each: HTMLImageElement) => each.naturalWidth)).toBe(600)
  }
  await reader.close()
})

test('断网失败后离开有提示，重试后图片总数为 1', async ({ page }) => {
  await page.goto('/write/edit')
  await body(page).fill('甲')
  await page.route(UPLOADS, (route) => route.abort('internetdisconnected'))

  await picker(page).setInputFiles(await sample(page))

  await expect(images(page)).toContainText('没传上去：网络断了。正文和图片都还在。')
  await expect(body(page)).toHaveValue(/^甲\n!\[\]\(\/media\//)
  await expect(status(page)).toContainText('已保存')
  expect(await asksBeforeLeaving(page)).toBe(true)

  await page.unroute(UPLOADS)
  await images(page).getByRole('button', { name: '重试' }).click()

  await expect(images(page)).toContainText('已传好')
  expect(await total(page)).toBe(1)
  expect(await asksBeforeLeaving(page)).toBe(false)
})

test('拖入与粘贴图片', async ({ page }) => {
  await page.goto('/write/edit')
  const file = await sample(page)
  for (const kind of ['paste', 'drop']) {
    await body(page).evaluate(
      (input, { kind, bytes }) => {
        const data = new DataTransfer()
        data.items.add(new File([new Uint8Array(bytes)], 'a.png', { type: 'image/png' }))
        const init = { bubbles: true, cancelable: true }
        input.dispatchEvent(
          kind === 'paste'
            ? new ClipboardEvent('paste', { ...init, clipboardData: data })
            : new DragEvent('drop', { ...init, dataTransfer: data }),
        )
      },
      { kind, bytes: [...file.buffer] },
    )
  }

  await expect(images(page).getByText('已传好')).toHaveCount(2)
  expect(await total(page)).toBe(2)
})

test('320px：没有横向滚动，按钮与输入框够大，无障碍检查通过', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 })
  await page.goto('/write/edit')
  await page.route(UPLOADS, (route) => route.abort())
  const svg = {
    name: `${'a'.repeat(80)}.svg`,
    mimeType: 'image/svg+xml',
    buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'),
  }

  await picker(page).setInputFiles([await sample(page), svg])
  await expect(images(page)).toContainText('没传上去')
  await expect(images(page)).toContainText('只支持 JPEG、PNG、WebP、GIF')

  expect(
    await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    '320px 下出现横向滚动',
  ).toBe(true)
  const targets = [
    button(page, '插入图片'),
    button(page, '重试'),
    button(page, '从正文删掉'),
    button(page, '知道了'),
    images(page).getByRole('textbox'),
  ]
  for (const target of targets) {
    const box = (await target.boundingBox())!
    expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44)
  }
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme })
    const { violations } = await new AxeBuilder({ page }).analyze()
    expect(
      violations.filter(({ impact }) => impact === 'serious' || impact === 'critical'),
    ).toEqual([])
  }
})
