/**
 * What the writing pages say when the API answers 429 (post-authoring / 每天新建草稿的上限,
 * 写请求的频率上限; media / 别人传图不挡住站长, 别人删图不挡住站长). The answers are made up here: the
 * limits themselves are tested against the API.
 */
import { expect, test, type Page, type Route } from '@playwright/test'
import { resetFakeAuth, setAccount, signIn } from './auth'
import { screenshot } from './image-samples'
import { clearMedia, clearPosts, clearWorkingCopies } from './seed'

const POSTS = '**/api/v1/admin/posts'
const MEDIA = '**/api/v1/admin/media/*'
const SHOTS = 'test-results/screenshots'

const WORDS = {
  zh: {
    title: '标题',
    body: '正文（Markdown）',
    saveDraft: '保存草稿',
    saved: '已保存',
    added: '插入的图片',
    retry: '重试',
    uploaded: '已传好',
    remove: '删除',
    confirmRemove: '删除图片',
    sample: '示例：山路上的一天',
    typed: '早上六点出发，路上有雾。',
    tooFast: (n: number) => `保存失败：写得太快，${n} 秒后自动再保存`,
    publish: '发布',
    notPublished: (n: number) => `发布失败：操作太快，${n} 秒后再试`,
    hint: '停止打字几秒后会自动保存',
    daily: '保存失败：今天新建的草稿已达 50 篇，明天 00:00 后恢复',
    busy: '没传上去：另一张图片还在上传，请稍后重试。正文和图片都还在。',
    notRemoved: '没删成，请稍后再试',
  },
  en: {
    title: 'Title',
    body: 'Body (Markdown)',
    saveDraft: 'Save draft',
    saved: 'Saved',
    added: 'Added images',
    retry: 'Try again',
    uploaded: 'Uploaded',
    remove: 'Delete',
    confirmRemove: 'Delete image',
    sample: 'Sample: a day on the trail',
    typed: 'We left at six in the morning, in the fog.',
    tooFast: (n: number) => `Couldn’t save: Saving too often. It will save again in ${n} s`,
    publish: 'Publish',
    notPublished: (n: number) => `Couldn’t publish: Too many changes at once. Try again in ${n} s`,
    hint: 'Saves automatically a few seconds after you stop typing',
    daily:
      'Couldn’t save: You’ve reached today’s limit of 50 new drafts. You can start new ones after 00:00 tomorrow',
    busy: 'Not uploaded: Another image is still uploading. Try again shortly. Your text and the image are still here.',
    notRemoved: 'Couldn’t delete it. Try again later',
  },
}

const main = (page: Page) => page.getByRole('main')
const field = (page: Page, name: string) => page.getByRole('textbox', { name, exact: true })
const button = (page: Page, name: string) => main(page).getByRole('button', { name, exact: true })

const refuse = (route: Route, code: string, retryAfterSeconds: number, extra: object = {}) =>
  route.fulfill({
    status: 429,
    contentType: 'application/problem+json',
    headers: { 'Retry-After': String(retryAfterSeconds) },
    body: JSON.stringify({ status: 429, code, retryAfterSeconds, ...extra }),
  })

/** Nothing sticks out sideways; the picture is for looking at. */
async function look(page: Page, name: string): Promise<void> {
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    ),
  ).toBe(0)
  await page.screenshot({ path: `${SHOTS}/${name}.png` })
}

function clear() {
  clearPosts()
  clearWorkingCopies()
  clearMedia()
}

test.beforeEach(async () => {
  await resetFakeAuth()
  clear()
})

test.afterAll(async () => {
  await resetFakeAuth()
  clear()
})

