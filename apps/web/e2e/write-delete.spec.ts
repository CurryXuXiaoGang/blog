/** Deleting a draft, and editing one deleted on another device (post-authoring). */
import { expect, test, type Browser, type Page } from '@playwright/test'
import { signIn } from './auth'
import { clearPosts, clearWorkingCopies } from './seed'

const POSTS = '/api/v1/admin/posts'
const DELETED = '这篇草稿已经删除'
const SAVE_AS_NEW = '另存为新草稿'

type Post = { id: string; title: string }

const title = (page: Page) => page.getByRole('textbox', { name: '标题' })
const status = (page: Page) => page.getByRole('status')
const button = (page: Page, name: string) =>
  page.locator('main').getByRole('button', { name, exact: true })
const question = (page: Page) => page.getByRole('dialog')
const answer = (page: Page, name: string) =>
  question(page).getByRole('button', { name, exact: true })
const idOf = (page: Page) => new URL(page.url()).searchParams.get('id')!

/** Reads through the page, so that the browser adds the login cookie. */
const posts = async (page: Page) => {
  const list = await page.evaluate(
    async (url) => (await (await fetch(url)).json()) as unknown,
    POSTS,
  )
  return (list as { items: Post[] }).items
}

const stored = (page: Page) =>
  page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith('cx-write:backup')))

/** Creates a draft and returns its address. */
async function write(page: Page, text: string) {
  await page.goto('/write/edit')
  await title(page).fill(text)
  await button(page, '保存草稿').click()
  await expect(status(page)).toContainText('已保存')
  return page.url()
}

async function remove(page: Page) {
  await button(page, '删除草稿').click()
  await answer(page, '删除草稿').click()
}

/** The same author on a second device, with the post open. */
async function secondDevice(browser: Browser, address: string) {
  const context = await browser.newContext()
  await signIn(context, 'author')
  const page = await context.newPage()
  await page.goto(address)
  await expect(title(page)).toBeEditable()
  return page
}

