/**
 * The site owner's admin pages (blog-admin): reviewing, returning and taking posts offline, with
 * what a stranger submits shown to the site owner's login.
 */
import { randomUUID } from 'node:crypto'
import AxeBuilder from '@axe-core/playwright'
import {
  expect,
  request as playwrightRequest,
  test,
  type APIRequestContext,
  type BrowserContext,
  type Locator,
  type Page,
} from '@playwright/test'
import { resetFakeAuth, setAccount, signIn } from './auth'
import { stubExternalSites } from './external'
import {
  addWriter,
  clearAuthors,
  clearPosts,
  clearWorkingCopies,
  openWriting,
  removeWriter,
  seedAuthor,
  seedPosts,
} from './seed'
import { approve as approveByApi } from './reviews'
import { expectTapTarget } from './tap'

const SITE = 'http://localhost:3100'
const LOGIN = 'http://localhost:5175'
const POSTS = '/api/v1/admin/posts'

const dialog = (page: Page) => page.getByRole('dialog')
const button = (page: Page, name: string) =>
  page.locator('main').getByRole('button', { name, exact: true })
const rows = (page: Page) => page.getByRole('main').getByRole('listitem')
const heading = (page: Page) => page.getByRole('heading', { level: 1 })
const sideways = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
const visit = (request: APIRequestContext, slug: string) =>
  request.get(`/posts/${slug}/`, { maxRedirects: 0 })

/** A writer of each test's own: an account may submit only so many times within 24 hours. */
let writer = ''
/** The writer's requests, apart from the browser, which is the site owner's. */
let writing: APIRequestContext

async function asAccount(account: string): Promise<APIRequestContext> {
  const plain = await playwrightRequest.newContext()
  const answer = await plain.get(`http://127.0.0.1:5175/e2e/token?sub=${account}`)
  const { token } = (await answer.json()) as { token: string }
  await plain.dispose()
  return playwrightRequest.newContext({
    baseURL: SITE,
    extraHTTPHeaders: { Origin: SITE, Cookie: `cx_access=${token}` },
  })
}

type Post = { title: string; slug: string; summary?: string; body?: string; tags?: string[] }

async function submit(post: Post): Promise<string> {
  const { title, slug, summary = '示例摘要', body = '示例正文', tags = [] } = post
  const id = randomUUID()
  const made = await writing.post(POSTS, {
    data: { id, title, slug, summary, bodyMarkdown: body, tags },
  })
  expect(made.status(), await made.text()).toBe(201)
  const sent = await writing.post(`${POSTS}/${id}/submit`, { data: { version: 1 } })
  expect(sent.status(), await sent.text()).toBe(200)
  return id
}

const ownPost = async (id: string) =>
  (await (await writing.get(`${POSTS}/${id}`)).json()) as {
    status: string
    review: { state: string; reason: string | null } | null
  }

/** Opens the review page of the only post that waits, by the links of the pages. */
async function openWaiting(page: Page) {
  await page.goto('/write')
  await page.getByRole('link', { name: /博客后台/ }).click()
  await rows(page).getByRole('link', { name: '审核' }).click()
}

async function approve(page: Page) {
  await button(page, '通过并发布').click()
  await dialog(page).getByRole('button', { name: '通过并发布' }).click()
  await expect(page.getByText('已通过并发布。')).toBeVisible()
}

async function expectAccessible(page: Page): Promise<void> {
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme })
    const { violations } = await new AxeBuilder({ page }).analyze()
    expect(violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')).toEqual([])
  }
  await page.emulateMedia({ colorScheme: 'light' })
}

/** Every address the browser asked for, in any tab. */
function record(context: BrowserContext): string[] {
  const asked: string[] = []
  context.on('request', (request) => asked.push(request.url()))
  return asked
}
const elsewhere = (asked: string[]) =>
  asked.filter((url) => {
    const { protocol, origin } = new URL(url)
    return protocol.startsWith('http') && origin !== SITE && origin !== LOGIN
  })

// A writer on the list writes only while open writing is on (add-open-writing design D22).
test.beforeAll(() => openWriting(true))
test.afterAll(() => openWriting(false))

test.beforeEach(async ({ context }) => {
  clearPosts()
  clearWorkingCopies()
  clearAuthors()
  await resetFakeAuth()
  await stubExternalSites(context)
  writer = `e2e-writer-${randomUUID()}`
  addWriter(writer)
  seedAuthor({ userId: writer, handle: 'linyi', name: '林一' })
  writing = await asAccount(writer)
  await signIn(context, 'author')
})

