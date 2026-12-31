/**
 * The writing pages in two languages (site-language): changing it leaves the manuscript alone, the
 * server answers in it at once, and the English pages fit a narrow screen.
 */
import AxeBuilder from '@axe-core/playwright'
import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { get } from 'node:http'
import { resetFakeAuth, setAccount, signIn } from './auth'
import { screenshot } from './image-samples'
import { clearMedia, clearPosts, clearWorkingCopies, seedPosts, seedWorkingCopies } from './seed'
import { boxOf, expectTapTarget } from './tap'

const AUTH = 'http://localhost:5175'
const ASK = `${AUTH}/api/auth/signed-in`
const POSTS = '/api/v1/admin/posts'
const UPLOADS = '**/api/v1/admin/media/*'
const SCHEMES = ['light', 'dark'] as const

const english = (page: Page) =>
  page.getByRole('banner').getByRole('button', { name: 'English', exact: true })
const textbox = (page: Page, name: string) => page.getByRole('textbox', { name, exact: true })
const body = (page: Page) => textbox(page, '正文（Markdown）')
const englishBody = (page: Page) => textbox(page, 'Body (Markdown)')
const status = (page: Page) => page.locator('main').getByRole('status')
const button = (page: Page, name: string) =>
  page.locator('main').getByRole('button', { name, exact: true })
const dialog = (page: Page) => page.getByRole('dialog')
const answer = (page: Page, name: string) => dialog(page).getByRole('button', { name, exact: true })
const picker = (page: Page) => page.locator('input[type="file"]')
const html = (page: Page) => page.locator('html')

/** Writes and saves a post in the Chinese interface. */
async function write(page: Page, text: string) {
  await page.goto('/write/edit', { waitUntil: 'networkidle' })
  await textbox(page, '标题').fill('示例标题')
  await textbox(page, '摘要').fill('示例摘要')
  await textbox(page, '地址').fill('example-post')
  await body(page).fill(text)
  await button(page, '保存草稿').click()
  await expect(status(page)).toContainText('已保存')
}

const savedBody = (page: Page) =>
  page.evaluate(
    async (url) => ((await (await fetch(url)).json()) as { bodyMarkdown: string }).bodyMarkdown,
    `${POSTS}/${new URL(page.url()).searchParams.get('id')}`,
  )

/** Keeps the login service's answer back until the returned function is called. */
async function holdAnswer(context: BrowserContext) {
  let release = () => {}
  const held = new Promise<void>((resolve) => (release = resolve))
  await context.route(ASK, async (route) => {
    await held
    await route.continue()
  })
  return release
}

/** The requests that would mean the page was loaded or the post read again. */
function reloads(page: Page) {
  const seen: string[] = []
  page.on('request', (request) => {
    const { pathname } = new URL(request.url())
    const read = request.method() === 'GET' && pathname.startsWith(`${POSTS}/`)
    if (request.resourceType() === 'document' || read) seen.push(`${request.method()} ${pathname}`)
  })
  return seen
}

const selection = (page: Page) =>
  page.evaluate(() => {
    const at = document.activeElement as HTMLTextAreaElement
    return [at.selectionStart, at.selectionEnd]
  })

test.beforeEach(async ({ context }) => {
  await resetFakeAuth()
  clearPosts()
  clearWorkingCopies()
  clearMedia()
  await signIn(context, 'author')
})

test.afterAll(async () => {
  await resetFakeAuth()
  clearPosts()
  clearWorkingCopies()
  clearMedia()
})

test('切换语言不影响稿子 / 写到一半切换', async ({ page }) => {
  await write(page, '开头结尾')
  const requested = reloads(page)
  await body(page).focus()
  await body(page).evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(2, 2))
  await page.keyboard.insertText('中间打的字')
  await body(page).evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(2, 5))

  await english(page).click()
  await expect(html(page)).toHaveAttribute('lang', 'en')

  await expect(englishBody(page)).toBeFocused()
  await expect(englishBody(page)).toHaveValue('开头中间打的字结尾')
  expect(await selection(page)).toEqual([2, 5])
  await page.keyboard.press('ControlOrMeta+z')
  await expect(englishBody(page)).toHaveValue('开头结尾')
  expect(requested).toEqual([])
})

