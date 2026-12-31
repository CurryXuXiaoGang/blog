/** Changes made in two places and saves whose answer got lost (post-authoring). */
import { expect, test, type Browser, type Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { signIn } from './auth'
import { clearPosts, clearWorkingCopies } from './seed'

const POSTS = '/api/v1/admin/posts'
const OVERWRITE = '用本机内容覆盖'
const TAKE_THEIRS = '改用别处的版本'

const body = (page: Page) => page.getByRole('textbox', { name: '正文（Markdown）' })
const status = (page: Page) => page.getByRole('status')
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const theirs = (page: Page, name: string) => page.getByRole('textbox', { name: `${name} 别处版本` })
const mine = (page: Page, name: string) => page.getByRole('textbox', { name: `${name} 本机内容` })

/** Reads through the page, so that the browser adds the login cookie. */
const saved = (page: Page) =>
  page.evaluate(
    async (url) => ((await (await fetch(url)).json()) as { bodyMarkdown: string }).bodyMarkdown,
    `${POSTS}/${new URL(page.url()).searchParams.get('id')}`,
  )

/** Creates a post and returns its address. */
async function write(page: Page, text: string) {
  await page.goto('/write/edit')
  await body(page).fill(text)
  await button(page, '保存草稿').click()
  await expect(status(page)).toContainText('已保存')
  return page.url()
}

async function save(page: Page, text: string) {
  await body(page).fill(text)
  await button(page, '保存草稿').click()
  await expect(status(page)).toContainText('已保存')
}

/** The same author on a second device, with the post open. */
async function secondDevice(browser: Browser, address: string, original: string) {
  const context = await browser.newContext()
  await signIn(context, 'author')
  const page = await context.newPage()
  await page.goto(address)
  await expect(body(page)).toHaveValue(original)
  return page
}

/** Lets the next save reach the server and drops the answer. Resolves to how many were sent. */
async function loseNextSave(page: Page) {
  const seen = { saves: 0 }
  await page.route(`**${POSTS}/*`, async (route) => {
    if (route.request().method() !== 'PUT') return route.fallback()
    seen.saves += 1
    if (seen.saves > 1) return route.fallback()
    await route.fetch()
    await route.abort()
  })
  return seen
}

test.beforeEach(async ({ context }) => {
  clearPosts()
  clearWorkingCopies()
  await signIn(context, 'author')
})

test.afterAll(() => {
  clearPosts()
  clearWorkingCopies()
})

test.describe('两处修改的冲突处理', () => {
  test('手机与电脑先后保存，再选择用本机内容', async ({ page: phone, browser }) => {
    await phone.setViewportSize({ width: 320, height: 640 })
    const address = await write(phone, '原样')
    const computer = await secondDevice(browser, address, '原样')
    await save(computer, '甲')
    const long = `乙${'https://example.com/'.repeat(20)}`
    await body(phone).fill(long)

    await expect(button(phone, OVERWRITE)).toBeVisible()
    await expect(theirs(phone, '正文')).toHaveValue('甲')
    await expect(mine(phone, '正文')).toHaveValue(long)
    await expect(body(phone)).toHaveValue(long)
    expect(await saved(phone)).toBe('甲')
    expect(
      await phone.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
      '320px 下出现横向滚动',
    ).toBe(true)
    for (const name of [OVERWRITE, TAKE_THEIRS]) {
      const box = (await button(phone, name).boundingBox())!
      expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44)
    }
    for (const colorScheme of ['light', 'dark'] as const) {
      await phone.emulateMedia({ colorScheme })
      const { violations } = await new AxeBuilder({ page: phone }).analyze()
      expect(
        violations.filter(({ impact }) => impact === 'serious' || impact === 'critical'),
      ).toEqual([])
    }

    await button(phone, OVERWRITE).click()
    await expect(status(phone)).toContainText('已保存')
    await expect(button(phone, OVERWRITE)).toHaveCount(0)
    expect(await saved(phone)).toBe(long)
    await computer.context().close()
  })

  test('键盘保存遇到冲突：焦点到页面标题，页面不滚动', async ({ page: phone, browser }) => {
    const address = await write(phone, '原样')
    const computer = await secondDevice(browser, address, '原样')
    await save(computer, '甲')
    await body(phone).fill('乙')
    await button(phone, '保存草稿').focus()
    const before = await phone.evaluate(() => window.scrollY)
    await phone.keyboard.press('Enter')

    await expect(button(phone, OVERWRITE)).toBeAttached()
    await expect(phone.getByRole('heading', { level: 1 })).toBeFocused()
    expect(await phone.evaluate(() => window.scrollY)).toBe(before)
    await computer.context().close()
  })

  test('手机与电脑先后保存，再改用别处的版本', async ({ page: phone, browser }) => {
    const address = await write(phone, '原样')
    const computer = await secondDevice(browser, address, '原样')
    await save(computer, '甲')
    await body(phone).fill('乙')
    await button(phone, TAKE_THEIRS).click()

    await expect(body(phone)).toHaveValue('甲')
    await expect(status(phone)).toContainText('已保存')
    expect(await saved(phone)).toBe('甲')
    expect(
      await phone.evaluate(() =>
        Object.keys(localStorage).filter((k) => k.startsWith('cx-write:backup')),
      ),
    ).toEqual([])
    await computer.context().close()
  })
})

