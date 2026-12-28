/** Where the keyboard goes on once what had the focus is gone (post-authoring). */
import { expect, test, type Browser, type Page } from '@playwright/test'
import { signIn } from './auth'
import { clearPosts, clearWorkingCopies } from './seed'

const POSTS = '/api/v1/admin/posts'

const title = (page: Page) => page.getByRole('textbox', { name: '标题' })
const status = (page: Page) => page.locator('main').getByRole('status')
const heading = (page: Page) => page.getByRole('heading', { level: 1 })
const button = (page: Page, name: string) =>
  page.locator('main').getByRole('button', { name, exact: true })

/** By the keyboard: the button has the focus when it is used. */
async function press(page: Page, name: string) {
  await button(page, name).focus()
  await page.keyboard.press('Enter')
}

async function answer(page: Page, name: string) {
  await page.getByRole('dialog').getByRole('button', { name, exact: true }).focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('dialog')).toHaveCount(0)
}

async function write(page: Page) {
  await page.goto('/write/edit')
  await title(page).fill('示例')
  await page.getByRole('textbox', { name: '摘要' }).fill('一句话')
  await page.getByRole('textbox', { name: '地址' }).fill('my-post')
  await page.getByRole('textbox', { name: '正文（Markdown）' }).fill('正文')
  await press(page, '保存草稿')
  await expect(status(page)).toContainText('已保存')
}

/** Leaves something unsaved behind, then opens the post again. */
async function leaveUnsaved(page: Page) {
  await write(page)
  await page.route(`**${POSTS}/*`, (route) =>
    route.request().method() === 'PUT' ? route.abort() : route.fallback(),
  )
  await title(page).fill('没保存的')
  await expect(status(page)).toHaveText('保存失败')
  page.once('dialog', (dialog) => dialog.accept())
  await page.reload()
  await page.unroute(`**${POSTS}/*`)
  await expect(button(page, '恢复')).toBeVisible()
}

async function meetConflict(page: Page, browser: Browser) {
  await write(page)
  const context = await browser.newContext()
  await signIn(context, 'author')
  const other = await context.newPage()
  await other.goto(page.url())
  await title(other).fill('别处写的')
  await press(other, '保存草稿')
  await expect(status(other)).toContainText('已保存')
  await context.close()
  await title(page).fill('这里写的')
  await expect(button(page, '用本机内容覆盖')).toBeVisible()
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

test.describe('写作页面的手机与无障碍', () => {
  test('按钮消失后焦点在标题上 / 恢复', async ({ page }) => {
    await leaveUnsaved(page)
    await press(page, '恢复')

    await expect(heading(page)).toBeFocused()
    await expect(heading(page)).toHaveAttribute('tabindex', '-1')
  })

  test('按钮消失后焦点在标题上 / 编辑页与列表里的丢弃', async ({ page }) => {
    await leaveUnsaved(page)
    await press(page, '丢弃')
    await answer(page, '先不丢弃')
    await expect(button(page, '丢弃')).toBeFocused()
    await page.goto('/write')
    await press(page, '丢弃')
    await answer(page, '丢弃')
    await expect(heading(page)).toHaveText('写作')
    await expect(heading(page)).toBeFocused()

    await leaveUnsaved(page)
    await press(page, '丢弃')
    await answer(page, '丢弃')
    await expect(heading(page)).toHaveText('编辑文章')
    await expect(heading(page)).toBeFocused()
  })

  for (const choice of ['用本机内容覆盖', '改用别处的版本']) {
    test(`按钮消失后焦点在标题上 / ${choice}`, async ({ page, browser }) => {
      await meetConflict(page, browser)
      await press(page, choice)

      await expect(button(page, choice)).toHaveCount(0)
      await expect(heading(page)).toBeFocused()
    })
  }

  test('按钮消失后焦点在标题上 / 重试', async ({ page, context }) => {
    await page.route(`**${POSTS}?*`, (route) => route.abort())
    await page.goto('/write')
    await expect(button(page, '重试')).toBeVisible()
    await page.unroute(`**${POSTS}?*`)
    await press(page, '重试')
    await expect(page.getByText('还没有文章')).toBeVisible()
    await expect(heading(page)).toBeFocused()

    await write(page)
    await page.route(`**${POSTS}/*`, (route) => route.abort())
    await page.reload()
    await expect(button(page, '重试')).toBeVisible()
    await page.unroute(`**${POSTS}/*`)
    await press(page, '重试')
    await expect(title(page)).toHaveValue('示例')
    await expect(heading(page)).toBeFocused()

    await signIn(context, 'author', { access: 'expired', session: 'down' })
    await title(page).fill('改过')
    await expect(button(page, '重试')).toBeVisible()
    await signIn(context, 'author')
    await press(page, '重试')
    await expect(status(page)).toContainText('已保存')
    await expect(heading(page)).toBeFocused()
  })

  test('按钮消失后焦点在标题上 / 下线', async ({ page }) => {
    await write(page)
    await press(page, '发布')
    await answer(page, '发布')
    await press(page, '下线')
    await answer(page, '下线')

    await expect(button(page, '下线')).toHaveCount(0)
    await expect(heading(page)).toBeFocused()
  })

  test('进出预览 / 电脑上：进去在文章标题上，回来在「预览」上', async ({ page }) => {
    await write(page)
    await press(page, '预览')
    await expect(heading(page)).toHaveText('示例')
    await expect(heading(page)).toBeFocused()
    await press(page, '返回编辑')

    await expect(button(page, '预览')).toBeFocused()
  })

  test('进出预览 / 手机上焦点留在切换按钮上', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 800 })
    await write(page)
    await press(page, '预览')
    await expect(page.locator('[data-post-body]')).toHaveText('正文')
    await expect(button(page, '预览')).toBeFocused()
    await press(page, '编辑')

    await expect(button(page, '编辑')).toBeFocused()
  })
})