test('切换语言不影响稿子 / 自动保存时机不变', async ({ page }) => {
  await page.clock.install()
  await write(page, '原样')
  const sent: unknown[] = []
  page.on('request', (request) => {
    if (request.method() === 'PUT') sent.push(request.postDataJSON())
  })
  // The page's clock stands still from here and is moved by hand.
  await page.clock.pauseAt(Date.now() + 60_000)
  await body(page).focus()
  await page.keyboard.press('End')
  await page.keyboard.insertText('又一句')

  await page.clock.runFor(1000)
  await english(page).click()
  await expect(html(page)).toHaveAttribute('lang', 'en')
  await page.clock.runFor(1999)
  expect(sent).toEqual([])
  await page.clock.runFor(1)
  await expect.poll(() => sent.length).toBe(1)
  await page.clock.runFor(5000)
  await expect(status(page)).toContainText('Saved')

  expect(sent).toEqual([expect.objectContaining({ bodyMarkdown: '原样又一句' })])
})

test('切换语言不影响稿子 / 图片上传中切换', async ({ page, context }) => {
  await setAccount({ language: 'en' })
  const release = await holdAnswer(context)
  const uploads: string[] = []
  let finish = () => {}
  const held = new Promise<void>((resolve) => (finish = resolve))
  await page.route(UPLOADS, async (route) => {
    uploads.push(route.request().url())
    if (uploads.length === 2) await held
    await route.continue()
  })
  await page.goto('/write/edit')
  await body(page).fill('甲')
  const file = await screenshot(page, 600, 400)
  await picker(page).setInputFiles([file, file, file])
  const items = page.locator('main').getByRole('listitem')
  await expect(items).toContainText(['已传好', '上传中', '等待上传'])

  release()

  await expect(html(page)).toHaveAttribute('lang', 'en')
  await expect(items).toContainText(['Uploaded', 'Uploading…', 'Waiting to upload'])
  finish()
  await expect(items).toContainText(['Uploaded', 'Uploaded', 'Uploaded'])
  expect(uploads).toHaveLength(3)
  expect(new Set(uploads).size).toBe(3)
})

test('切换语言不影响稿子 / 组字中切换', async ({ page, context }) => {
  await write(page, '正文')
  const cdp = await context.newCDPSession(page)
  await textbox(page, '标题').focus()
  await page.keyboard.press('End')
  await cdp.send('Input.imeSetComposition', { text: 'shili', selectionStart: 5, selectionEnd: 5 })
  await expect(textbox(page, '标题')).toHaveValue('示例标题shili')

  await english(page).click()
  await expect(html(page)).toHaveAttribute('lang', 'en')
  await cdp.send('Input.insertText', { text: '示例' })

  await expect(textbox(page, 'Title')).toHaveValue('示例标题示例')
  await expect(textbox(page, 'Title')).toBeFocused()
})

test('切换语言不影响稿子 / 确认框开着时账号答复到达', async ({ page, context, browser }) => {
  await write(page, '打开确认框时的正文')
  await setAccount({ language: 'en' })
  const release = await holdAnswer(context)
  await page.reload()
  await expect(body(page)).toHaveValue('打开确认框时的正文')
  await button(page, '发布').click()
  await expect(dialog(page)).toContainText('发布这篇文章？')

  release()

  await expect(dialog(page)).toContainText('Publish this post?')
  await answer(page, 'Publish').click()
  await expect(page.getByRole('link', { name: 'View post' })).toBeVisible()
  const reader = await browser.newContext()
  const article = await reader.newPage()
  await article.goto('/posts/example-post/')
  await expect(article.locator('[data-post-body]')).toHaveText('打开确认框时的正文')
  await reader.close()
})

test('切换语言不影响稿子 / 冲突与恢复提示：冲突面板', async ({ page, browser }) => {
  await write(page, '原样')
  const other = await browser.newContext()
  await signIn(other, 'author')
  const computer = await other.newPage()
  await computer.goto(page.url())
  await expect(body(computer)).toHaveValue('原样')
  await body(computer).fill('电脑上写的')
  await button(computer, '保存草稿').click()
  await expect(status(computer)).toContainText('已保存')
  await other.close()
  await body(page).fill('手机上写的')
  await expect(button(page, '用本机内容覆盖')).toBeVisible()
  const requested = reloads(page)

  await english(page).click()

  await expect(button(page, 'Use the other version')).toBeVisible()
  await expect(textbox(page, 'Body Other version')).toHaveValue('电脑上写的')
  await expect(textbox(page, 'Body Mine')).toHaveValue('手机上写的')
  await expect(englishBody(page)).toHaveValue('手机上写的')
  expect(requested).toEqual([])
  await button(page, 'Overwrite with mine').click()
  await expect.poll(() => savedBody(page)).toBe('手机上写的')
})