test.describe('两处修改的冲突处理_还没选时', () => {
  for (const width of [375, 1280]) {
    test(`两处修改的冲突处理 / 还没选时只有预览可用 — ${width}px`, async ({ page, browser }) => {
      await page.setViewportSize({ width, height: 800 })
      const address = await write(page, '原样')
      const computer = await secondDevice(browser, address, '原样')
      await computer.getByRole('textbox', { name: '摘要' }).fill('别处写的摘要')
      await save(computer, '甲')
      const lines = Array.from({ length: 80 }, (_, i) => `第 ${i + 1} 行`).join('\n')
      await body(page).fill(lines)
      await expect(button(page, OVERWRITE)).toBeVisible()

      for (const name of ['保存草稿', '发布', '删除草稿']) {
        await expect(button(page, name), name).toBeDisabled()
        await expect(button(page, name), name).toHaveAccessibleDescription(
          /保存失败：内容已在别处改过。请选“用本机内容覆盖”或“改用别处的版本”。/,
        )
      }
      await expect(page.getByRole('definition').filter({ hasText: '别处写的摘要' })).toBeVisible()
      await expect(page.getByRole('definition').filter({ hasText: /^（空）$/ })).toBeVisible()

      // Long text scrolls by itself, by the keyboard as well.
      const text = mine(page, '正文')
      expect((await text.boundingBox())!.height).toBeLessThan(300)
      await text.focus()
      await page.keyboard.press('ControlOrMeta+End')
      await page.keyboard.press('PageDown')
      await expect.poll(() => text.evaluate((element) => element.scrollTop)).toBeGreaterThan(0)
      await page.keyboard.type('x')
      await expect(text).toHaveValue(lines)

      await page.locator('main').getByRole('button', { name: '预览' }).first().click()
      await expect(page.locator('[data-post-body]')).toContainText('第 80 行')
      await page.getByRole('button', { name: /^(返回编辑|编辑)$/ }).click()
      await button(page, OVERWRITE).click()
      await expect(status(page)).toContainText('已保存')
      await expect(button(page, '保存草稿')).toBeEnabled()
      await computer.context().close()
    })
  }
})

test.describe('保存没收到回音', () => {
  test('回音丢失后又断网重试', async ({ page }) => {
    await write(page, '原样')
    const seen = await loseNextSave(page)
    let reads = 0
    await page.route(`**${POSTS}/*`, (route) => {
      if (route.request().method() !== 'GET') return route.fallback()
      reads += 1
      return reads > 2 ? route.fallback() : route.abort('internetdisconnected')
    })
    await body(page).fill('第一次')
    await expect(status(page)).toHaveText('保存失败')
    for (const [index, text] of ['第二次', '第三次'].entries()) {
      await body(page).fill(text)
      await expect.poll(() => reads).toBe(index + 1)
      await expect(status(page)).toHaveText('保存失败')
    }
    expect(seen.saves).toBe(1)

    await body(page).fill('最后的内容')
    await expect(status(page)).toContainText('已保存')

    await expect(button(page, OVERWRITE)).toHaveCount(0)
    expect(seen.saves).toBe(2)
    expect(await saved(page)).toBe('最后的内容')
  })

  test('别处确实改过', async ({ page, browser }) => {
    const address = await write(page, '原样')
    const seen = await loseNextSave(page)
    await body(page).fill('第一次')
    await expect(status(page)).toHaveText('保存失败')
    const other = await secondDevice(browser, address, '第一次')
    await save(other, '别处写的')
    await body(page).fill('第二次')

    await expect(button(page, OVERWRITE)).toBeVisible()
    await expect(theirs(page, '正文')).toHaveValue('别处写的')
    await expect(mine(page, '正文')).toHaveValue('第二次')
    expect(seen.saves).toBe(1)
    expect(await saved(page)).toBe('别处写的')
    await other.context().close()
  })
})
