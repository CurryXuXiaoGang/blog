/** Publishing, taking offline and discarding from /write/edit, seen by a reader (post-authoring). */
import {
  expect,
  test,
  type APIRequestContext,
  type Browser,
  type Page,
  type Route,
} from '@playwright/test'
import { signIn } from './auth'
import { clearPosts, clearWorkingCopies, seedPosts, seedWorkingCopies } from './seed'

const POSTS = '/api/v1/admin/posts'
const UNSURE = '没确认成功，请重试'
const OVERWRITE = '用本机内容覆盖'

type Saved = { title: string; bodyMarkdown: string; status: string; hasUnpublishedChanges: boolean }
type Content = { title: string; summary: string; slug: string; body: string }

const field = (page: Page, name: string) => page.getByRole('textbox', { name })
const body = (page: Page) => field(page, '正文（Markdown）')
const status = (page: Page) => page.getByRole('status')
const heading = (page: Page) => page.getByRole('heading', { level: 1 })
const button = (page: Page, name: string) =>
  page.locator('main').getByRole('button', { name, exact: true })
const question = (page: Page) => page.getByRole('dialog')
const answer = (page: Page, name: string) =>
  question(page).getByRole('button', { name, exact: true })
/** Beside the title of the page, as in the list. */
const offline = (page: Page) => heading(page).locator('xpath=following-sibling::*[1]')
const PUBLISHED = '已发布，读者现在能看到。'
const UPDATED = '已更新，读者现在看到的是新内容。'
const article = (page: Page) => page.getByRole('link', { name: '查看文章' })
const alert = (page: Page) => page.locator('main').getByRole('alert')
const idOf = (page: Page) => new URL(page.url()).searchParams.get('id')!

/** Reads through the page, so that the browser adds the login cookie. */
const saved = (page: Page) =>
  page.evaluate(
    async (url) => (await (await fetch(url)).json()) as unknown,
    `${POSTS}/${idOf(page)}`,
  ) as Promise<Saved>

/** What a reader gets, who is not signed in. */
const visit = (request: APIRequestContext, slug: string) =>
  request.get(`/posts/${slug}/`, { maxRedirects: 0 })

async function fill(page: Page, content: Partial<Content>) {
  if (content.title !== undefined) await field(page, '标题').fill(content.title)
  if (content.summary !== undefined) await field(page, '摘要').fill(content.summary)
  if (content.slug !== undefined) await field(page, '地址').fill(content.slug)
  if (content.body !== undefined) await body(page).fill(content.body)
}

/** A saved draft with everything a publication needs. */
async function draft(page: Page, content: Partial<Content> = {}) {
  await page.goto('/write/edit')
  await fill(page, { title: '示例', summary: '一句话', slug: 'my-post', body: '正文', ...content })
  await button(page, '保存草稿').click()
  await expect(status(page)).toContainText('已保存')
}

/** Clicks the action and agrees; the dialog is gone once it is over. */
async function act(page: Page, name: string) {
  await button(page, name).click()
  await answer(page, name).click()
  await expect(question(page)).toHaveCount(0)
}

/** The reason is in the same card as the button that was clicked, not somewhere on the page. */
async function expectBeside(page: Page, name: string) {
  const [reason, clicked, text] = [
    (await alert(page).boundingBox())!,
    (await button(page, name).boundingBox())!,
    (await body(page).boundingBox())!,
  ]
  expect(reason.x).toBeGreaterThan(text.x + text.width)
  expect(reason.x).toBeCloseTo(clicked.x, 0)
  expect(Math.abs(reason.y - clicked.y)).toBeLessThan(400)
}

async function published(page: Page, content: Partial<Content> = {}) {
  await draft(page, content)
  await act(page, '发布')
  await expect(heading(page)).toHaveText('修改已发布的文章')
}

async function save(page: Page, content: Partial<Content>) {
  await fill(page, content)
  await button(page, '保存修改').click()
  await expect(status(page)).toContainText('修改已保存')
}