test.afterEach(async () => {
  await writing.dispose()
  clearPosts()
  clearWorkingCopies()
  clearAuthors()
  removeWriter(writer)
  await resetFakeAuth()
})

test('审核页 / 通过：从写作页进后台，确认后公开，待审核少一项', async ({ page, request }) => {
  await submit({ title: '示例：第一篇投稿', slug: 'first-one' })
  await page.goto('/write')
  const entry = page.getByRole('link', { name: /博客后台/ })
  await expect(entry).toContainText('1 个待审核')
  expect((await visit(request, 'first-one')).status()).toBe(404)

  const response = await Promise.all([page.waitForResponse(`${SITE}/write/admin`), entry.click()])
  expect(response[0].headers()['content-security-policy']).toContain("frame-ancestors 'none'")
  const waiting = page.getByRole('navigation', { name: '后台栏目' }).getByRole('link').first()
  await expect(waiting).toHaveAttribute('aria-current', 'page')
  await expect(waiting).toContainText('1')
  await expect(rows(page)).toContainText(['示例：第一篇投稿'])
  await expect(rows(page)).toContainText(['林一'])

  await rows(page).getByRole('link', { name: '审核' }).click()
  await expect(heading(page)).toHaveText('示例：第一篇投稿')
  await button(page, '通过并发布').click()
  await expect(dialog(page)).toContainText('笔名「林一」、主页地址和简介会一起公开')
  await dialog(page).getByRole('button', { name: '通过并发布' }).click()

  await expect(page.getByRole('link', { name: '查看文章' })).toHaveAttribute(
    'href',
    `${SITE}/posts/first-one/`,
  )
  await expect(waiting).toContainText('0')
  expect((await visit(request, 'first-one')).status()).toBe(200)
})

test('审核页 / 退回：要写原因，作者看到原因', async ({ page, request }) => {
  const id = await submit({ title: '示例：要退回的', slug: 'send-back' })
  await openWaiting(page)
  await button(page, '退回').click()
  await dialog(page).getByRole('button', { name: '退回' }).click()
  await expect(dialog(page).getByRole('textbox')).toHaveAccessibleDescription('要写原因')

  await dialog(page).getByRole('textbox').fill('请注明出处')
  await dialog(page).getByRole('button', { name: '退回' }).click()

  await expect(page.getByText('已退回。')).toBeVisible()
  expect((await ownPost(id)).review).toMatchObject({ state: 'returned', reason: '请注明出处' })
  expect((await visit(request, 'send-back')).status()).toBe(404)
  await page.getByRole('link', { name: '回到待审核' }).click()
  await expect(page.getByText('没有待审核的内容')).toBeVisible()
})

test('审核页 / 作者已经撤回：通过不会发布', async ({ page, request }) => {
  const id = await submit({ title: '示例：抢先撤回', slug: 'taken-back' })
  await openWaiting(page)
  await expect(heading(page)).toHaveText('示例：抢先撤回')
  expect((await writing.post(`${POSTS}/${id}/withdraw`, { data: { version: 1 } })).status()).toBe(
    200,
  )

  await button(page, '通过并发布').click()
  await dialog(page).getByRole('button', { name: '通过并发布' }).click()

  await expect(page.getByText('这次提交已经不在等待审核了')).toBeVisible()
  expect((await visit(request, 'taken-back')).status()).toBe(404)
})

const PROFILE = '/api/v1/admin/profile'
const publishedToo = (page: Page, name = '会一起公开的资料') => page.getByRole('region', { name })

test('审核页写明会一起公开的资料 / 打开以后作者改了资料：得到提示，再看一遍以后能通过', async ({
  page,
  request,
}) => {
  await submit({ title: '示例：边看边改', slug: 'changed-meanwhile' })
  await openWaiting(page)
  await expect(publishedToo(page)).toContainText('林一')
  await expect(publishedToo(page)).toContainText('/authors/linyi/')
  await expect(publishedToo(page)).toContainText('没有填')
  await expect(button(page, '通过并发布')).toBeEnabled()

  const saved = await writing.put(PROFILE, { data: { name: '林一', bio: '站长没看过的简介' } })
  expect(saved.status(), await saved.text()).toBe(200)
  await button(page, '通过并发布').click()
  await dialog(page).getByRole('button', { name: '通过并发布' }).click()

  await expect(page.getByText('作者刚改了资料，请重新看一遍再决定')).toBeVisible()
  await expect(publishedToo(page)).toContainText('站长没看过的简介')
  expect((await visit(request, 'changed-meanwhile')).status()).toBe(404)
  expect((await request.get('/authors/linyi/')).status()).toBe(404)

  await approve(page)
  expect((await visit(request, 'changed-meanwhile')).status()).toBe(200)
  const author = await request.get('/authors/linyi/')
  expect(author.status()).toBe(200)
  expect(await author.text()).toContain('站长没看过的简介')
})