test('切换语言不影响稿子 / 冲突与恢复提示：恢复本机内容', async ({ page }) => {
  await write(page, '服务器上的')
  const id = new URL(page.url()).searchParams.get('id')!
  const address = page.url()
  await page.goto('/write')
  await page.evaluate(
    (key) =>
      localStorage.setItem(
        key,
        JSON.stringify({
          title: '示例标题',
          summary: '示例摘要',
          slug: 'example-post',
          bodyMarkdown: '本机没保存的',
          baseVersion: 1,
          changedAt: '2026-12-28T04:00:00Z',
        }),
      ),
    `cx-write:backup:${id}:another-page`,
  )
  await page.goto(address, { waitUntil: 'networkidle' })
  await expect(button(page, '恢复')).toBeVisible()
  const requested = reloads(page)

  await english(page).click()

  await expect(page.locator('main')).toContainText('There’s unsaved work on this device')
  await expect(button(page, 'Discard')).toBeVisible()
  await expect(englishBody(page)).toHaveValue('服务器上的')
  expect(requested).toEqual([])
  await button(page, 'Restore').click()
  await expect(englishBody(page)).toHaveValue('本机没保存的')
})

test.describe('浏览器语言为 en-US', () => {
  test.use({ locale: 'en-US' })

  test('写作页面的界面语言 / 选了英文后进写作页', async ({ page, context, baseURL }) => {
    // The click made on the home page, in a browser whose own language is English.
    await context.addCookies([{ name: 'blog_lang', value: 'en', url: baseURL! }])
    for (const [path, title] of [
      ['/write', 'Write'],
      ['/write/edit', 'Edit post'],
      ['/write/images', 'Images'],
    ] as const) {
      await page.goto(path, { waitUntil: 'networkidle' })
      await expect(html(page), path).toHaveAttribute('lang', 'en')
      await expect(page).toHaveTitle(title)
      await expect(page.getByRole('navigation', { name: 'Main', exact: true })).toBeVisible()
      await expect(
        page.getByRole('banner').getByRole('button', { name: '中文', exact: true }),
      ).toBeVisible()
      await expect(page.getByRole('contentinfo').getByRole('link')).toHaveText([
        'Terms of Service',
        'Privacy Policy',
        'Subscribe',
      ])
    }
    const recorded = (await context.cookies()).find(({ name }) => name === 'blog_lang')
    expect(recorded?.value).toBe('en')

    await page.getByRole('navigation').getByRole('link', { name: 'Blog', exact: true }).click()
    await expect(page).toHaveURL('/')
    await expect(page.getByRole('heading', { level: 2, name: 'Latest posts' })).toBeVisible()
  })
})

test('写作页面的界面语言 / 在写作页点按钮记到账号', async ({ page, context }) => {
  await setAccount({ language: 'zh' })
  await page.goto('/write', { waitUntil: 'networkidle' })

  await english(page).click()
  await expect
    .poll(async () => (await context.cookies()).find(({ name }) => name === 'blog_lang')?.value)
    .toBe('en.account')

  const response = await context.request.get(ASK)
  expect(((await response.json()) as { language: unknown }).language).toBe('en')
  await page.goto('/')
  await expect(page.getByRole('heading', { level: 2, name: 'Latest posts' })).toBeVisible()
})

test('写作页面的界面语言 / 没点过按浏览器语言', async ({ page, context }) => {
  await page.goto('/write', { waitUntil: 'networkidle' })

  await expect(html(page)).toHaveAttribute('lang', 'zh-CN')
  await expect(page.getByRole('heading', { level: 1, name: '写作' })).toBeVisible()
  await expect(english(page)).toBeVisible()
  expect((await context.cookies()).map(({ name }) => name)).not.toContain('blog_lang')
})