/** Handles every request of one action; resolves to how many there were. */
async function intercept(
  page: Page,
  action: string,
  handle: (route: Route, count: number) => Promise<void>,
) {
  const seen = { count: 0 }
  await page.route(`**${POSTS}/*/${action}`, async (route) => {
    seen.count += 1
    await handle(route, seen.count)
  })
  return seen
}

const loseAnswer = async (route: Route) => {
  await route.fetch()
  await route.abort()
}

/** The same author on a second device, with the post open. */
async function secondDevice(browser: Browser, address: string) {
  const context = await browser.newContext()
  await signIn(context, 'author')
  const page = await context.newPage()
  await page.goto(address)
  await expect(field(page, '标题')).toBeEditable()
  return page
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

test.describe('发布与更新的确认', () => {
  test('首次发布', async ({ page, request }) => {
    await page.goto('/write/edit')
    await expect(field(page, '标题')).toBeEditable()
    await button(page, '发布').click()
    await expect(alert(page)).toHaveText('先写点内容再发布')
    await expect(question(page)).toHaveCount(0)

    await draft(page)
    expect((await visit(request, 'my-post')).status()).toBe(404)
    await button(page, '发布').click()
    await expect(question(page)).toContainText('发布这篇文章？')
    await expect(question(page)).toContainText('/posts/my-post/')
    await expect(question(page)).toContainText('发布时间从现在算起')
    await answer(page, '发布').click()

    await expect(heading(page)).toHaveText('修改已发布的文章')
    await expect(question(page)).toHaveCount(0)
    await expect(page.locator('main')).toContainText(PUBLISHED)
    const [tab] = await Promise.all([page.waitForEvent('popup'), article(page).click()])
    await expect(tab).toHaveURL('/posts/my-post/')
    await expect(tab.getByRole('heading', { level: 1 })).toHaveText('示例')
    await tab.close()
    await fill(page, { title: '示例二' })
    await expect(page.locator('main')).not.toContainText(PUBLISHED)
    await expect(article(page)).toHaveCount(0)
    const response = await visit(request, 'my-post')
    expect(response.status()).toBe(200)
    expect(await response.text()).toContain('示例')
  })

  test('请求进行中连按两次 Esc：确认框关不掉', async ({ page }) => {
    await draft(page)
    let release = () => {}
    const held = new Promise<void>((resolve) => (release = resolve))
    await intercept(page, 'publish', async (route) => {
      await held
      await route.continue()
    })
    await button(page, '发布').click()
    await answer(page, '发布').click()
    await expect(answer(page, '发布')).toBeDisabled()

    await page.keyboard.press('Escape')
    await page.keyboard.press('Escape')
    await expect(question(page)).toBeVisible()

    release()
    await expect(question(page)).toHaveCount(0)
    await expect(page.locator('main')).toContainText(PUBLISHED)
  })

  test('更新并改地址', async ({ page, request }) => {
    await published(page, { slug: 'a' })
    await fill(page, { slug: 'b' })
    await expect(field(page, '地址')).toHaveAccessibleDescription(
      '现在的地址是 /posts/a/。点“更新”后换成新地址，旧地址自动跳过来。',
    )
    await button(page, '更新').click()
    await expect(question(page)).toContainText('旧地址自动跳过来')
    await answer(page, '更新').click()
    await expect(question(page)).toHaveCount(0)
    await expect(page.locator('main')).toContainText(UPDATED)
    await expect(article(page)).toHaveAttribute('href', '/posts/b/')

    expect((await visit(request, 'b')).status()).toBe(200)
    const old = await visit(request, 'a')
    expect(old.status()).toBe(301)
    expect(new URL(old.headers()['location']!, page.url()).pathname).toBe('/posts/b/')
  })

  test('再次发布与取消', async ({ page, request }) => {
    // Seeded, because the API only knows now, and the time of publication never changes.
    seedPosts([
      {
        slug: 'my-post',
        title: '示例',
        body: '![](https://example.com/a.png)',
        status: 'unpublished',
        publishedAt: '2026-12-20T04:00:00Z',
      },
    ])
    seedWorkingCopies()
    await page.goto('/write')
    await page.getByRole('link', { name: '编辑' }).click()
    await button(page, '发布').click()

    await expect(question(page)).toContainText('发布时间仍是 2026-12-20')
    await expect(question(page)).toContainText('有 1 张图片没写描述')
    await expect(question(page)).not.toContainText('从现在算起')
    await answer(page, '先不发布').click()

    await expect(question(page)).toHaveCount(0)
    expect((await visit(request, 'my-post')).status()).toBe(404)
    expect((await saved(page)).status).toBe('unpublished')
  })
})

test.describe('按文章状态提供操作', () => {
  test('已发布文章保存后读者看不到', async ({ page, request }) => {
    await published(page, { title: '旧' })
    await save(page, { title: '新' })

    await expect(page.locator('main')).toContainText('读者现在看到的还是旧内容')
    await expect(heading(page)).toHaveText('修改已发布的文章')
    const html = await (await visit(request, 'my-post')).text()
    expect(html).toContain('<h1')
    expect(/<h1[^>]*>([^<]*)</.exec(html)?.[1]).toBe('旧')
  })

  test('没有修改时', async ({ page }) => {
    await published(page)
    await page.reload()

    for (const name of ['更新', '放弃修改']) {
      await expect(button(page, name)).toBeDisabled()
      await expect(button(page, name)).toHaveAccessibleDescription('没有未更新的修改')
    }
  })
})

test.describe('下线与放弃修改的确认', () => {
  test('下线', async ({ page, request }) => {
    await published(page)
    await act(page, '下线')

    await expect(offline(page)).toHaveText('已下线')
    await expect(button(page, '发布')).toBeVisible()
    await expect(button(page, '下线')).toHaveCount(0)
    await expect(body(page)).toHaveValue('正文')
    expect((await visit(request, 'my-post')).status()).toBe(404)
    expect((await saved(page)).status).toBe('unpublished')

    await expect(heading(page)).toHaveText('编辑文章')
    await page.reload()
    for (const width of [320, 375, 1280]) {
      await page.setViewportSize({ width, height: 800 })
      await expect(offline(page)).toHaveText('已下线')
      await expect(offline(page)).toBeInViewport({ ratio: 1 })
    }
    const look = (each: Element) => {
      const { color, backgroundColor, borderColor, fontSize, lineHeight } = getComputedStyle(each)
      return { color, backgroundColor, borderColor, fontSize, lineHeight }
    }
    const here = await offline(page).evaluate(look)
    await act(page, '发布')
    await expect(heading(page)).toHaveText('修改已发布的文章')
    await expect(page.getByText('已下线')).toHaveCount(0)

    await act(page, '下线')
    await expect(offline(page)).toHaveText('已下线')
    await page.goto('/write')
    expect(await page.getByText('已下线', { exact: true }).evaluate(look)).toEqual(here)
  })

  test('放弃修改', async ({ page, request }) => {
    await published(page, { title: '读者看到的' })
    await save(page, { title: '改过的' })
    await fill(page, { title: '还没保存的', slug: 'other' })
    await act(page, '放弃修改')

    await expect(field(page, '标题')).toHaveValue('读者看到的')
    await expect(field(page, '地址')).toHaveValue('my-post')
    expect(await saved(page)).toMatchObject({ title: '读者看到的', hasUnpublishedChanges: false })
    expect(
      await page.evaluate(() =>
        Object.keys(localStorage).filter((k) => k.startsWith('cx-write:backup')),
      ),
    ).toEqual([])
    expect(await (await visit(request, 'my-post')).text()).toContain('读者看到的')
  })
})

test.describe('保存状态与错误提示', () => {
  test('字段不合格时发布', async ({ page }) => {
    await draft(page, { summary: '', slug: 'Hello World' })
    await act(page, '发布')

    await expect(alert(page).getByRole('listitem')).toHaveCount(2)
    await expectBeside(page, '发布')
    await expect(alert(page)).toContainText('摘要：')
    await expect(alert(page)).toContainText('地址：')
    for (const name of ['摘要', '地址']) {
      await expect(field(page, name)).toHaveAttribute('aria-invalid', 'true')
    }
    expect((await saved(page)).status).toBe('draft')
  })
})

test.describe('发布、下线与放弃的响应丢失', () => {
  test('已经成功但响应丢失', async ({ page, request }) => {
    await draft(page)
    const publishes = await intercept(page, 'publish', loseAnswer)
    await act(page, '发布')
    await expect(heading(page)).toHaveText('修改已发布的文章')
    await expect(page.locator('main')).toContainText(PUBLISHED)
    await expect(article(page)).toBeVisible()
    expect(publishes.count).toBe(1)
    expect((await visit(request, 'my-post')).status()).toBe(200)

    await save(page, { title: '改过的' })
    const discards = await intercept(page, 'discard', loseAnswer)
    await act(page, '放弃修改')
    await expect(field(page, '标题')).toHaveValue('示例')
    expect(discards.count).toBe(1)

    const unpublishes = await intercept(page, 'unpublish', loseAnswer)
    await act(page, '下线')
    await expect(button(page, '下线')).toHaveCount(0)
    expect(unpublishes.count).toBe(1)
    expect((await visit(request, 'my-post')).status()).toBe(404)
    await expect(alert(page)).toHaveCount(0)
    await expect(button(page, OVERWRITE)).toHaveCount(0)
  })

  test('请求没有到达服务器', async ({ page, request }) => {
    await draft(page)
    const publishes = await intercept(page, 'publish', (route, count) =>
      count === 1 ? route.abort() : route.fallback(),
    )
    await act(page, '发布')

    await expect(heading(page)).toHaveText('修改已发布的文章')
    expect(publishes.count).toBe(2)
    expect((await visit(request, 'my-post')).status()).toBe(200)
  })

  test('别处改过', async ({ page, request, browser }) => {
    await draft(page)
    const other = await secondDevice(browser, page.url())
    const publishes = await intercept(page, 'publish', async (route) => {
      await body(other).fill('别处写的')
      await button(other, '保存草稿').click()
      await expect(status(other)).toContainText('已保存')
      await route.abort()
    })
    await act(page, '发布')

    await expect(alert(page)).toContainText('内容已在别处改过')
    expect(publishes.count).toBe(1)
    expect((await visit(request, 'my-post')).status()).toBe(404)
    await other.context().close()
  })

  test('读不到最新状态', async ({ page, context, request }) => {
    await published(page)
    await context.setOffline(true)
    await act(page, '下线')

    await expect(alert(page)).toContainText(UNSURE)
    await expectBeside(page, '下线')
    await expect(body(page)).toHaveValue('正文')
    await context.setOffline(false)
    expect((await visit(request, 'my-post')).status()).toBe(200)
  })

  test('发布没确认成功_之后自动保存不补发布', async ({ page, request }) => {
    await draft(page)
    const publishes = await intercept(page, 'publish', (route) => route.abort())
    let down = true
    await page.route(`**${POSTS}/*`, (route) =>
      down && route.request().method() === 'GET' ? route.abort() : route.fallback(),
    )
    await act(page, '发布')
    await expect(alert(page)).toContainText(UNSURE)

    down = false
    await body(page).fill('接着写')
    await expect(status(page)).toHaveText('尚未保存')
    await expect(status(page)).toContainText('已保存')

    expect(await saved(page)).toMatchObject({ status: 'draft', bodyMarkdown: '接着写' })
    expect(publishes.count).toBe(1)
    expect((await visit(request, 'my-post')).status()).toBe(404)
  })

  test('服务器内部错误但其实已成功', async ({ page, request }) => {
    await published(page)
    const unpublishes = await intercept(page, 'unpublish', async (route) => {
      await route.fetch()
      await route.fulfill({ status: 500, body: 'Internal Server Error' })
    })
    await act(page, '下线')

    await expect(offline(page)).toHaveText('已下线')
    await expect(button(page, '下线')).toHaveCount(0)
    await expect(button(page, '发布')).toBeVisible()
    await expect(alert(page)).toHaveCount(0)
    await expect(button(page, OVERWRITE)).toHaveCount(0)
    expect(unpublishes.count).toBe(1)
    expect((await visit(request, 'my-post')).status()).toBe(404)
  })
})