test('审核页写明会一起公开的资料 / 改了笔名：新旧都写，320px 与 axe，中英文', async ({
  page,
  request,
}) => {
  await submit({ title: '示例：第一篇', slug: 'the-first' })
  await openWaiting(page)
  await approve(page)
  const saved = await writing.put(PROFILE, { data: { name: '林二', bio: '示例简介。' } })
  expect(saved.status(), await saved.text()).toBe(200)
  expect(await (await request.get('/authors/linyi/')).text()).not.toContain('林二')
  await submit({ title: '示例：第二篇', slug: 'the-second' })

  await openWaiting(page)
  await expect(publishedToo(page)).toContainText('现在公开的是「林一」')
  await expect(publishedToo(page)).toContainText('现在公开的是空的')
  for (const [lang, title] of [
    ['zh', '会一起公开的资料'],
    ['en', 'Published along with this post'],
  ] as const) {
    if (lang === 'en') await page.getByRole('button', { name: 'English' }).first().click()
    for (const width of [320, 390, 1280]) {
      await page.setViewportSize({ width, height: 844 })
      await expect(publishedToo(page, title)).toBeVisible()
      expect(await sideways(page), `${lang} ${width}`).toBe(0)
      if (process.env['SCREENSHOTS'] && width !== 320) {
        const path = `../../.superpowers/shots/review-page-profile-${lang}-${width}.png`
        await page.screenshot({ path, fullPage: true })
      }
    }
    await expectAccessible(page)
  }
  await page.getByRole('button', { name: '中文' }).first().click()
  await button(page, '通过并发布').click()
  await expect(dialog(page)).toContainText('笔名「林二」、主页地址和简介会一起公开')
  await dialog(page).getByRole('button', { name: '通过并发布' }).click()
  await expect(page.getByText('已通过并发布。')).toBeVisible()
  expect(await (await request.get('/posts/the-first/')).text()).toContain('林二')
})

test('审核页写明会一起公开的资料 / 少见文字的提示与没填笔名的原因：两种语言，不贴着按钮', async ({
  page,
}) => {
  clearAuthors()
  // Lisu letters that look like CURRY
  seedAuthor({ userId: writer, handle: 'linyi', name: '\ua4da\ua4f4\ua4e3\ua4e3\ua4ec' })
  await submit({ title: '示例：少见的笔名', slug: 'uncommon-name' })
  await openWaiting(page)
  await expect(button(page, '通过并发布')).toBeEnabled()
  for (const [lang, said] of [
    ['zh', '这个笔名用了少见的文字，看起来可能像别的名字。'],
    ['en', 'This pen name uses uncommon characters, so it may look like a different name.'],
  ] as const) {
    if (lang === 'en') await page.getByRole('button', { name: 'English' }).first().click()
    for (const width of [320, 390, 1280]) {
      await page.setViewportSize({ width, height: 844 })
      await expect(page.getByText(said)).toBeVisible()
      expect(await sideways(page), `${lang} ${width}`).toBe(0)
      if (process.env['SCREENSHOTS'] && width !== 320) {
        const path = `../../.superpowers/shots/review-page-uncommon-${lang}-${width}.png`
        await page.screenshot({ path, fullPage: true })
      }
    }
    await expectAccessible(page)
  }

  clearAuthors()
  await page.reload()
  const why = page.getByText('This author hasn’t set a pen name yet.', { exact: false })
  const approving = button(page, 'Approve and publish')
  await expect(why).toBeVisible()
  await expect(approving).toBeDisabled()
  const [above, below] = [(await why.boundingBox())!, (await approving.boundingBox())!]
  expect(below.y - (above.y + above.height)).toBeGreaterThanOrEqual(16)
  await page.getByRole('button', { name: '中文' }).first().click()
})

