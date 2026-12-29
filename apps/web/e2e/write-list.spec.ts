/** The author's list of posts on /write (post-authoring), written through the authoring API. */
import { randomUUID } from 'node:crypto'
import { expect, test, type APIRequestContext } from '@playwright/test'
import { signIn } from './auth'
import { clearPosts, clearWorkingCopies, setSavedAt } from './seed'

const SITE = 'http://localhost:3100'
const POSTS = '/api/v1/admin/posts'
const LIST_REQUEST = '**/api/v1/admin/posts?*'
const TIME = String.raw`\d{4}-\d{2}-\d{2}`
/** The hover background of a secondary button, light scheme. */
const WARM = 'rgb(243, 244, 245)'

/** Writes to the authoring API as the author. */
async function writer(request: APIRequestContext) {
  const token = await request.get('http://127.0.0.1:5175/e2e/token?sub=e2e-author')
  const headers = {
    Origin: SITE,
    Cookie: `cx_access=${((await token.json()) as { token: string }).token}`,
  }
  async function send(method: 'post' | 'put', path: string, data: object) {
    const response = await request[method](`${POSTS}${path}`, { headers, data })
    expect(response.ok(), `${method} ${path}: ${response.status()}`).toBe(true)
    return (await response.json()) as { id: string; version: number }
  }
  return {
    create: (title: string) => send('post', '', { id: randomUUID(), title }),
    save: (post: { id: string; version: number }, title: string, slug: string) =>
      send('put', `/${post.id}`, {
        version: post.version,
        title,
        summary: '摘要',
        slug,
        bodyMarkdown: '正文',
      }),
    act: (post: { id: string; version: number }, action: 'publish' | 'unpublish') =>
      send('post', `/${post.id}/${action}`, { version: post.version }),
  }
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

test.describe('列表的空状态与读取失败', () => {
  test('没有文章', async ({ page }) => {
    await page.goto('/write')

    await expect(page.getByRole('heading', { level: 1 })).toHaveText('写作')
    await expect(page.getByText('还没有文章')).toBeVisible()
    await expect(page.getByRole('main').getByRole('link', { name: '写新文章' })).toHaveAttribute(
      'href',
      '/write/edit',
    )
  })

  test('读取失败后重试', async ({ page, request }) => {
    await (await writer(request)).create('读得出来的一篇')
    await page.route(LIST_REQUEST, (route) => route.abort())
    await page.goto('/write')

    await expect(page.getByText('文章列表读不出来')).toBeVisible()
    await page.unroute(LIST_REQUEST)
    await page.getByRole('button', { name: '重试' }).click()

    await expect(page.getByRole('main').getByRole('listitem')).toContainText('读得出来的一篇')
  })
})

test.describe('文章管理列表', () => {
  test('三种状态', async ({ page, request }) => {
    const api = await writer(request)
    const offline = await api.save(await api.create(''), '下线的一篇', 'e2e-offline')
    await api.act(await api.act(offline, 'publish'), 'unpublish')
    const live = await api.save(await api.create(''), '改过的一篇', 'e2e-changed')
    await api.save(await api.act(live, 'publish'), '改过的一篇（新）', 'e2e-changed')
    const draft = await api.create('')
    // Not in the order of creation; by the clock of the database it could come out either way.
    setSavedAt(live.id, '2026-12-03T04:05:00Z')
    setSavedAt(draft.id, '2026-12-02T04:05:00Z')
    setSavedAt(offline.id, '2026-12-01T04:05:00Z')

    await page.goto('/write')

    const rows = page.getByRole('main').getByRole('listitem')
    await expect(rows).toHaveCount(3)
    await expect(rows.nth(0)).toHaveText(
      new RegExp(`改过的一篇（新）已发布有未发布的修改发布于 ${TIME}编辑`),
    )
    await expect(rows.nth(1)).toHaveText('无标题草稿上次保存 2026-12-02 12:05继续写')
    await expect(rows.nth(2)).toHaveText('下线的一篇已下线读者看不到编辑')
    await expect(rows.nth(2).getByRole('link', { name: '编辑' })).toHaveAttribute(
      'href',
      `/write/edit?id=${offline.id}`,
    )
  })

  test('超过一页', async ({ page, request }) => {
    const api = await writer(request)
    for (let i = 1; i <= 11; i += 1) await api.create(`示例：第 ${i} 篇`)

    await page.goto('/write')

    await expect(page.getByRole('main').getByRole('listitem')).toHaveCount(10)
    await page.getByRole('main').getByRole('link', { name: '下一页' }).click()

    await expect(page.getByRole('main').getByRole('listitem')).toHaveCount(1)
    await expect(page.getByRole('main').getByRole('listitem')).toContainText('示例：第 1 篇')
    expect(page.url()).toBe(`${SITE}/write?page=2`)
  })
})

test.describe('链接可辨识', () => {
  const links = [
    {
      name: '写新文章',
      rest: ['background-color', 'rgb(79, 106, 240)'],
      hover: 'rgb(66, 89, 216)',
    },
    { name: '继续写', rest: ['border-top-color', 'rgb(128, 134, 143)'], hover: WARM },
  ]
  for (const { name, rest, hover } of links) {
    test(`写作页面里按钮样子的链接：${name}`, async ({ page, request }) => {
      await (await writer(request)).create('示例草稿')
      await page.goto('/write')

      const link = page.getByRole('main').getByRole('link', { name })
      await expect.soft(link).toHaveCSS('text-decoration-line', 'none')
      await expect.soft(link).toHaveCSS('border-top-width', '1px')
      await expect.soft(link).toHaveCSS('border-top-style', 'solid')
      await expect.soft(link).toHaveCSS(rest[0], rest[1])

      await link.hover()
      await expect.soft(link).toHaveCSS('background-color', hover)
      await expect.soft(link).toHaveCSS('text-decoration-line', 'none')
      await page.mouse.move(0, 0)

      // Reached by the keyboard, so that the browser shows its focus ring.
      await page.locator('body').click({ position: { x: 1, y: 1 } })
      for (let i = 0; i < 20; i += 1) {
        await page.keyboard.press('Tab')
        if (await link.evaluate((element) => element === document.activeElement)) break
      }
      await expect(link).toBeFocused()
      await expect.soft(link).toHaveCSS('outline', '2px solid rgb(79, 106, 240)')
      await expect.soft(link).toHaveCSS('outline-offset', '2px')
      await expect.soft(link).toHaveCSS('text-decoration-line', 'none')
    })
  }

  test('已发布文章的「编辑」链接', async ({ page, request }) => {
    const api = await writer(request)
    const post = await api.save(await api.create(''), '发布的一篇', 'e2e-link-style')
    await api.act(post, 'publish')
    await page.goto('/write')

    const link = page.getByRole('main').getByRole('link', { name: '编辑' })
    await expect(link).toHaveCSS('text-decoration-line', 'none')
    await link.hover()
    await expect(link).toHaveCSS('background-color', WARM)
  })
})