for (const lang of ['zh', 'en'] as const) {
  for (const width of [390, 1280]) {
    test.describe(`${lang} ${width}`, () => {
      const words = WORDS[lang]
      const shot = (name: string) => `limits-${name}-${lang}-${width}`

      test.beforeEach(async ({ context, page }) => {
        await setAccount({ language: lang })
        await signIn(context, 'author')
        await page.setViewportSize({ width, height: 844 })
      })

      test('写请求的频率上限 / 连续写：提示，等待时打字不发，到时间后自动存好', async ({
        page,
      }) => {
        await page.goto('/write/edit')
        await field(page, words.title).fill(words.sample)
        await button(page, words.saveDraft).click()
        await expect(main(page).getByRole('status')).toContainText(words.saved)
        const sent: unknown[] = []
        await page.route(`${POSTS}/*`, async (route) => {
          if (route.request().method() !== 'PUT') return route.continue()
          sent.push(route.request().postDataJSON())
          return sent.length === 1 ? refuse(route, 'too_fast', 8) : route.continue()
        })

        await field(page, words.body).fill(words.typed)
        await expect(main(page).getByRole('alert')).toHaveText(words.tooFast(8))
        await look(page, shot('too-fast'))
        await field(page, words.body).fill(`${words.typed} 2`)
        // Past the pause after which typing is saved otherwise.
        await page.waitForTimeout(4000)
        expect(sent).toHaveLength(1)

        await expect(main(page).getByRole('status')).toContainText(words.saved, { timeout: 10_000 })
        expect(sent).toHaveLength(2)
        expect(sent[1]).toMatchObject({ bodyMarkdown: `${words.typed} 2` })
        await expect(field(page, words.body)).toHaveValue(`${words.typed} 2`)
        await expect(main(page).getByRole('alert')).toHaveCount(0)
      })

      test('写请求的频率上限 / 有没保存的字时发布：写明没发布，自动存好以后也还在', async ({
        page,
      }) => {
        await page.goto('/write/edit')
        await field(page, words.title).fill(words.sample)
        await button(page, words.saveDraft).click()
        await expect(main(page).getByRole('status')).toContainText(words.saved)
        let sent = 0
        await page.route(`${POSTS}/*`, (route) => {
          if (route.request().method() !== 'PUT') return route.continue()
          sent += 1
          return sent === 1 ? refuse(route, 'too_fast', 8) : route.continue()
        })

        await field(page, words.body).fill(words.typed)
        await button(page, words.publish).click()
        const dialog = page.getByRole('dialog')
        await dialog.getByRole('button', { name: words.publish, exact: true }).click()

        const alerts = main(page).getByRole('alert')
        await expect(alerts).toHaveText([words.tooFast(8), words.notPublished(8)])
        await expect(page.getByText(words.hint)).toHaveCount(0)
        await look(page, shot('not-published'))

        await expect(main(page).getByRole('status')).toContainText(words.saved, { timeout: 12_000 })
        await expect(alerts).toHaveText([words.notPublished(8)])
        expect(sent).toBe(2)
      })

      test('每天新建草稿的上限 / 反复新建再删除：提示，输入仍在', async ({ page }) => {
        let sent = 0
        await page.route(POSTS, (route) => {
          if (route.request().method() !== 'POST') return route.continue()
          sent += 1
          return refuse(route, 'daily_draft_limit', 3600, { params: { limit: 50 } })
        })
        await page.goto('/write/edit')
        await field(page, words.title).fill(words.sample)
        await field(page, words.body).fill(words.typed)

        await expect(main(page).getByRole('alert')).toHaveText(words.daily)
        await look(page, shot('daily-drafts'))
        await field(page, words.body).fill(`${words.typed} 2`)
        await page.waitForTimeout(4000)

        expect(sent).toBe(1)
        await expect(field(page, words.title)).toHaveValue(words.sample)
        await expect(field(page, words.body)).toHaveValue(`${words.typed} 2`)
      })

      test('别人传图不挡住站长 / 同一个人同时传两张：重试传好；删图没轮到：没删成', async ({
        page,
      }) => {
        await page.goto('/write/edit')
        await field(page, words.body).fill(words.typed)
        let uploads = 0
        await page.route(MEDIA, (route) => {
          uploads += 1
          return uploads === 1 ? refuse(route, 'upload_busy', 5) : route.continue()
        })
        await page.locator('input[type="file"]').setInputFiles(await screenshot(page, 600, 400))

        const added = page.getByRole('list', { name: words.added })
        await expect(added).toContainText(words.busy)
        await added.scrollIntoViewIfNeeded()
        await look(page, shot('upload-busy'))
        await added.getByRole('button', { name: words.retry, exact: true }).click()
        await expect(added).toContainText(words.uploaded)
        expect(uploads).toBe(2)
        await expect(main(page).getByRole('status')).toContainText(words.saved)

        await page.route(`${MEDIA}/delete`, (route) => refuse(route, 'image_change_timeout', 5))
        await page.goto('/write/images')
        await button(page, words.remove).click()
        await page
          .getByRole('dialog')
          .getByRole('button', { name: words.confirmRemove, exact: true })
          .click()

        await expect(main(page).getByRole('alert')).toHaveText(words.notRemoved)
        await look(page, shot('image-not-deleted'))
        await expect(button(page, words.remove)).toBeEnabled()
      })
    })
  }
}
