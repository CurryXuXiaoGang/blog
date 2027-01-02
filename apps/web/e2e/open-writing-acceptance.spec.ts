/**
 * From a writer's submission to every reader, and a writer's new name and bio through the admin
 * pages (blog-admin). With SCREENSHOTS=1 it also takes the screenshots the owner reviews.
 */
import { join } from 'node:path'
import AxeBuilder from '@axe-core/playwright'
import {
  expect,
  request as playwrightRequest,
  test,
  type APIRequestContext,
  type Browser,
  type Locator,
  type Page,
} from '@playwright/test'
import { resetFakeAuth, signIn } from './auth'
import {
  addWriter,
  clearAuthors,
  clearPosts,
  openWriting,
  removeWriter,
  seedAuthor,
  seedPosts,
} from './seed'

const SITE = 'http://localhost:3100'
const SHOTS = join(import.meta.dirname, '../../../.superpowers/shots')
const WRITER = 'e2e-profile-writer'
const OTHER = 'e2e-second-writer'
const HANDLE = 'sample-writer'
const OLD = '示例作者'
const NEW = '示例作者二号'
const REFUSED = '示例作者三号'
const REASON = '示例原因：笔名请不要带编号。'
/** Long and unbroken: it has to wrap rather than push a narrow page wide. */
const BIO = `示例简介：${'abcdefghij'.repeat(9)}`

const LANGS = [
  {
    lang: 'zh',
    locale: 'zh-CN',
    sections: '后台栏目',
    changes: '改了资料',
    approve: '通过',
    back: '退回',
    approveTitle: '通过这份资料？',
    approveBody: '读者会看到新的笔名和简介。',
    returnTitle: '退回这份资料？',
    approved: '已通过。',
    returned: '已退回。',
    nothing: '没有待审核的内容',
  },
  {
    lang: 'en',
    locale: 'en-US',
    sections: 'Admin sections',
    changes: 'Profile changes',
    approve: 'Approve',
    back: 'Return',
    approveTitle: 'Approve this profile?',
    approveBody: 'Readers will see the new pen name and bio.',
    returnTitle: 'Return this profile?',
    approved: 'Approved.',
    returned: 'Returned to the author.',
    nothing: 'Nothing is waiting for review',
  },
] as const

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

async function saveProfile(writing: APIRequestContext, name: string, bio: string) {
  const saved = await writing.put('/api/v1/admin/profile', { data: { name, bio } })
  expect(saved.status(), await saved.text()).toBe(200)
}

async function submit(
  writing: APIRequestContext,
  title: string,
  slug: string,
  tags: string[] = [],
) {
  const id = crypto.randomUUID()
  const made = await writing.post('/api/v1/admin/posts', {
    data: { id, title, slug, summary: '示例摘要', bodyMarkdown: '示例正文', tags },
  })
  expect(made.status(), await made.text()).toBe(201)
  const sent = await writing.post(`/api/v1/admin/posts/${id}/submit`, { data: { version: 1 } })
  expect(sent.status(), await sent.text()).toBe(200)
}

/** A writer who has been public before: only such a one's name and bio are decided on alone. */
function seedPublishedWriter() {
  seedAuthor({ userId: WRITER, handle: HANDLE, name: OLD, bio: '示例简介。' })
  addWriter(WRITER)
  seedPosts([
    {
      slug: 'sample-post',
      title: '示例：一篇已公开的文章',
      publishedAt: '2026-12-20T04:00:00Z',
      userId: WRITER,
    },
  ])
}

const rows = (page: Page) => page.getByRole('main').getByRole('listitem')
const dialog = (page: Page) => page.getByRole('dialog')
const sideways = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)

/** No sideways scrolling at any of the widths, and nothing serious for axe, light and dark. */
async function check(page: Page, shot: string) {
  for (const width of [320, 390, 1280]) {
    await page.setViewportSize({ width, height: 844 })
    expect(await sideways(page), `${shot} ${width}px`).toBeLessThanOrEqual(0)
    if (width !== 320 && process.env['SCREENSHOTS']) {
      await page.screenshot({
        path: join(SHOTS, `admin-profile-${shot}-${width}.png`),
        fullPage: true,
      })
    }
  }
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme })
    const { violations } = await new AxeBuilder({ page }).analyze()
    expect(
      violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id),
      `${shot} ${colorScheme}`,
    ).toEqual([])
  }
  await page.emulateMedia({ colorScheme: 'light' })
}