/** node:http adds no header of its own; the browser and `fetch` both send Accept-Language. */
const read = (baseURL: string, path: string, headers: Record<string, string>) =>
  new Promise<string>((resolve, reject) => {
    get(new URL(path, baseURL), { headers }, (response) => {
      let page = ''
      response.setEncoding('utf8')
      response.on('data', (chunk: string) => (page += chunk))
      response.on('end', () => resolve(page))
    }).on('error', reject)
  })

/** What the response says to a reader, without its scripts and markup. */
const words = (page: string) =>
  page
    .replace(/<script\b[\s\S]*?<\/script>/g, '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')

test('写作页面的首屏 / 返回的页面已是英文', async ({ baseURL }) => {
  const page = await read(baseURL!, '/write', { 'Accept-Language': 'en-US' })

  expect(page).toContain('<html lang="en"')
  expect(page).toMatch(/<h1[^>]*>Write<\/h1>/)
  expect(page).not.toContain('写作')
  expect(page).not.toContain('正在读取')
})

test('写作页面的首屏 / 带不带登录 Cookie 一样', async ({ context, baseURL }) => {
  seedPosts([{ slug: 'draft', title: '示例草稿', status: 'draft' }])
  seedWorkingCopies()
  const access = (await context.cookies()).find(({ name }) => name === 'cx_access')!
  for (const language of ['zh-CN', 'en-US']) {
    const headers = { 'Accept-Language': language }
    const signedOut = await read(baseURL!, '/write', headers)
    const signedIn = await read(baseURL!, '/write', {
      ...headers,
      Cookie: `cx_access=${access.value}`,
    })

    expect(words(signedIn), language).toBe(words(signedOut))
    expect(signedOut + signedIn, language).not.toContain('示例草稿')
  }
})

/**
 * Nothing reaches past the window, no label past its button, no word of a label is broken
 * across two lines, and no two neighbours overlap. An address in a hint may break anywhere.
 */
async function expectFits(page: Page, screen: string) {
  const found = await page.evaluate(() => {
    const { scrollWidth, clientWidth } = document.documentElement
    const controls = [...document.querySelectorAll<HTMLElement>('main :is(a, button)')].filter(
      (each) => each.checkVisibility(),
    )
    const boxes = controls.map((each) => ({ each, box: each.getBoundingClientRect() }))
    const name = (each: HTMLElement) => each.innerText || each.getAttribute('aria-label')
    function brokenWords(control: HTMLElement) {
      const walker = document.createTreeWalker(control, NodeFilter.SHOW_TEXT)
      const broken: string[] = []
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        for (const word of node.textContent!.matchAll(/[A-Za-z]+/g)) {
          const range = document.createRange()
          range.setStart(node, word.index)
          range.setEnd(node, word.index + word[0].length)
          const lines = new Set([...range.getClientRects()].map(({ top }) => Math.round(top)))
          if (lines.size > 1) broken.push(word[0])
        }
      }
      return broken
    }
    return {
      split: controls.flatMap((each) => brokenWords(each).map((word) => `${name(each)}：${word}`)),
      sideways: scrollWidth - clientWidth,
      outside: boxes
        .filter(
          ({ each, box }) =>
            box.left < 0 || box.right > clientWidth || each.scrollWidth > each.clientWidth + 1,
        )
        .map(({ each, box }) => `${name(each)} ${box.left}–${box.right}`),
      overlapping: boxes.flatMap(({ each, box }, i) =>
        boxes
          .slice(i + 1)
          .filter(
            (other) =>
              other.each.parentElement === each.parentElement &&
              box.left < other.box.right &&
              other.box.left < box.right &&
              box.top < other.box.bottom &&
              other.box.top < box.bottom,
          )
          .map((other) => `${name(each)} / ${name(other.each)}`),
      ),
    }
  })
  expect.soft(found.sideways, `${screen}：横向滚动`).toBeLessThanOrEqual(0)
  expect.soft(found.outside, `${screen}：按钮超出屏幕或文字超出按钮`).toEqual([])
  expect.soft(found.overlapping, `${screen}：按钮重叠`).toEqual([])
  expect.soft(found.split, `${screen}：单词从中间断开`).toEqual([])
}