/** The phone has the draft open when the computer deletes it. */
async function deleteElsewhere(phone: Page, browser: Browser) {
  const address = await write(phone, '原样')
  const computer = await secondDevice(browser, address)
  await remove(computer)
  await expect(computer).toHaveURL('/write')
  await computer.context().close()
  await title(phone).fill('手机上写的')
  await expect(phone.locator('main')).toContainText(DELETED)
  return address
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

test.describe('删除草稿的入口与确认', () => {
  test('取消，再确认删除', async ({ page }) => {
    await write(page, '示例')
    await button(page, '删除草稿').click()
    await expect(question(page)).toContainText('“示例”删掉后找不回来')
    await answer(page, '先不删').click()
    await expect(question(page)).toHaveCount(0)
    await expect(title(page)).toHaveValue('示例')
    expect(await posts(page)).toHaveLength(1)

    await remove(page)

    await expect(page).toHaveURL('/write')
    await expect(page.getByText('还没有文章')).toBeVisible()
    expect(await stored(page)).toEqual([])
  })

  test('发布过的文章', async ({ page }) => {
    await write(page, '示例')
    await page.getByRole('textbox', { name: '摘要' }).fill('一句话')
    await page.getByRole('textbox', { name: '地址' }).fill('my-post')
    await page.getByRole('textbox', { name: '正文（Markdown）' }).fill('正文')
    await button(page, '发布').click()
    await answer(page, '发布').click()
    await expect(button(page, '下线')).toBeVisible()
    await expect(button(page, '删除草稿')).toHaveCount(0)

    await button(page, '下线').click()
    await answer(page, '下线').click()
    await expect(button(page, '下线')).toHaveCount(0)
    await expect(button(page, '删除草稿')).toHaveCount(0)
  })
})

test.describe('删除草稿的结果处理', () => {
  test('有待发的自动保存时删除', async ({ page }) => {
    await write(page, '示例')
    const writes: string[] = []
    page.on('request', (request) => {
      if (request.method() !== 'GET' && request.url().includes(POSTS)) {
        writes.push(new URL(request.url()).pathname.replace(/^.*\//, ''))
      }
    })
    await title(page).fill('改过')
    await remove(page)
    await expect(page).toHaveURL('/write')
    await expect(page.getByText('还没有文章')).toBeVisible()

    expect(writes).toEqual(['delete'])
    expect(await stored(page)).toEqual([])
  })

  test('版本过期', async ({ page, browser }) => {
    const address = await write(page, '示例')
    const other = await secondDevice(browser, address)
    await title(other).fill('别处写的')
    await button(other, '保存草稿').click()
    await expect(status(other)).toContainText('已保存')
    await remove(page)

    const reason = page.locator('main').getByRole('alert')
    await expect(reason).toContainText('内容已在别处改过')
    const [text, clicked] = [
      (await reason.boundingBox())!,
      (await button(page, '删除草稿').boundingBox())!,
    ]
    // In the same card, with nothing but other buttons and their hints between.
    expect(Math.abs(text.x - clicked.x)).toBeLessThan(clicked.width)
    expect(Math.abs(text.y - clicked.y)).toBeLessThan(400)
    await expect(title(page)).toBeEditable()
    expect((await posts(page)).map((post) => post.title)).toEqual(['别处写的'])
    await other.context().close()
  })

  test('已在别处发布', async ({ page, browser }) => {
    const address = await write(page, '示例')
    await page.getByRole('textbox', { name: '摘要' }).fill('一句话')
    await page.getByRole('textbox', { name: '地址' }).fill('my-post')
    await page.getByRole('textbox', { name: '正文（Markdown）' }).fill('正文')
    await button(page, '保存草稿').click()
    await expect(status(page)).toContainText('已保存')
    const other = await secondDevice(browser, address)
    await button(other, '发布').click()
    await answer(other, '发布').click()
    await expect(button(other, '下线')).toBeVisible()
    await remove(page)

    await expect(page.locator('main').getByRole('alert')).toContainText('已经发布过，不能删除')
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('修改已发布的文章')
    await expect(button(page, '删除草稿')).toHaveCount(0)
    await other.context().close()
  })

  test('删除请求网络失败后重试', async ({ page }) => {
    await write(page, '示例')
    let sent = 0
    await page.route(`**${POSTS}/*/delete`, async (route) => {
      sent += 1
      if (sent > 1) return route.fallback()
      await route.fetch()
      await route.abort()
    })
    await remove(page)
    await expect(page.locator('main').getByRole('alert')).toContainText('没确认删掉，请重试')
    await expect(title(page)).toHaveValue('示例')

    await remove(page)

    await expect(page).toHaveURL('/write')
    await expect(page.getByText('还没有文章')).toBeVisible()
    expect(sent).toBe(2)
  })
})

test.describe('正在编辑的草稿已被删除', () => {
  test('另一台设备删掉后另存', async ({ page, browser }) => {
    await deleteElsewhere(page, browser)
    const old = idOf(page)
    expect(await posts(page)).toEqual([])
    await button(page, SAVE_AS_NEW).click()
    await expect(status(page)).toContainText('已保存')

    await expect(page.locator('main')).not.toContainText(DELETED)
    expect(idOf(page)).not.toBe(old)
    expect(new URL(page.url()).searchParams.has('new')).toBe(false)
    expect(await posts(page)).toEqual([
      expect.objectContaining({ id: idOf(page), title: '手机上写的' }),
    ])
    expect(await stored(page)).toEqual([])
  })

  test('丢弃', async ({ page, browser }) => {
    await deleteElsewhere(page, browser)
    await button(page, '丢弃本机内容').click()
    await expect(question(page)).toContainText('“手机上写的”丢弃后找不回来。')
    await answer(page, '先不丢弃').click()
    await expect(page.locator('main')).toContainText(DELETED)
    expect(await stored(page)).toHaveLength(1)
    await button(page, '丢弃本机内容').click()
    await answer(page, '丢弃').click()

    await expect(page).toHaveURL('/write')
    await expect(page.getByText('还没有文章')).toBeVisible()
    expect(await stored(page)).toEqual([])
  })

  test('关掉页面后再打开', async ({ page, browser, context }) => {
    const address = await deleteElsewhere(page, browser)
    await page.close()
    const again = await context.newPage()
    await again.goto(address)

    await expect(again.locator('main')).toContainText(DELETED)
    await expect(title(again)).toHaveValue('手机上写的')
    await expect(button(again, SAVE_AS_NEW)).toBeVisible()
    await expect(button(again, '丢弃本机内容')).toBeVisible()
    expect(await posts(again)).toEqual([])
  })
})
