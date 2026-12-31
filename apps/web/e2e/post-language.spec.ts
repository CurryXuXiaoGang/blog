/**
 * The language of a post, from choosing it in the editor to what a reader's page is marked with
 * (post-authoring, site-language).
 */
import AxeBuilder from '@axe-core/playwright'
import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test'
import { signIn } from './auth'
import { clearPosts, clearWorkingCopies, seedPosts, seedWorkingCopies } from './seed'
import { boxOf } from './tap'

const ORIGIN = 'http://localhost:3100'
const POSTS = `${ORIGIN}/api/v1/admin/posts`
const TAG = '示例'
const PICTURE = 'https://example.com/a.png'

/** Read by the language of the closest element that says one. */
const langOf = (locator: Locator) =>
  locator.evaluate((element) => element.closest('[lang]')?.getAttribute('lang'))

const field = (page: Page, name: string) => page.getByRole('textbox', { name, exact: true })
const button = (page: Page, name: string) =>
  page.locator('main').getByRole('button', { name, exact: true })
const dialog = (page: Page) => page.getByRole('dialog')
const choice = (page: Page, name: '中文' | 'English') =>
  page.getByRole('radio', { name, exact: true })

/** The three articles of these tests, oldest first: one month, one tag. */
const ARTICLES = [
  { slug: 'sample-first', title: '示例甲', day: 18 },
  { slug: 'sample-second', title: '示例乙 sample', day: 19 },
  { slug: 'sample-third', title: '示例丙', day: 20 },
] as const
const [, SECOND] = ARTICLES

const BODY = [
  '## One',
  'A sample paragraph.',
  '```bash\necho sample\n```',
  '## Two',
  '| Name | Value |\n| --- | --- |\n| sample | 1 |',
  '## Three',
  `![A sample picture](${PICTURE})`,
].join('\n\n')

/** What a reader who is not signed in is told about the post. */
async function published(request: APIRequestContext, slug: string) {
  const response = await request.get(`${process.env['API_BASE_URL']}/posts/${slug}`)
  expect(response.status()).toBe(200)
  return (await response.json()) as { language: string; updatedAt: string }
}

/** Makes a published post English through the authoring API, as an update of the author's would. */
async function makeEnglish(page: Page, title: string) {
  const headers = { Origin: ORIGIN }
  const list = (await (await page.request.get(POSTS)).json()) as {
    items: { id: string; title: string }[]
  }
  const { id } = list.items.find((item) => item.title === title)!
  const saved = (await (await page.request.get(`${POSTS}/${id}`)).json()) as {
    slug: string
    summary: string
    bodyMarkdown: string
    version: number
  }
  const { slug, summary, bodyMarkdown, version } = saved
  const data = { slug, title, summary, bodyMarkdown, tags: [TAG], language: 'en', version }
  const put = await page.request.put(`${POSTS}/${id}`, { headers, data })
  expect(put.status()).toBe(200)
  const next = ((await put.json()) as { version: number }).version
  const done = await page.request.post(`${POSTS}/${id}/publish`, {
    headers,
    data: { version: next },
  })
  expect(done.status()).toBe(200)
}

async function expectAccessible(page: Page, screen: string) {
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme })
    const { violations } = await new AxeBuilder({ page }).analyze()
    expect
      .soft(
        violations
          .filter(({ impact }) => impact === 'serious' || impact === 'critical')
          .map(({ id, nodes }) => [id, ...nodes.map(({ target }) => target.join(' '))]),
        `${screen}, ${colorScheme}`,
      )
      .toEqual([])
  }
}

test.beforeEach(async ({ context }) => {
  clearPosts()
  clearWorkingCopies()
  await context.route(PICTURE, (route) => route.abort())
  await signIn(context, 'author')
})

test.afterAll(() => {
  clearPosts()
  clearWorkingCopies()
})

test('语言随草稿与发布版本走 / 给已发布文章补选；公开接口给出文章语言 / 没发布的改动看不到、只改语言更新后立即生效', async ({
  page,
  context,
  request,
}) => {
  const { slug, title } = SECOND
  seedPosts([
    {
      slug,
      title,
      body: '示例正文',
      publishedAt: '2026-12-19T04:00:00Z',
      updatedAt: '2026-12-22T04:00:00Z',
    },
  ])
  seedWorkingCopies()
  const reader = await context.newPage()
  const body = reader.locator('[data-post-body]')
  const heading = reader.getByRole('heading', { level: 1 })
  const header = reader.locator('main header')
  const result = reader.locator('main').getByRole('heading', { level: 2, name: title })
  const readAs = async (lang: string) => {
    await reader.goto(`/posts/${slug}/`)
    await expect(header).toContainText('更新 2026-12-22')
    expect(await langOf(heading)).toBe(lang)
    expect(await langOf(body)).toBe(lang)
    await reader.goto(`/search?q=${encodeURIComponent('示例')}`)
    await expect(result).toHaveAttribute('lang', lang)
  }
  await readAs('zh-CN')
  const before = await published(request, slug)

  await page.goto('/write')
  await page.getByRole('link', { name: '编辑' }).click()
  await expect(choice(page, '中文')).toBeChecked()
  await choice(page, 'English').check()
  await expect(page.getByRole('status')).toContainText('修改已保存')
  await expect(page.locator('main')).toContainText('读者现在看到的还是旧内容')

  await readAs('zh-CN')
  expect((await published(request, slug)).language).toBe('zh')

  await button(page, '更新').click()
  await dialog(page).getByRole('button', { name: '更新', exact: true }).click()
  await expect(dialog(page)).toHaveCount(0)
  await expect(page.locator('main')).toContainText('已更新，读者现在看到的是新内容。')

  await readAs('en')
  expect(await published(request, slug)).toMatchObject({
    language: 'en',
    updatedAt: before.updatedAt,
  })
})