test('下线任何一篇文章 / 下线别人的：写原因，立即看不到，作者看到原因', async ({
  page,
  request,
}) => {
  const id = await submit({ title: '示例：要下线的', slug: 'take-me-down' })
  await openWaiting(page)
  await approve(page)
  expect((await visit(request, 'take-me-down')).status()).toBe(200)

  await page.goto('/write/admin/posts')
  await rows(page).getByRole('button', { name: '下线' }).click()
  await expect(dialog(page)).toContainText('正在等待审核的修改会一起结束')
  await dialog(page).getByRole('textbox').fill('含他人电话')
  await dialog(page).getByRole('button', { name: '下线' }).click()

  await expect(page.getByText('已下线「示例：要下线的」。')).toBeVisible()
  await expect(rows(page)).toContainText(['已下线'])
  expect((await visit(request, 'take-me-down')).status()).toBe(404)
  expect(await ownPost(id)).toMatchObject({
    status: 'unpublished',
    review: { state: 'returned', reason: '含他人电话' },
  })
})

test('审核陌生人的内容不伤到站长 / 脚本不运行，不向外站发请求', async ({ context, page }) => {
  const evil = 'https://evil.example'
  const run = 'window.parent.__ran = window.__ran = true'
  await submit({
    title: `<img src="${evil}/title.png" onerror="${run}">`,
    slug: 'hostile',
    tags: [`<script>${run}</script>`.slice(0, 30)],
    body: [
      `<script>${run}</script>`,
      `<img src="x" onerror="${run}">`,
      `<img src="${evil}/raw.png" alt="原样的图">`,
      `![外站的图](${evil}/markdown.png)`,
      `<picture><source srcset="${evil}/source.png"><img src="${evil}/picture.png" alt="组图"></picture>`,
      `<video poster="${evil}/poster.png" src="${evil}/movie.mp4"></video>`,
      `<svg><image href="${evil}/svg.png" /></svg>`,
      `<div style="background:url(${evil}/style.png)">样式</div>`,
      `<style>body{background:url(${evil}/sheet.png)}</style>`,
      `<link rel="stylesheet" href="${evil}/link.css">`,
      `<iframe src="${evil}/frame"></iframe>`,
      `<object data="${evil}/object"></object>`,
      `<form action="${evil}/form"><button>提交表单</button></form>`,
      '[脚本链接](javascript:window.__ran=true)',
      `[外站链接](${evil}/page)`,
      `<!-- ${evil}/comment.png -->`,
    ].join('\n\n'),
  })
  const dialogs: string[] = []
  page.on('dialog', async (alert) => {
    dialogs.push(alert.message())
    await alert.dismiss()
  })
  const cookies = await context.cookies()
  const asked = record(context)

  await openWaiting(page)
  await expect(heading(page)).toContainText('<img src=')
  const body = page.locator('[data-post-body]')
  await expect(body.getByRole('link', { name: '外站链接' })).toBeVisible()
  await page.getByText('正文原文').click()
  await expect(page.locator('pre', { hasText: '<!--' })).toBeVisible()
  await page.waitForLoadState('networkidle')

  expect(await page.evaluate(() => (window as { __ran?: boolean }).__ran)).toBeUndefined()
  await expect.soft(body.locator('script, iframe, object, form, video, [onerror]')).toHaveCount(0)
  await expect.soft(body.locator('img')).toHaveCount(0)
  await expect.soft(body.locator('a[href^="javascript:"]')).toHaveCount(0)
  expect.soft(elsewhere(asked)).toEqual([])
  expect(dialogs).toEqual([])

  // The one request out is the one the site owner makes, in a new tab that cannot look back.
  await context.route(`${evil}/**`, (route) =>
    route.fulfill({ contentType: 'text/html', body: '<p>占位页</p>' }),
  )
  const opened = context.waitForEvent('page')
  const sent = context.waitForEvent('request', (r) => r.url() === `${evil}/page`)
  await body.getByRole('link', { name: '外站链接' }).click()
  const tab = await opened
  expect((await (await sent).allHeaders())['referer']).toBeUndefined()
  await tab.waitForLoadState()
  expect(await tab.evaluate(() => window.opener)).toBeNull()
  await expect(heading(page)).toContainText('<img src=')
  expect(await context.cookies()).toEqual(cookies)
})

