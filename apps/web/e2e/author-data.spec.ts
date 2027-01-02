/**
 * e2e for taking one's content away and leaving (author-data). An invited author is the fake login
 * service's `stranger` put on the author list; `author` is the site owner. Sample content only.
 *
 * Every test empties the tables it filled: the other specs assert against an empty database.
 */
import { readFile } from 'node:fs/promises'
import { crc32 } from 'node:zlib'
import AxeBuilder from '@axe-core/playwright'
import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { resetFakeAuth, signIn } from './auth'
import { screenshot } from './image-samples'
import { approve } from './reviews'
import {
  openWriting,
  clearAuthors,
  clearMedia,
  clearPosts,
  clearWorkingCopies,
  clearWriters,
  loseImageObject,
  seedAuthor,
  seedWriter,
  stopWriter,
} from './seed'
import { expectTapTarget } from './tap'

const WRITER = 'e2e-stranger'
const ORIGIN = { Origin: 'http://localhost:3100' }
// images are exported in the order of their ids
const FIRST = '00000000-0000-4000-8000-0000000000a1'
const LAST = 'ffffffff-ffff-4fff-bfff-0000000000a2'
const POST = '00000000-0000-4000-8000-0000000000b1'
const DRAFT = '00000000-0000-4000-8000-0000000000b2'
const BACKUP = 'cx-write:backup-e2e:00000000-0000-4000-8000-0000000000c1:x'

const hex = (id: string) => id.replaceAll('-', '')

/** An invited author with two images, a published post and a draft. */
async function seedContent(context: BrowserContext, page: Page): Promise<void> {
  seedWriter(WRITER)
  seedAuthor({ userId: WRITER, handle: 'linyi', name: '林一', bio: '示例简介。' })
  await signIn(context, 'stranger')
  await page.goto('/')
  for (const id of [FIRST, LAST]) {
    const { buffer } = await screenshot(page, 600, 400)
    const sent = await context.request.put(`/api/v1/admin/media/${id}`, {
      headers: { ...ORIGIN, 'Content-Type': 'application/octet-stream' },
      data: buffer,
    })
    expect(sent.status()).toBe(201)
  }
  for (const [id, slug, title] of [
    [POST, 'sample-by-lin', '示例文章'],
    [DRAFT, '', '示例草稿'],
  ]) {
    const made = await context.request.post('/api/v1/admin/posts', {
      headers: ORIGIN,
      data: {
        id,
        title,
        summary: '示例摘要',
        slug,
        bodyMarkdown: `示例正文。\n\n![示例图](/media/${hex(FIRST)}.png)`,
        tags: [],
        language: 'zh',
      },
    })
    expect(made.status()).toBe(201)
  }
  const submitted = await context.request.post(`/api/v1/admin/posts/${POST}/submit`, {
    headers: ORIGIN,
    data: { version: 1 },
  })
  expect(submitted.status()).toBe(200)
  await approve('示例文章')
}

/** The names in a ZIP of stored entries, each checked against its CRC; throws on anything else. */
function zipEntries(file: Buffer): string[] {
  const end = file.lastIndexOf(Buffer.from('PK\x05\x06', 'latin1'))
  if (end < 0 || end + 22 !== file.length) throw new Error('no end of central directory')
  const names: string[] = []
  let at = file.readUInt32LE(end + 16)
  for (let i = 0; i < file.readUInt16LE(end + 10); i++) {
    if (file.readUInt32LE(at) !== 0x02014b50) throw new Error('bad central directory')
    const size = file.readUInt32LE(at + 20)
    const nameLength = file.readUInt16LE(at + 28)
    const name = file.toString('utf8', at + 46, at + 46 + nameLength)
    const local = file.readUInt32LE(at + 42)
    const data = local + 30 + file.readUInt16LE(local + 26) + file.readUInt16LE(local + 28)
    if (crc32(file.subarray(data, data + size)) !== file.readUInt32LE(at + 16)) {
      throw new Error(`bad CRC: ${name}`)
    }
    names.push(name)
    at += 46 + nameLength + file.readUInt16LE(at + 30) + file.readUInt16LE(at + 32)
  }
  return names
}

const downloadButton = (page: Page) => page.getByRole('button', { name: '下载 ZIP' })
const leaveButton = (page: Page) => page.getByRole('button', { name: '退出写作' })
const agree = (page: Page) => page.getByRole('checkbox', { name: '我知道退出后不能撤销' })

const hasNoHorizontalScroll = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)

async function seriousViolations(page: Page): Promise<string[]> {
  const { violations } = await new AxeBuilder({ page }).analyze()
  return violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map((v) => v.id)
}