/** Moves on with the keyboard alone until the element has the focus. */
async function tabTo(page: Page, target: Locator) {
  for (let i = 0; i < 60; i++) {
    if (await target.evaluate((el) => el === document.activeElement)) return
    await page.keyboard.press('Tab')
  }
  await expect(target).toBeFocused()
}

test.beforeEach(async () => {
  clearPosts()
  clearAuthors()
  await resetFakeAuth()
})

test.afterEach(async () => {
  clearPosts()
  removeWriter(WRITER)
  removeWriter(OTHER)
  clearAuthors()
  await resetFakeAuth()
})

for (const text of LANGS) {
  test.describe(`后台处理资料修改（${text.lang}）`, () => {
    test.use({ locale: text.locale })
    // a writer on the list writes only while open writing is on (add-open-writing design D22)
    test.beforeAll(() => openWriting(true))
    test.afterAll(() => openWriting(false))

    test('在待审核里处理资料修改 / 通过与退回，只用键盘', async ({ context, page, request }) => {
      // Three widths and axe, on the list and on both dialogs.
      test.setTimeout(180_000)
      seedPublishedWriter()
      const writing = await asAccount(WRITER)
      await submit(writing, '示例：排在前面的投稿', 'queued-first')
      await saveProfile(writing, NEW, BIO)
      const authorPage = async () => (await request.get(`/authors/${HANDLE}/`)).text()

      await signIn(context, 'author')
      await page.goto('/write/admin')

      const count = page.getByRole('navigation', { name: text.sections }).getByRole('status')
      await expect(count).toHaveText('2')
      await expect(rows(page)).toHaveCount(2)
      await expect(rows(page).nth(0)).toContainText('示例：排在前面的投稿')
      const item = rows(page).nth(1)
      await expect(item).toContainText(text.changes)
      await expect(item).toContainText(NEW)
      await expect(item).toContainText(OLD)
      await check(page, `list-${text.lang}`)

      const approve = item.getByRole('button', { name: text.approve, exact: true })
      await tabTo(page, approve)
      await page.keyboard.press('Enter')
      await expect(dialog(page)).toHaveAccessibleName(text.approveTitle)
      await expect(dialog(page)).toContainText(text.approveBody)
      await check(page, `approve-${text.lang}`)
      expect(await authorPage()).not.toContain(NEW)
      const confirm = dialog(page).getByRole('button', { name: text.approve, exact: true })
      await tabTo(page, confirm)
      await page.keyboard.press('Enter')

      await expect(page.getByText(text.approved, { exact: true })).toBeFocused()
      await expect(count).toHaveText('1')
      await expect(rows(page)).toHaveCount(1)
      expect(await authorPage()).toContain(NEW)
      await check(page, `approved-${text.lang}`)

      await saveProfile(writing, REFUSED, BIO)
      await page.reload()
      const again = rows(page).filter({ hasText: REFUSED })
      await again.getByRole('button', { name: text.back, exact: true }).click()
      await expect(dialog(page)).toHaveAccessibleName(text.returnTitle)
      await dialog(page).getByRole('textbox').fill(REASON)
      await check(page, `return-${text.lang}`)
      await dialog(page).getByRole('button', { name: text.back, exact: true }).click()

      await expect(page.getByText(text.returned, { exact: true })).toBeFocused()
      await expect(count).toHaveText('1')
      expect(await authorPage()).not.toContain(REFUSED)
      const mine = await (await writing.get('/api/v1/admin/profile')).json()
      expect(mine).toMatchObject({ proposal: { state: 'returned', reason: REASON } })
      await writing.dispose()
    })
  })
}

const TAG_PAGE = `/tags?name=${encodeURIComponent('示例标签')}`

/** What one who is not the site owner is shown, across every public way to a post. */
async function publicPages(request: APIRequestContext) {
  const search = '/search/?q=%E7%A4%BA%E4%BE%8B'
  // /tags lists tag names only: the tag's own page is where a title would show
  const paths = ['/', '/tags', TAG_PAGE, '/archive/', search, '/feed.xml']
  return Promise.all(
    paths.map(async (path) => ({ path, body: await (await request.get(path)).text() })),
  )
}

/** A window of its own: signed out, the site owner's, or a signed-in reader's. */
async function window_(browser: Browser, account?: string): Promise<Page> {
  const context = await browser.newContext({ baseURL: SITE, locale: 'zh-CN' })
  if (account === 'owner') await signIn(context, 'author')
  else if (account) await signIn(context, 'newcomer', { account })
  return context.newPage()
}