test('预览 / 其他作者的外站图片是链接，浏览器不向外站发请求', async ({ browser }) => {
  const context = await browser.newContext({ baseURL: SITE, locale: 'zh-CN' })
  await stubExternalSites(context)
  await signIn(context, 'writer', { account: writer })
  const asked = record(context)
  const page = await context.newPage()

  await page.goto('/write/edit')
  await page
    .getByRole('textbox', { name: '正文（Markdown）' })
    .fill('![外面的图](https://elsewhere.example/a.png)')
  await page.getByRole('button', { name: '预览', exact: true }).click()

  await expect(page.getByRole('link', { name: '图片：外面的图' })).toBeVisible()
  await page.waitForLoadState('networkidle')
  expect(elsewhere(asked)).toEqual([])
  await context.close()
})

for (const width of [320, 390, 1280]) {
  test(`${width}px：待审核、审核页、全部文章与确认框，axe、点按范围与横向滚动`, async ({
    page,
  }) => {
    await submit({ title: '示例：已经公开的', slug: 'already-out' })
    await openWaiting(page)
    await approve(page)
    await submit({
      title: `示例：${'ALongTitle'.repeat(6)}`,
      slug: 'a-long-one',
      body: `## 小节\n\n\`\`\`\n${'x'.repeat(200)}\n\`\`\`\n\nhttps://example.com/${'a'.repeat(120)}`,
    })
    await page.setViewportSize({ width, height: 800 })

    await page.goto('/write/admin')
    await expect(rows(page)).toHaveCount(1)
    expect(await sideways(page)).toBe(0)
    await expectTapTarget(page, rows(page).getByRole('link', { name: '审核' }))
    await expectAccessible(page)

    await rows(page).getByRole('link', { name: '审核' }).click()
    await expect(button(page, '通过并发布')).toBeEnabled()
    await page.getByText('正文原文').click()
    expect(await sideways(page)).toBe(0)
    await expectTapTarget(page, button(page, '退回'))
    await expectAccessible(page)
    for (const name of ['退回', '通过并发布']) {
      await button(page, name).click()
      await expect(dialog(page)).toBeVisible()
      expect(await sideways(page)).toBe(0)
      await expectAccessible(page)
      await dialog(page).getByRole('button', { name: '取消' }).click()
    }

    await page.goto('/write/admin/posts')
    await expect(rows(page)).toHaveCount(1)
    expect(await sideways(page)).toBe(0)
    await expectTapTarget(page, button(page, '下线'))
    await expectAccessible(page)
    await button(page, '下线').click()
    expect(await sideways(page)).toBe(0)
    await expectAccessible(page)
  })
}

test('审核页 / 卡片里的字上下留白和左右一样', async ({ page }) => {
  await submit({ title: '示例：留白', slug: 'room' })
  await openWaiting(page)
  await expect(button(page, '通过并发布')).toBeEnabled()

  /** From the card's border to its first and last words, and to their left. */
  const room = (card: Locator) =>
    card.evaluate((element) => {
      const box = element.getBoundingClientRect()
      const words = document.createRange()
      const texts: DOMRect[] = []
      const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT)
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (!node.textContent!.trim() || !node.parentElement!.checkVisibility()) continue
        words.selectNodeContents(node)
        texts.push(...words.getClientRects())
      }
      return {
        top: Math.min(...texts.map((t) => t.top)) - box.top,
        bottom: box.bottom - Math.max(...texts.map((t) => t.bottom)),
        left: Math.min(...texts.map((t) => t.left)) - box.left,
      }
    })
  const main = page.getByRole('main')
  const cards = [
    main
      .locator('div')
      .filter({ has: page.locator('dl') })
      .last(),
    main.getByRole('region', { name: '提交的内容' }),
    main.locator('details'),
  ]
  for (const card of cards.slice(0, 2)) await expect(card).toHaveCSS('padding', '16px')
  await expect(cards[2]!).toHaveCSS('padding', '0px 16px')

  // The first card's words start at its padding; the folded one has a marker before its words.
  const { left } = await room(cards[0]!)
  // The article's own card does not show inside this one.
  expect(Math.abs((await room(cards[1]!)).left - left)).toBeLessThanOrEqual(1)
  const body = await page.locator('[data-post-body]').boundingBox()
  expect(body!.width).toBeLessThanOrEqual(672)
  for (const [index, card] of cards.entries()) {
    const { top, bottom } = await room(card)
    // Letters sit a few pixels inside their line.
    for (const [edge, size] of Object.entries({ top, bottom }))
      expect(
        Math.abs(size - left),
        `card ${index}: ${edge} ${size}, left ${left}`,
      ).toBeLessThanOrEqual(8)
  }
})

