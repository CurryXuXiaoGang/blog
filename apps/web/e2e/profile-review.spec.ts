/**
 * A writer's new pen name and bio on their way through the site owner's review (author-profile,
 * post-review): the profile page and the editing page, by keyboard, on narrow screens and for
 * assistive technology. With SCREENSHOTS=1 it also takes the screenshots the owner reviews.
 */
import { join } from 'node:path'
import AxeBuilder from '@axe-core/playwright'
import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test'
import { resetFakeAuth, signIn } from './auth'
import { approveProfile, returnProfile } from './reviews'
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

const SHOTS = join(import.meta.dirname, '../../../.superpowers/shots')
const WRITER = 'e2e-profile-writer'
const HANDLE = 'sample-writer'
const OLD = '示例作者'
const NEW = '示例作者二号'
const REFUSED = '示例作者三号'
const REASON = '示例原因：笔名请不要带编号。'

const LANGS = [
  {
    lang: 'zh',
    locale: 'zh-CN',
    name: '笔名',
    bio: '简介',
    save: '保存',
    saved: '已保存',
    waiting: `等待站长通过，读者现在看到的是「${OLD}」。`,
    returned: '需要修改',
    first: '站长通过你的第一篇文章后，笔名、主页地址和简介会一起公开。',
    byline: `通过后署名「${NEW}」`,
    title: '标题',
    body: '正文（Markdown）',
  },
  {
    lang: 'en',
    locale: 'en-US',
    name: 'Pen name',
    bio: 'Bio',
    save: 'Save',
    saved: 'Saved',
    waiting: `Waiting for the site owner’s approval. Readers still see “${OLD}”.`,
    returned: 'Changes needed',
    first:
      'Your pen name, page address and bio become public once the site owner approves your first post.',
    byline: `Published under the name “${NEW}” once approved`,
    title: 'Title',
    body: 'Body (Markdown)',
  },
] as const

const standing = (page: Page) => page.locator('main [aria-live="polite"]').first()
const address = (page: Page) =>
  page.getByRole('link', { name: `blog.curryxu.com/authors/${HANDLE}/` })

const sideways = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)

async function seriousViolations(page: Page): Promise<string[]> {
  const { violations } = await new AxeBuilder({ page }).analyze()
  return violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map((v) => v.id)
}

/** No sideways scrolling at any of the widths, and nothing serious for axe. */
async function check(page: Page, shot: string) {
  for (const width of [320, 390, 1280]) {
    await page.setViewportSize({ width, height: 844 })
    expect(await sideways(page), `${shot} ${width}px`).toBeLessThanOrEqual(0)
    if (width !== 320 && process.env['SCREENSHOTS']) {
      await page.screenshot({
        path: join(SHOTS, `profile-review-${shot}-${width}.png`),
        fullPage: true,
      })
    }
  }
  expect(await seriousViolations(page), shot).toEqual([])
}

/** Moves on with the keyboard alone until the element has the focus. */
async function tabTo(page: Page, target: Locator) {
  for (let i = 0; i < 40; i++) {
    if (await target.evaluate((el) => el === document.activeElement)) return
    await page.keyboard.press('Tab')
  }
  await expect(target).toBeFocused()
}

/** What a reader gets, who is not signed in. */
async function readerSees(request: APIRequestContext): Promise<string> {
  const response = await request.get(`/authors/${HANDLE}/`)
  expect(response.status()).toBe(200)
  return response.text()
}

function seedWriterWithProfile() {
  seedAuthor({ userId: WRITER, handle: HANDLE, name: OLD, bio: '示例简介。' })
  addWriter(WRITER)
}

// A writer on the list writes only while open writing is on (add-open-writing design D22).
test.beforeAll(() => openWriting(true))
test.afterAll(() => openWriting(false))

test.beforeEach(() => resetFakeAuth())

test.afterEach(async () => {
  clearPosts()
  clearWorkingCopies()
  removeWriter(WRITER)
  clearAuthors()
  await resetFakeAuth()
})

for (const text of LANGS) {
  test.describe(`资料页写明公开了没有（${text.lang}）`, () => {
    test.use({ locale: text.locale })

    test('资料页写明公开了没有 / 改名、等待、通过后公开，退回带原因', async ({
      context,
      page,
      request,
    }) => {
      // Three widths and axe on three pages.
      test.setTimeout(120_000)
      seedWriterWithProfile()
      seedPosts([
        {
          slug: 'sample-post',
          title: '示例：一篇已公开的文章',
          publishedAt: '2026-12-20T04:00:00Z',
          userId: WRITER,
        },
      ])
      await signIn(context, 'writer', { account: WRITER })
      await page.goto('/write/profile')

      const name = page.getByRole('textbox', { name: text.name })
      const bio = page.getByRole('textbox', { name: text.bio })
      const save = page.getByRole('button', { name: text.save, exact: true })
      const status = page.locator('main form').getByRole('status')
      await expect(name).toHaveValue(OLD)
      await expect(standing(page)).toBeEmpty()

      await tabTo(page, name)
      await page.keyboard.press('ControlOrMeta+a')
      await page.keyboard.type(NEW)
      await tabTo(page, bio)
      await tabTo(page, save)
      await page.keyboard.press('Enter')

      await expect(standing(page)).toHaveText(text.waiting)
      await expect(status).toHaveText(text.saved)
      await expect(name).toHaveValue(NEW)
      await expect(address(page)).toBeVisible()
      await check(page, `waiting-${text.lang}`)
      const before = await readerSees(request)
      expect(before).toContain(OLD)
      expect(before).not.toContain(NEW)

      await page.goto('/write/edit')
      await expect(page.getByText(text.byline)).toBeVisible()
      // A sample article, so that the screenshot shows the byline on a page in use.
      await page.getByRole('textbox', { name: text.title }).fill('示例：一篇还没提交的文章')
      await page.getByRole('textbox', { name: text.body }).fill('示例正文。')
      await check(page, `editor-${text.lang}`)

      await approveProfile(NEW)
      expect(await readerSees(request)).toContain(NEW)

      await page.goto('/write/profile')
      await expect(name).toHaveValue(NEW)
      await expect(standing(page)).toBeEmpty()

      await name.fill(REFUSED)
      await save.click()
      await expect(status).toHaveText(text.saved)
      await returnProfile(REFUSED, REASON)
      await page.reload()

      await expect(standing(page).getByRole('heading', { level: 2 })).toHaveText(text.returned)
      await expect(standing(page)).toContainText(REASON)
      await expect(name).toHaveValue(REFUSED)
      await check(page, `returned-${text.lang}`)
      expect(await readerSees(request)).not.toContain(REFUSED)
    })

    test('资料页写明公开了没有 / 还没有文章公开过：主页地址不是链接', async ({ context, page }) => {
      seedWriterWithProfile()
      await signIn(context, 'writer', { account: WRITER })
      await page.goto('/write/profile')

      await expect(standing(page)).toHaveText(text.first)
      await expect(page.getByText(`blog.curryxu.com/authors/${HANDLE}/`)).toBeVisible()
      await expect(address(page)).toHaveCount(0)
      await check(page, `never-public-${text.lang}`)
    })
  })
}