/** Anyone signed in starts writing by themselves: a pen name, an address and the agreement. */
async function startWriting(page: Page, name: string, handle: string) {
  await page.goto('/write/start')
  const main = page.getByRole('main')
  await main.getByRole('textbox', { name: '笔名' }).fill(name)
  await main.getByRole('textbox', { name: '主页地址' }).fill(handle)
  await main.getByRole('checkbox', { name: '我看过并同意作者守则、用户协议和隐私政策' }).check()
  await main.getByRole('button', { name: '开始写作' }).click()
  await expect(page).toHaveURL('/write')
}

test.describe('英文界面看别人的文章', () => {
  test.use({ locale: 'en-US' })

  test('通过的文章所有人都看得到 / 英文界面看别人的文章', async ({ page }) => {
    const TITLE = '示例：甲写的中文文章'
    const BODY = '示例正文：这一段是作者写的中文。'
    seedAuthor({ userId: WRITER, handle: HANDLE, name: '林一' })
    addWriter(WRITER)
    // as an approved one is: public, and its writer's
    seedPosts([
      {
        slug: 'chinese-post',
        title: TITLE,
        body: BODY,
        publishedAt: '2026-12-20T04:00:00Z',
        userId: WRITER,
      },
    ])
    const english = async () => {
      await expect(page.locator('html')).toHaveAttribute('lang', 'en')
      const nav = page.getByRole('navigation', { name: 'Main', exact: true })
      await expect(nav.getByRole('link', { name: 'Blog', exact: true })).toBeVisible()
    }

    await page.goto('/')
    await english()
    await expect(page.getByRole('link', { name: TITLE })).toBeVisible()
    await expect(page.getByRole('main')).toContainText('林一')

    await page.getByRole('link', { name: TITLE }).click()
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(TITLE)
    await english()
    await expect(page.getByRole('main')).toContainText(BODY)
    await expect(page.getByRole('main')).toContainText('林一')
  })
})

test.describe('从提交到公开', () => {
  // the suite runs with open writing off, as the site does
  test.beforeAll(() => openWriting(true))
  test.afterAll(() => openWriting(false))

  test('通过的文章所有人都看得到 / 从提交到公开：四个窗口', async ({ browser }) => {
    test.setTimeout(120_000)
    const TITLE = '示例：第一篇公开的投稿'
    // what every listing holds: a search result marks the found words, which splits the title
    const LINK = '/posts/first-public'
    const writer = await window_(browser, WRITER)
    const other = await window_(browser, OTHER)
    const nobody = await window_(browser)
    const owner = await window_(browser, 'owner')
    await startWriting(writer, '林一', HANDLE)
    await startWriting(other, '示例乙', 'second-writer')

    await submit(await asAccount(WRITER), TITLE, 'first-public', ['示例标签'])
    await writer.reload()
    await expect(writer.getByRole('main')).toContainText(TITLE)

    for (const page of [other, nobody]) {
      for (const { path, body } of await publicPages(page.request)) {
        expect(body, path).not.toContain(LINK)
      }
      expect((await page.request.get(`/authors/${HANDLE}/`)).status()).toBe(404)
      expect((await page.request.get('/posts/first-public/')).status()).toBe(404)
    }

    await owner.goto('/write/admin')
    await rows(owner).getByRole('link', { name: '审核' }).click()
    await owner.getByRole('button', { name: '通过并发布', exact: true }).click()
    await dialog(owner).getByRole('button', { name: '通过并发布' }).click()
    await expect(owner.getByText('已通过并发布。')).toBeVisible()

    // every page looked at before does show it now, so none of those looks was at an empty place
    for (const { path, body } of await publicPages(nobody.request)) {
      if (path !== '/tags') expect(body, path).toContain(LINK)
    }
    for (const page of [other, nobody]) {
      await page.goto('/')
      await expect(page.getByRole('link', { name: TITLE })).toBeVisible()
      await expect(page.getByRole('main')).toContainText('林一')
      await page.getByRole('main').getByRole('link', { name: '林一' }).first().click()
      await expect(page).toHaveURL(`/authors/${HANDLE}/`)
      await expect(page.getByRole('link', { name: TITLE })).toBeVisible()
    }
    await other.goto('/write')
    await expect(other.getByRole('main').getByText('还没有文章')).toBeVisible()
    await expect(other.getByRole('main')).not.toContainText(TITLE)
  })
})