function clear(): void {
  clearPosts()
  clearWorkingCopies()
  clearMedia()
  clearAuthors()
  clearWriters()
}

// A writer on the list writes only while open writing is on (add-open-writing design D22).
test.beforeAll(() => openWriting(true))
test.beforeEach(clear)
test.afterAll(() => {
  openWriting(false)
  clear()
})

test('导出自己的内容__经站点代理下载到完整的 ZIP', async ({ context, page }) => {
  await seedContent(context, page)
  await page.goto('/write')
  await page.getByRole('link', { name: '导出或退出写作' }).click()
  await expect(page).toHaveURL('/write/data')

  const coming = page.waitForEvent('download')
  await downloadButton(page).click()
  const download = await coming

  expect(download.suggestedFilename()).toBe('my-blog-content.zip')
  expect(await download.failure()).toBeNull()
  expect(zipEntries(await readFile(await download.path())).sort()).toEqual(
    [
      `drafts/${DRAFT}.md`,
      `images/${hex(FIRST)}.png`,
      `images/${hex(LAST)}.png`,
      'posts/sample-by-lin.md',
      'profile.json',
    ].sort(),
  )
  await expect(page).toHaveURL('/write/data')
  await expect(page.getByText('已交给浏览器下载。没下成可以再点')).toBeVisible()
  await expect(downloadButton(page)).toBeEnabled()

  // 导出可续传: the site proxy passes on the size and the ranges. These are more requests than
  // the three exports of a day, so they also show that the same export is counted once.
  const file = await readFile(await download.path())
  const url = '/api/v1/admin/my-data/export'
  const asked = await context.request.head(url)
  expect(asked.status()).toBe(200)
  expect(asked.headers()['content-length']).toBe(String(file.length))
  expect(asked.headers()['accept-ranges']).toBe('bytes')
  const half = Math.floor(file.length / 2)
  const parts: Buffer[] = []
  for (const [first, last] of [
    [0, half - 1],
    [half, file.length - 1],
  ]) {
    const part = await context.request.get(url, { headers: { Range: `bytes=${first}-${last}` } })
    expect(part.status()).toBe(206)
    expect(part.headers()['content-range']).toBe(`bytes ${first}-${last}/${file.length}`)
    parts.push(await part.body())
  }
  expect(Buffer.concat(parts).equals(file)).toBe(true)
  const again = await context.request.get(url)
  expect(again.status()).toBe(200)
  expect((await again.body()).equals(file)).toBe(true)
})

test('导出自己的内容__中途失败时得到的文件打不开', async ({ context, page }) => {
  // With the size and a version given, the browser may try to go on a few times before it gives
  // up; each try breaks at the same image.
  test.slow()
  await seedContent(context, page)
  // The first image is what is looked at before the answer starts; this one fails after it.
  loseImageObject(LAST)
  await page.goto('/write/data')

  const coming = page.waitForEvent('download')
  await downloadButton(page).click()
  const download = await coming
  // the site proxy passes the broken connection on: the browser does not call the file complete
  expect(await download.failure()).toBe('canceled')
})

test('导出或退出写作__页面不许被嵌入', async ({ request }) => {
  const response = await request.get('/write/data')
  expect(response.headers()['content-security-policy']).toBe("frame-ancestors 'none'")
})

test('退出写作__保留已发布文章后署名改变，本机备份保留', async ({ context, page }) => {
  await seedContent(context, page)
  await page.goto('/posts/sample-by-lin/')
  await expect(page.locator('article header')).toContainText('林一')

  await page.setViewportSize({ width: 320, height: 640 })
  await page.goto('/write/data')
  await page.evaluate((key) => localStorage.setItem(key, '{"title":"示例备份"}'), BACKUP)
  await expect(leaveButton(page)).toBeDisabled()
  await expect(page.getByRole('radio', { name: '删除全部内容' })).toBeChecked()
  expect(await hasNoHorizontalScroll(page)).toBe(true)
  expect(await seriousViolations(page)).toEqual([])
  for (const control of [downloadButton(page), leaveButton(page)]) {
    await expectTapTarget(page, control)
  }

  await page.getByText('保留已发布文章，署名改为已注销的作者').click()
  await agree(page).check()
  await leaveButton(page).click()

  await expect(page.getByRole('heading', { level: 2, name: '已退出写作' })).toBeVisible()
  expect(await hasNoHorizontalScroll(page)).toBe(true)
  expect(await page.evaluate((key) => localStorage.getItem(key), BACKUP)).not.toBeNull()
  await page.goto('/posts/sample-by-lin/')
  const header = page.locator('article header')
  await expect(header).toContainText('已注销的作者')
  await expect(header).not.toContainText('林一')
  await expect(header.getByRole('link', { name: '已注销的作者' })).toHaveCount(0)
  expect((await page.goto('/authors/linyi/'))?.status()).toBe(404)
})