test('审核页 / 320px：最长的标题、摘要、地址、标签、笔名和长网址，不横向滚动', async ({ page }) => {
  const unbroken = (length: number, start = '') => start.padEnd(length, 'W')
  clearAuthors()
  seedAuthor({ userId: writer, handle: 'linyi', name: unbroken(30) })
  await submit({
    title: unbroken(120),
    slug: 'w'.repeat(100),
    summary: unbroken(300),
    tags: [1, 2, 3, 4, 5].map((n) => unbroken(30, `t${n}`)),
    // Long enough to read for hours.
    body: [
      `https://example.com/${'a'.repeat(300)}`,
      `![](https://example.com/${'b'.repeat(300)}.png)`,
      '长'.repeat(90_000),
    ].join('\n\n'),
  })
  await page.setViewportSize({ width: 320, height: 800 })
  await page.goto('/write/admin')
  await rows(page).getByRole('link', { name: '审核' }).click()
  await expect(button(page, '通过并发布')).toBeEnabled()
  await expect(page.getByText(/约 \d{3} 分钟读完/)).toBeVisible()
  await page.getByText('正文原文').click()
  expect(await sideways(page)).toBe(0)
  for (const name of ['退回', '通过并发布']) {
    await button(page, name).click()
    expect(await sideways(page)).toBe(0)
    // The dialog scrolls by itself, so the page's width says nothing of it.
    expect(await dialog(page).evaluate((box) => box.scrollWidth - box.clientWidth)).toBe(0)
    await dialog(page).getByRole('button', { name: '取消' }).click()
  }
})

test('从写作页进后台 / 别人的写作页不下载后台的代码', async ({ browser }) => {
  /** Whether any script of a page holds a sentence only the admin pages say. */
  const downloaded = async (as?: string, path = '/write') => {
    const context = await browser.newContext()
    await stubExternalSites(context)
    await signIn(context, 'author', { account: as })
    const page = await context.newPage()
    const scripts: Promise<string>[] = []
    page.on('response', (response) => {
      if (response.url().endsWith('.js')) scripts.push(response.text())
    })
    await page.goto(path, { waitUntil: 'networkidle' })
    const texts = await Promise.all(scripts)
    await context.close()
    return texts.some((text) => text.includes('Approve and publish'))
  }

  expect(await downloaded(writer)).toBe(false)
  // Nor the site owner's: the link alone is drawn there.
  expect(await downloaded()).toBe(false)
  // The sentence is one the search would find where the code is.
  expect(await downloaded(undefined, '/write/admin')).toBe(true)
})

test('审核陌生人的内容不伤到站长 / 从后台点页眉链接出去，自己文章的外站图片照常显示', async ({
  page,
}) => {
  seedPosts([
    {
      slug: 'own-picture',
      title: '站长的图',
      body: '![外面](https://example.com/own.png)',
      publishedAt: '2026-12-20T00:00:00Z',
    },
  ])
  const picture = await page.screenshot()
  await page.route('https://example.com/**', (route) =>
    route.fulfill({ contentType: 'image/png', body: picture }),
  )
  await page.goto('/write/admin')
  // Read by the browser: by now the links are React's, not the server's plain ones.
  await expect(page.getByText('没有待审核的内容')).toBeVisible()
  await page.waitForLoadState('networkidle')
  // Lasts only as long as the document does: says which way the link was followed.
  await page.evaluate(() => Object.assign(window, { sameDocument: true }))
  await page.getByRole('banner').getByRole('link', { name: '博客', exact: true }).click()
  await page.waitForURL(`${SITE}/`)
  await page.waitForLoadState('networkidle')
  // Followed without a page load, so the admin's headers still hold here; the post is then a load
  // of its own, which drops them.
  expect(await page.evaluate(() => 'sameDocument' in window)).toBe(true)
  await page.getByRole('link', { name: '站长的图' }).first().click()

  await expect
    .poll(() =>
      page.getByRole('img', { name: '外面' }).evaluate((img: HTMLImageElement) => img.naturalWidth),
    )
    .toBeGreaterThan(0)
  expect(await page.evaluate(() => 'sameDocument' in window)).toBe(false)
})