async function expectAccessible(page: Page, screen: string) {
  for (const colorScheme of SCHEMES) {
    await page.emulateMedia({ colorScheme })
    const { violations } = await new AxeBuilder({ page }).analyze()
    expect
      .soft(
        violations
          .filter(({ impact }) => impact === 'serious' || impact === 'critical')
          .map(({ id, nodes }) => [id, ...nodes.map(({ target }) => target.join(' '))]),
        `${screen}，${colorScheme}`,
      )
      .toEqual([])
  }
}

test.describe('写作页面英文界面的窄屏', () => {
  test.use({ locale: 'en-US', viewport: { width: 320, height: 640 } })

  /** A post with one image on the server and one that did not get there. */
  async function withImages(page: Page) {
    await page.goto('/write/edit', { waitUntil: 'networkidle' })
    await textbox(page, 'Title').fill('示例标题')
    await textbox(page, 'Summary').fill('示例摘要')
    await textbox(page, 'Address').fill('example-post')
    await englishBody(page).fill('正文')
    const file = await screenshot(page, 600, 400)
    await picker(page).setInputFiles(file)
    await expect(page.locator('main')).toContainText('Uploaded')
    await page.route(UPLOADS, (route) => route.abort('internetdisconnected'))
    await picker(page).setInputFiles(file)
    await expect(page.locator('main')).toContainText('Not uploaded: No connection')
    await expect(status(page)).toContainText('Saved')
  }

  /** Added to every document, so that it holds after going to another page too. */
  const rootFontSize = (page: Page, fontSize: string) =>
    page.addInitScript((size) => {
      document.addEventListener('DOMContentLoaded', () => {
        const style = document.createElement('style')
        style.textContent = `html { font-size: ${size} !important; }`
        document.head.append(style)
      })
    }, fontSize)

  // The words are as the owner approved them, so the grey line in the box has to make room.
  test('写作页面英文界面的窄屏 / 图片描述框的提示放得下', async ({ page }) => {
    await withImages(page)
    for (const width of [390, 375]) {
      await page.setViewportSize({ width, height: 800 })
      const box = page.getByPlaceholder('Optional. You’ll be reminded before publishing').first()
      const { text, room, typed } = await box.evaluate((input: HTMLInputElement) => {
        const hint = getComputedStyle(input, '::placeholder')
        const { paddingLeft, paddingRight, fontSize } = getComputedStyle(input)
        const context = document.createElement('canvas').getContext('2d')!
        context.font = `${hint.fontWeight} ${hint.fontSize} ${hint.fontFamily}`
        return {
          text: context.measureText(input.placeholder).width,
          room: input.clientWidth - parseFloat(paddingLeft) - parseFloat(paddingRight),
          typed: parseFloat(fontSize),
        }
      })
      // Room to spare: fonts on Linux run wider than these.
      expect.soft(text, `宽 ${width}：提示文字`).toBeLessThanOrEqual(room * 0.92)
      // An iPhone zooms in on anything smaller when it gets the focus.
      expect(typed).toBeGreaterThanOrEqual(16)
    }
  })

  for (const fontSize of ['16px', '32px']) {
    // Where the longest labels are: what went wrong or is left over, and who may not write.
    test(`写作页面英文界面的窄屏 / 出错、找回与没有权限时，根字号 ${fontSize}`, async ({
      page,
      context,
      browser,
    }) => {
      await rootFontSize(page, fontSize)

      async function check(screen: string) {
        await expect(html(page)).toHaveCSS('font-size', fontSize)
        await expectFits(page, screen)
        await expectAccessible(page, screen)
      }

      await context.clearCookies()
      await signIn(context, 'no-mfa')
      await page.goto('/write', { waitUntil: 'networkidle' })
      await expect(page.locator('main')).toContainText('Two-step verification required')
      await check('需要两步验证')

      await signIn(context, 'author')
      await page.goto('/write/edit', { waitUntil: 'networkidle' })
      await englishBody(page).fill('原样')
      await button(page, 'Save draft').click()
      await expect(status(page)).toContainText('Saved')
      const address = page.url()
      const id = new URL(address).searchParams.get('id')!

      const other = await browser.newContext({ locale: 'en-US' })
      await signIn(other, 'author')
      const computer = await other.newPage()
      await computer.goto(address)
      await expect(englishBody(computer)).toHaveValue('原样')
      await englishBody(computer).fill('电脑上写的')
      await button(computer, 'Save draft').click()
      await expect(status(computer)).toContainText('Saved')
      await other.close()
      await englishBody(page).fill('手机上写的')
      await expect(button(page, 'Overwrite with mine')).toBeVisible()
      await check('冲突')
      await button(page, 'Overwrite with mine').click()
      await expect.poll(() => savedBody(page)).toBe('手机上写的')

      await page.goto('/write', { waitUntil: 'networkidle' })
      await page.evaluate(
        (key) =>
          localStorage.setItem(
            key,
            JSON.stringify({
              title: '示例标题',
              summary: '',
              slug: '',
              bodyMarkdown: '本机没保存的',
              baseVersion: 1,
              changedAt: '2026-12-28T04:00:00Z',
            }),
          ),
        `cx-write:backup:${id}:another-page`,
      )
      await page.reload({ waitUntil: 'networkidle' })
      await expect(page.locator('main')).toContainText('Unsaved work on this device')
      await check('列表里有本机内容')
      await page.goto(address, { waitUntil: 'networkidle' })
      await expect(button(page, 'Restore')).toBeVisible()
      await check('恢复或丢弃')
      await button(page, 'Discard').click()
      await check('丢弃本机内容确认框')
      await answer(page, 'Discard').click()
      await expect(textbox(page, 'Title')).toBeEditable()

      const deleted = await page.evaluate(async (url) => {
        const { version } = (await (await fetch(url)).json()) as { version: number }
        const response = await fetch(`${url}/delete`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ version }),
        })
        return response.status
      }, `${POSTS}/${id}`)
      expect(deleted).toBe(204)
      await englishBody(page).fill('删掉之后写的')
      await button(page, 'Save draft').click()
      await expect(button(page, 'Save as a new draft')).toBeVisible()
      await check('草稿已被删除')
    })

    test(`写作页面英文界面的窄屏 / 320px 各页面，根字号 ${fontSize}`, async ({ page }) => {
      await rootFontSize(page, fontSize)
      seedPosts([
        { slug: 'live', title: '示例：已发布', publishedAt: '2026-01-01T00:00:00Z' },
        { slug: 'draft', title: '示例：草稿', status: 'draft' },
      ])
      seedWorkingCopies()

      async function check(screen: string) {
        await expect(html(page)).toHaveCSS('font-size', fontSize)
        await expectFits(page, screen)
        await expectAccessible(page, screen)
      }

      await page.goto('/write', { waitUntil: 'networkidle' })
      await expect(page.locator('main').getByRole('listitem')).toHaveCount(2)
      await check('列表')

      await withImages(page)
      await check('编辑页')
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
      const bar = await boxOf(page.locator('[data-dock]'))
      for (const link of await page.getByRole('contentinfo').getByRole('link').all()) {
        const box = await boxOf(link)
        expect.soft(box.y + box.height, '页脚链接在固定栏上方').toBeLessThanOrEqual(bar.y)
        await expectTapTarget(page, link)
      }

      await button(page, 'Publish').click()
      await expect(dialog(page)).toContainText('Publish this post?')
      await check('发布确认框')
      await answer(page, 'Cancel').click()
      await button(page, 'Delete draft').click()
      await check('删除草稿确认框')
      await answer(page, 'Cancel').click()

      await page.goto('/write', { waitUntil: 'networkidle' })
      await page
        .getByRole('listitem')
        .filter({ hasText: '示例：已发布' })
        .getByRole('link', { name: 'Edit', exact: true })
        .click()
      await englishBody(page).fill('改过的正文')
      await expect(status(page)).toContainText('Changes saved')
      await expect(button(page, 'Save changes')).toBeVisible()
      await check('发布后改过正文')
      await button(page, 'Update').click()
      await check('更新确认框')
      await answer(page, 'Cancel').click()
      await button(page, 'Unpublish').click()
      await check('下线确认框')
      await answer(page, 'Cancel').click()
      await button(page, 'Discard changes').click()
      await check('放弃修改确认框')
      await answer(page, 'Cancel').click()

      await page.goto('/write/images', { waitUntil: 'networkidle' })
      await expect(page.locator('main')).toContainText('Used in:')
      await check('图片页')
      await button(page, 'Delete').click()
      await expect(dialog(page)).toContainText('Delete this image?')
      await check('删除图片确认框')
    })
  }
})