test('内容保持原文并标明语言 / 中文界面看英文文章、各处列表中英混排', async ({ page }) => {
  seedPosts(
    ARTICLES.map(({ slug, title, day }) => ({
      slug,
      title,
      summary: `${title}的摘要`,
      body: slug === SECOND.slug ? BODY : '示例正文',
      tags: [TAG],
      publishedAt: `2026-12-${day}T04:00:00Z`,
    })),
  )
  seedWorkingCopies()
  await makeEnglish(page, SECOND.title)

  for (const path of ['/', `/tags?${new URLSearchParams({ name: TAG })}`, '/archive']) {
    await page.goto(path)
    for (const { title, slug } of ARTICLES) {
      const lang = slug === SECOND.slug ? 'en' : 'zh-CN'
      const item = page.locator('main').getByRole('listitem').filter({ hasText: title })
      await expect(item, `${path} ${title}`).toHaveCount(1)
      expect(await langOf(item.getByRole('link', { name: title })), path).toBe(lang)
      expect(await langOf(item.getByText(`${title}的摘要`)), path).toBe(lang)
    }
  }

  await page.goto(`/posts/${SECOND.slug}/`, { waitUntil: 'networkidle' })
  const article = page.locator('main article')
  const body = page.locator('[data-post-body]')
  const toc = page.locator('main').getByRole('navigation', { name: '目录' })
  for (const [name, part] of [
    ['title', article.getByRole('heading', { level: 1 })],
    ['body', body.getByText('A sample paragraph.')],
    ['code', body.locator('pre code')],
    ['table', body.getByRole('cell', { name: 'sample' })],
    ['contents', toc.getByRole('link', { name: 'Two' })],
    ['picture', body.getByRole('img', { name: 'A sample picture' })],
  ] as const) {
    expect(await langOf(part), name).toBe('en')
  }
  for (const [name, part] of [
    ['tag', article.locator('header').getByRole('link', { name: TAG, exact: true })],
    ['page', page.locator('html')],
    ['copy', page.getByRole('button', { name: '复制' })],
  ] as const) {
    expect(await langOf(part), name).toBe('zh-CN')
  }
  const neighbours = page.getByRole('navigation', { name: '上一篇与下一篇' })
  for (const { title, slug } of ARTICLES) {
    if (slug === SECOND.slug) continue
    expect(await langOf(neighbours.getByRole('link', { name: title }))).toBe('zh-CN')
  }
  await expectAccessible(page, 'article')
})

const INTERFACES = [
  { locale: 'zh-CN', html: 'zh-CN', group: '文章语言', title: '标题' },
  { locale: 'en-US', html: 'en', group: 'Post language', title: 'Title' },
]

for (const { locale, html, group, title } of INTERFACES) {
  test.describe(`interface ${locale}`, () => {
    test.use({ locale, viewport: { width: 320, height: 640 } })

    for (const fontSize of ['16px', '32px']) {
      test(`选择文章语言 / 手机宽度与键盘，界面 ${html}，根字号 ${fontSize}`, async ({ page }) => {
        await page.addInitScript((size) => {
          document.addEventListener('DOMContentLoaded', () => {
            const style = document.createElement('style')
            style.textContent = `html { font-size: ${size} !important; }`
            document.head.append(style)
          })
        }, fontSize)
        await page.goto('/write/edit', { waitUntil: 'networkidle' })
        await expect(page.locator('html')).toHaveAttribute('lang', html)
        await expect(page.locator('html')).toHaveCSS('font-size', fontSize)
        await expect(field(page, title)).toBeEditable()
        await expect(choice(page, '中文')).toBeChecked()

        // Only the keyboard from here: Tab to the group, then an arrow to the other choice.
        const focused = choice(page, '中文')
        for (let presses = 0; presses < 40; presses += 1) {
          if (await focused.evaluate((input) => input === document.activeElement)) break
          await page.keyboard.press('Tab')
        }
        await expect(focused).toBeFocused()
        await page.keyboard.press('ArrowRight')
        await expect(choice(page, 'English')).toBeChecked()
        await expect(choice(page, 'English')).toBeFocused()

        const sideways = await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        )
        expect(sideways, 'sideways scroll').toBeLessThanOrEqual(0)
        const options = page.getByRole('group', { name: group }).locator('label')
        await expect(options).toHaveText(['中文', 'English'])
        for (const option of await options.all()) {
          await option.scrollIntoViewIfNeeded()
          const box = await boxOf(option)
          expect(box.x).toBeGreaterThanOrEqual(0)
          expect(box.x + box.width).toBeLessThanOrEqual(320)
          const cut = await option.evaluate((label) =>
            [label, ...label.querySelectorAll('span')].some(
              (each) => each.scrollWidth > each.clientWidth + 1 && each.clientWidth > 0,
            ),
          )
          expect(cut, 'text cut off').toBe(false)
          expect(box.width).toBeGreaterThanOrEqual(44)
          expect(box.height).toBeGreaterThanOrEqual(44)
          // Its corners are its own too: a tap anywhere on it chooses it.
          const covered = await option.evaluate((label) => {
            const { left, right, top, bottom } = label.getBoundingClientRect()
            return [left + 1, right - 1].some((x) =>
              [top + 1, bottom - 1].some(
                (y) => document.elementFromPoint(x, y)?.closest('label') !== label,
              ),
            )
          })
          expect(covered, 'something over the choice').toBe(false)
        }
        await expectAccessible(page, `editor ${html} ${fontSize}`)
      })
    }
  })
}