test('只用键盘审核：到审核页、通过', async ({ page, request }) => {
  await submit({ title: '示例：只用键盘', slug: 'keys-only' })
  await page.goto('/write/admin')
  await expect(rows(page)).toHaveCount(1)

  async function press(target: ReturnType<Page['locator']>) {
    for (let i = 0; i < 60; i += 1) {
      await page.keyboard.press('Tab')
      if (await target.evaluate((each) => each === document.activeElement)) break
    }
    await expect(target).toBeFocused()
    await page.keyboard.press('Enter')
  }

  await press(rows(page).getByRole('link', { name: '审核' }))
  await expect(button(page, '通过并发布')).toBeEnabled()
  await press(button(page, '通过并发布'))
  await press(dialog(page).getByRole('button', { name: '通过并发布' }))
  await expect(page.getByText('已通过并发布。')).toBeFocused()
  expect((await visit(request, 'keys-only')).status()).toBe(200)
})

test('英文界面：三个页面没有中文，浏览器标题也是英文', async ({ context, page }) => {
  await setAccount({ language: 'en' })
  await signIn(context, 'author')
  await submit({
    title: 'Sample post',
    slug: 'sample-post',
    summary: 'Sample summary',
    body: 'Sample body',
  })
  await page.setViewportSize({ width: 320, height: 640 })

  const noChinese = async () => {
    // 作者的笔名是作者写的内容，不翻译
    const text = (await page.locator('main').innerText()).replaceAll('林一', '')
    expect(text).not.toMatch(/[\u4e00-\u9fff]/)
    expect(await sideways(page)).toBe(0)
  }
  await page.goto('/write/admin')
  await expect(page).toHaveTitle('Waiting for review')
  await expect(rows(page)).toContainText(['New post'])
  await noChinese()
  await rows(page).getByRole('link', { name: 'Review' }).click()
  await expect(page).toHaveTitle('Review a post')
  await expect(button(page, 'Approve and publish')).toBeEnabled()
  await noChinese()
  await button(page, 'Approve and publish').click()
  await dialog(page).getByRole('button', { name: 'Approve and publish' }).click()
  await expect(page.getByText('Approved and published.')).toBeVisible()
  await page.goto('/write/admin/posts')
  await expect(page).toHaveTitle('All posts')
  await expect(rows(page)).toContainText(['First published'])
  await noChinese()
})

test('站长的登录刚过期 / 打开后台时自动续期，不用手动刷新', async ({ context, page }) => {
  await signIn(context, 'author', { access: 'expired' })
  await page.goto('/write/admin')
  await expect(page.getByText('没有待审核的内容')).toBeVisible()
})

test('站长没过两步验证 / 显示需要两步验证，没有标题和数字', async ({ context, page }) => {
  await submit({ title: '示例：不该看到', slug: 'unseen' })
  await signIn(context, 'no-mfa')
  await page.goto('/write/admin')
  await expect(page.getByText('需要两步验证')).toBeVisible()
  await expect(page.getByText('示例：不该看到')).toHaveCount(0)
  await expect(page.getByRole('navigation', { name: '后台栏目' })).not.toContainText(/\d/)
})

