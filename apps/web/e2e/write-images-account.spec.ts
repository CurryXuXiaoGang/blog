/**
 * The image pages together with the header's 「登录」 or 「账号」 entry: leaving while an image is on
 * its way, login links once the login has expired, and an account whose language is English.
 */
import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { resetFakeAuth, setAccount, signIn } from './auth'
import { screenshot } from './image-samples'
import { clearMedia, clearPosts, clearWorkingCopies } from './seed'

const AUTH = 'http://localhost:5175'
const UPLOADS = '**/api/v1/admin/media/*'

const body = (page: Page) => page.getByRole('textbox', { name: '正文（Markdown）' })
const images = (page: Page) => page.getByRole('list', { name: '插入的图片' })
const picker = (page: Page) => page.locator('input[type="file"]')
const nav = (page: Page) => page.getByRole('navigation', { name: '主导航' })
const loginTo = (page: Page) => `${AUTH}/login?next=${encodeURIComponent(page.url())}`

/** The header asks the login service once per page: from here on it says 「登录」. */
const headerSignedOut = (context: BrowserContext) =>
  signIn(context, 'author', { session: 'expired' })
const expire = (context: BrowserContext) =>
  signIn(context, 'author', { access: 'expired', session: 'expired' })

async function expectHeaderLogin(page: Page): Promise<void> {
  const link = nav(page).getByRole('link', { name: '登录' })
  // The address is read again as the link is about to be used.
  await link.focus()
  await expect(link).toHaveAttribute('href', loginTo(page))
}

/** Every login link outside the header leads back to this page; returns how many there are. */
async function expectNoticeLogins(page: Page): Promise<number> {
  const links = page.getByRole('main').getByRole('link', { name: '去登录' })
  await expect(links.first()).toBeVisible()
  for (const link of await links.all()) await expect(link).toHaveAttribute('href', loginTo(page))
  return links.count()
}

test.beforeEach(async () => {
  await resetFakeAuth()
  clearPosts()
  clearWorkingCopies()
  clearMedia()
})

test.afterAll(async () => {
  await resetFakeAuth()
  clearPosts()
  clearWorkingCopies()
  clearMedia()
})

for (const [layout, width] of [
  ['电脑', 1280],
  ['手机菜单', 390],
] as const) {
  test(`图片没传完时点页眉「登录」先问 — ${layout}`, async ({ page, context }) => {
    await headerSignedOut(context)
    await page.setViewportSize({ width, height: 844 })
    const asked: string[] = []
    page.on('dialog', (dialog) => {
      asked.push(dialog.type())
      return dialog.dismiss()
    })
    await page.goto('/write/edit')
    await body(page).fill('甲')
    await page.route(UPLOADS, () => {})
    await picker(page).setInputFiles(await screenshot(page, 600, 400))
    await expect(images(page)).toContainText('上传中')
    await expect(page.locator('main').getByRole('status')).toContainText('已保存')
    const address = page.url()

    if (width < 768) await page.getByRole('button', { name: '菜单' }).click()
    await nav(page).getByRole('link', { name: '登录' }).click()

    expect(asked).toEqual(['confirm'])
    await expect(page).toHaveURL(address)
    await expect(images(page)).toContainText('上传中')
  })
}

test('编辑页登录过期：页眉与提示框的登录链接都带回本页', async ({ page, context }) => {
  await headerSignedOut(context)
  await page.goto('/write/edit')
  await body(page).fill('甲')
  await expect(page.locator('main').getByRole('status')).toContainText('已保存')

  await expire(context)
  await picker(page).setInputFiles(await screenshot(page, 600, 400))
  await expect(images(page)).toContainText('没传上去')

  await expectHeaderLogin(page)
  expect(await expectNoticeLogins(page)).toBeGreaterThanOrEqual(1)
})

test('图片页登录过期：页眉、卡片里与列表上方的登录链接都带回本页', async ({ page, context }) => {
  await headerSignedOut(context)
  await page.goto('/write/images')
  const file = await screenshot(page, 600, 400)
  const uploaded = await page.request.put(`/api/v1/admin/media/${crypto.randomUUID()}`, {
    headers: { Origin: 'http://localhost:3100', 'Content-Type': file.mimeType },
    data: file.buffer,
  })
  expect(uploaded.status()).toBe(201)
  await page.reload()
  const cards = page.getByRole('list', { name: '图片' }).locator(':scope > li')
  await expect(cards).toHaveCount(1)

  await expire(context)
  await page.getByRole('button', { name: '删除', exact: true }).click()
  await expectHeaderLogin(page)
  await expectNoticeLogins(page)

  await page.reload()
  await expectHeaderLogin(page)
  expect(await expectNoticeLogins(page)).toBe(1)
  await expect(cards).toHaveCount(0)
})

test('写作页面的界面语言 / 账号语言是英文：图片页与首页都是英文', async ({ page, context }) => {
  await setAccount({ language: 'en' })
  await signIn(context, 'author')
  await page.goto('/write/images')

  const english = page.getByRole('navigation', { name: 'Main' })
  await expect(english.getByRole('link', { name: 'Account' })).toBeVisible()
  await expect(page.getByRole('heading', { level: 1, name: 'Images' })).toBeVisible()
  await expect(page.getByText('No images yet')).toBeVisible()
  await expect(page.locator('html')).toHaveAttribute('lang', 'en')

  await english.getByRole('link', { name: 'Blog' }).click()

  await expect(page).toHaveURL('http://localhost:3100/')
  await expect(page.locator('html')).toHaveAttribute('lang', 'en')
  await expect(
    page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Account' }),
  ).toBeVisible()
})