test('退出页写清楚后果__被停写的人看到会留下什么，仍能退出', async ({ context, page }) => {
  seedWriter(WRITER)
  stopWriter(WRITER)
  await signIn(context, 'stranger')
  await page.goto('/write/data')

  await expect(page.getByText('你的写作已被站长停掉，退出后也不能重新开始。')).toContainText(
    '我们会留下你的账号编号和停写时间',
  )
  await agree(page).check()
  await leaveButton(page).click()
  await expect(page.getByRole('heading', { level: 2, name: '已退出写作' })).toBeVisible()
})

const UNAFFECTED = {
  zh: '你的点赞、收藏、关注和昵称不受影响，可以在「我的」页面导出或删除。别人对你的关注会删除。',
  en: 'Your likes, favorites, follows and nickname aren’t affected; you can export or delete them on “My page”. Other people’s follows of you will be deleted.',
}

// With SCREENSHOTS=1 it also takes the pictures the owner reviews.
for (const [state, zh, en] of [
  ['open', '要重新点「开始写作」才能再写', 'you need to choose “Start writing” again'],
  ['closed', '写作现在暂时关闭', 'Writing is paused for now'],
  ['stopped', '你的写作已被站长停掉', 'The site owner has stopped your writing'],
] as const) {
  test(`退出页写清楚后果__中英文与两种宽度 — ${state}`, async ({ context, page }) => {
    // Switching open writing recreates the api container, twice.
    if (state === 'closed') test.setTimeout(180_000)
    seedWriter(WRITER)
    if (state === 'stopped') stopWriter(WRITER)
    try {
      if (state === 'closed') openWriting(false)
      await signIn(context, 'stranger')
      await page.goto('/write/data')
      for (const [lang, intro, myPage, unaffected] of [
        ['zh', zh, '我的', UNAFFECTED.zh],
        ['en', en, 'My page', UNAFFECTED.en],
      ] as const) {
        if (lang === 'en') await page.getByRole('button', { name: 'English' }).first().click()
        for (const width of [320, 390, 1280]) {
          await page.setViewportSize({ width, height: 844 })
          await expect(page.getByText(intro)).toBeVisible()
          const link = page.locator('main').getByRole('link', { name: myPage, exact: true })
          await expect(link).toHaveAttribute('href', '/me')
          // part of its sentence, not a line of its own
          await expect(link).toHaveCSS('display', 'inline')
          // the stack has following switched on
          await expect(link.locator('..')).toHaveText(unaffected)
          expect(await hasNoHorizontalScroll(page), `${lang} ${width}`).toBe(true)
          if (process.env['SCREENSHOTS']) {
            const path = `../../.superpowers/shots/leave-${state}-${lang}-${width}.png`
            await page.screenshot({ path, fullPage: true })
          }
        }
      }
    } finally {
      await resetFakeAuth() // it keeps the language chosen here for the account
      if (state === 'closed') openWriting(true)
    }
  })
}

test('退出写作__进行中的按钮看起来不可用', async ({ context, page }) => {
  seedWriter(WRITER)
  await signIn(context, 'stranger')
  // never answered: the button stays in its sending state
  await page.route('**/api/v1/admin/my-data/leave', () => {})
  await page.goto('/write/data')
  const look = (name: string) =>
    page.getByRole('button', { name }).evaluate((element) => {
      const { color, borderTopColor, cursor } = getComputedStyle(element)
      return { color, borderTopColor, cursor }
    })
  const unavailable = await look('退出写作')

  await agree(page).check()
  await leaveButton(page).click()

  await expect.poll(() => look('正在退出…')).toEqual(unavailable)
})

for (const scheme of ['light', 'dark'] as const) {
  test(`导出或退出写作__无障碍与 320px 英文 — ${scheme}`, async ({ browser }) => {
    const context = await browser.newContext({
      locale: 'en-US',
      colorScheme: scheme,
      viewport: { width: 320, height: 640 },
    })
    seedWriter(WRITER)
    await signIn(context, 'stranger')
    const page = await context.newPage()
    await page.goto('/write/data')

    await expect(page.getByRole('button', { name: 'Stop writing here' })).toBeDisabled()
    expect(await hasNoHorizontalScroll(page)).toBe(true)
    expect(await seriousViolations(page)).toEqual([])
    await context.close()
  })
}