test.describe('停掉与恢复写作', () => {
  const STOPPED = /站长在 \d{4}-\d\d-\d\d \d\d:\d\d:\d\d（北京时间）停了你的写作/

  async function decideOn(page: Page, action: '停写' | '恢复', done: string | RegExp) {
    await button(page, action).click()
    await dialog(page).getByRole('button', { name: action }).click()
    await expect(page.getByText(done)).toBeFocused()
  }

  test('停掉与恢复：对方保存被拒并看到停写说明，恢复后能存，公开的文章一直在', async ({
    browser,
    page,
    request,
  }) => {
    await submit({ title: '示例：已经公开的', slug: 'stays-public' })
    await approveByApi('示例：已经公开的')
    const id = randomUUID()
    const made = await writing.post(POSTS, {
      data: { id, title: '示例草稿', slug: 'draft', summary: '', bodyMarkdown: '正文' },
    })
    expect(made.status(), await made.text()).toBe(201)

    const context = await browser.newContext()
    await stubExternalSites(context)
    await signIn(context, 'writer', { account: writer })
    const theirs = await context.newPage()
    await theirs.goto(`/write/edit?id=${id}`)
    const title = theirs.getByRole('textbox', { name: '标题' })
    await expect(title).toHaveValue('示例草稿')

    await page.goto('/write/admin')
    await page.getByRole('link', { name: '作者', exact: true }).click()
    await expect(page.getByText('现在 1 人，上限 200')).toBeVisible()
    await decideOn(page, '停写', '已停掉「林一」的写作。')
    await expect(rows(page)).toContainText(['已停写'])

    await title.fill('停写以后改的')
    await theirs.getByRole('button', { name: '保存草稿' }).click()
    await expect(theirs.getByText(STOPPED)).toBeVisible()
    expect((await visit(request, 'stays-public')).status()).toBe(200)

    await decideOn(page, '恢复', '已恢复「林一」的写作。')
    await theirs.getByRole('button', { name: '保存草稿' }).click()
    await expect(theirs.getByRole('status').filter({ hasText: '已保存' })).toBeVisible()
    await expect(title).toHaveValue('停写以后改的')
    await context.close()
  })

  test('停写后退出的人：只有停写时间，能恢复', async ({ page }) => {
    await page.goto('/write/admin/authors')
    await decideOn(page, '停写', '已停掉「林一」的写作。')
    const left = await writing.post('/api/v1/admin/my-data/leave', {
      data: { keepPublished: false, confirm: true },
    })
    expect(left.status(), await left.text()).toBe(204)
    await page.reload()

    await expect(page.getByText('现在 0 人，上限 200')).toBeVisible()
    await expect(page.locator('main')).not.toContainText('林一')
    await decideOn(page, '恢复', '已恢复。')
    await expect(rows(page)).toHaveCount(0)
  })

  test('只用键盘停写与恢复', async ({ page }) => {
    await page.goto('/write/admin/authors')
    await expect(rows(page)).toHaveCount(1)

    for (const [action, done] of [
      ['停写', '已停掉「林一」的写作。'],
      ['恢复', '已恢复「林一」的写作。'],
    ] as const) {
      await button(page, action).focus()
      await page.keyboard.press('Enter')
      const confirm = dialog(page).getByRole('button', { name: action })
      for (let i = 0; i < 5; i += 1) {
        if (await confirm.evaluate((each) => each === document.activeElement)) break
        await page.keyboard.press('Tab')
      }
      await expect(confirm).toBeFocused()
      await page.keyboard.press('Enter')
      await expect(page.getByText(done)).toBeFocused()
    }
  })

  for (const lang of ['zh', 'en'] as const) {
    for (const width of [320, 390, 1280]) {
      test(`${width}px ${lang}：作者一栏与确认框，axe、点按范围与横向滚动`, async ({
        context,
        page,
      }) => {
        const words =
          lang === 'zh'
            ? { stop: '停写', resume: '恢复', cancel: '取消', title: '作者' }
            : {
                stop: 'Stop writing',
                resume: 'Let write again',
                cancel: 'Cancel',
                title: 'Authors',
              }
        await setAccount({ language: lang })
        await signIn(context, 'author')
        // one who was stopped and has left, beside one who writes under the longest pen name
        const gone = `e2e-writer-${randomUUID()}`
        addWriter(gone)
        seedAuthor({ userId: gone, handle: 'gone', name: '走了的人' })
        const departing = await asAccount(gone)
        await page.setViewportSize({ width, height: 800 })
        await page.goto('/write/admin/authors')
        await expect(page).toHaveTitle(words.title)
        await rows(page)
          .filter({ hasText: 'gone' })
          .getByRole('button', { name: words.stop })
          .click()
        await dialog(page).getByRole('button', { name: words.stop }).click()
        await expect(dialog(page)).toHaveCount(0)
        const left = await departing.post('/api/v1/admin/my-data/leave', {
          data: { keepPublished: false, confirm: true },
        })
        expect(left.status(), await left.text()).toBe(204)
        await departing.dispose()
        await page.reload()

        await expect(rows(page)).toHaveCount(2)
        expect(await sideways(page)).toBe(0)
        await expectTapTarget(page, button(page, words.stop))
        await expectTapTarget(page, button(page, words.resume))
        await expectAccessible(page)
        if (lang === 'en') {
          const own = (await page.locator('main').innerText()).replaceAll('林一', '')
          expect(own).not.toMatch(/[\u4e00-\u9fff]/)
        }
        await page.screenshot({
          path: `../../.superpowers/shots/authors-${lang}-${width}.png`,
          fullPage: true,
        })
        await button(page, words.stop).click()
        await expect(dialog(page)).toBeVisible()
        expect(await sideways(page)).toBe(0)
        await expectAccessible(page)
        await page.screenshot({
          path: `../../.superpowers/shots/authors-stop-${lang}-${width}.png`,
        })
        await dialog(page).getByRole('button', { name: words.cancel }).click()
        removeWriter(gone)
      })
    }
  }
})
