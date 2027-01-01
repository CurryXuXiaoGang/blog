/**
 * Putting images into a post, through the real API into the local stand-in for S3, up to what a
 * reader sees (post-authoring).
 */
import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { signIn } from './auth'
import { stubExternalSites } from './external'
import { screenshot } from './image-samples'
import { clearMedia, clearPosts, clearWorkingCopies } from './seed'

const POSTS = '/api/v1/admin/posts'
const UPLOADS = '**/api/v1/admin/media/*'

const field = (page: Page, name: string) => page.getByRole('textbox', { name })
const body = (page: Page) => field(page, '正文（Markdown）')
const status = (page: Page) => page.locator('main').getByRole('status')
const button = (page: Page, name: string) =>
  page.locator('main').getByRole('button', { name, exact: true })
const images = (page: Page) => page.getByRole('list', { name: '插入的图片' })
const picker = (page: Page) => page.locator('input[type="file"]')

/** Reads through the page, so that the browser adds the login cookie. */
const read = (page: Page, url: string) =>
  page.evaluate(async (from) => (await (await fetch(from)).json()) as unknown, url)
const savedBody = async (page: Page) => {
  const id = new URL(page.url()).searchParams.get('id')
  return ((await read(page, `${POSTS}/${id}`)) as { bodyMarkdown: string }).bodyMarkdown
}
const total = async (page: Page) =>
  ((await read(page, '/api/v1/admin/media')) as { total: number }).total

const sample = (page: Page) => screenshot(page, 600, 400)
const asksBeforeLeaving = (page: Page) =>
  page.evaluate(() => {
    const event = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(event)
    return event.defaultPrevented
  })

test.beforeEach(async ({ context }) => {
  clearPosts()
  clearWorkingCopies()
  clearMedia()
  await signIn(context, 'author')
})

test.afterAll(() => {
  clearPosts()
  clearWorkingCopies()
  clearMedia()
})

test('多选两张后继续打字，填描述，发布后读者看得到', async ({ page, browser }) => {
  await page.goto('/write/edit')
  await field(page, '标题').fill('示例')
  await field(page, '摘要').fill('一句话')
  await field(page, '地址').fill('with-images')
  await body(page).fill('甲')
  const file = await sample(page)

  await picker(page).setInputFiles([file, file])
  await expect(body(page)).toHaveValue(/!\[\]\(\/media\/[\s\S]*!\[\]\(\/media\//)
  await body(page).pressSequentially('乙')
  await expect(images(page).getByText('已传好')).toHaveCount(2)

  await expect(body(page)).toHaveValue(
    /^甲\n\n!\[\]\(\/media\/[0-9a-f]{32}-600x400\.png\)\n\n!\[\]\(\/media\/[0-9a-f]{32}-600x400\.png\)\n\n乙$/,
  )
  await expect(status(page)).toContainText('已保存')
  expect(await savedBody(page)).toBe(await body(page).inputValue())
  expect(await total(page)).toBe(2)
  expect(await asksBeforeLeaving(page)).toBe(false)

  await button(page, '发布').click()
  await expect(page.getByRole('dialog')).toContainText('有 2 张图片没写描述')
  await page.getByRole('dialog').getByRole('button', { name: '先不发布' }).click()
  const first = images(page).getByRole('textbox').first()
  await first.fill('示例树林')
  await expect(body(page)).toHaveValue(/!\[示例树林\]/)
  await button(page, '发布').click()
  await expect(page.getByRole('dialog')).toContainText('有 1 张图片没写描述')
  await page.getByRole('dialog').getByRole('button', { name: '发布', exact: true }).click()
  await expect(page.getByRole('link', { name: '查看文章' })).toBeVisible()

  const reader = await browser.newContext()
  const article = await reader.newPage()
  await article.goto('/posts/with-images/')
  const shown = article.locator('article img')
  await expect(shown).toHaveCount(2)
  await expect(shown.first()).toHaveAttribute('alt', '示例树林')
  for (const image of await shown.all()) {
    await image.scrollIntoViewIfNeeded()
    await expect.poll(() => image.evaluate((each: HTMLImageElement) => each.naturalWidth)).toBe(600)
  }
  await reader.close()
})

test('断网失败后离开有提示，重试后图片总数为 1', async ({ page }) => {
  await page.goto('/write/edit')
  await body(page).fill('甲')
  await page.route(UPLOADS, (route) => route.abort('internetdisconnected'))

  await picker(page).setInputFiles(await sample(page))

  await expect(images(page)).toContainText('没传上去：网络断了。正文和图片都还在。')
  await expect(body(page)).toHaveValue(/^甲\n\n!\[\]\(\/media\//)
  await expect(status(page)).toContainText('已保存')
  expect(await asksBeforeLeaving(page)).toBe(true)

  await page.unroute(UPLOADS)
  await images(page).getByRole('button', { name: '重试' }).click()

  await expect(images(page)).toContainText('已传好')
  expect(await total(page)).toBe(1)
  expect(await asksBeforeLeaving(page)).toBe(false)
})

/** An image still on its way, in a post that is otherwise saved: only the image holds the author. */
async function holdAnUpload(page: Page) {
  await page.goto('/write/edit')
  await body(page).fill('甲')
  // Never answered, so the upload is under way for as long as the test lasts.
  await page.route(UPLOADS, () => {})
  await picker(page).setInputFiles(await sample(page))
  await expect(images(page)).toContainText('上传中')
  await expect.poll(() => savedBody(page)).toContain('/media/')
  await expect(status(page)).toContainText('已保存')
  return page.url()
}

/** Cancels every question, and records the kind of each. */
function refuseToLeave(page: Page) {
  const asked: string[] = []
  page.on('dialog', (dialog) => {
    asked.push(dialog.type())
    return dialog.dismiss()
  })
  return asked
}

const mainNav = (page: Page) => page.getByRole('navigation', { name: '主导航' })
const siteName = (page: Page) => page.getByRole('banner').getByRole('link', { name: 'curryxu' })

test('图片没传完时点导航栏的每个入口都先问 — 电脑', async ({ page, context }) => {
  await stubExternalSites(context)
  await page.setViewportSize({ width: 1280, height: 800 })
  const asked = refuseToLeave(page)
  const address = await holdAnUpload(page)
  const downloadLink = mainNav(page).getByRole('link', { name: /我的秘书.*AI 秘书/ })
  const entries = [
    siteName(page),
    mainNav(page).getByRole('link', { name: '博客' }),
    mainNav(page).getByRole('link', { name: '我的秘书', exact: true }),
    mainNav(page).getByRole('link', { name: '每日 AI 新闻' }),
    mainNav(page).getByRole('link', { name: '账号' }),
    downloadLink,
  ]

  for (const [index, entry] of entries.entries()) {
    if (entry === downloadLink) await mainNav(page).getByRole('button', { name: '下载' }).click()
    await entry.click()

    expect(asked, `第 ${index + 1} 个入口`).toEqual(Array(index + 1).fill('confirm'))
    await expect(page).toHaveURL(address)
    await expect(images(page)).toContainText('上传中')
  }
})

test('图片没传完时点导航栏的每个入口都先问 — 手机菜单', async ({ page, context }) => {
  await stubExternalSites(context)
  await page.setViewportSize({ width: 390, height: 844 })
  const asked = refuseToLeave(page)
  const address = await holdAnUpload(page)
  const menu = page.getByRole('button', { name: '菜单' })
  const inMenu = (name: string) => mainNav(page).getByRole('link', { name, exact: true })
  const entries = [
    siteName(page),
    inMenu('博客'),
    // The first of the two is the entry of its own; the other is the one under 「下载」.
    inMenu('我的秘书').first(),
    inMenu('每日 AI 新闻'),
    inMenu('账号'),
    mainNav(page).getByRole('list', { name: '下载' }).getByRole('link', { name: '我的秘书' }),
  ]

  for (const [index, entry] of entries.entries()) {
    // Picking an entry closes the menu; the site name is outside it.
    if (index > 0) await menu.click()
    await entry.click()

    expect(asked, `第 ${index + 1} 个入口`).toEqual(Array(index + 1).fill('confirm'))
    await expect(page).toHaveURL(address)
    await expect(images(page)).toContainText('上传中')
  }
})

test('拖入与粘贴图片', async ({ page }) => {
  await page.goto('/write/edit')
  const file = await sample(page)
  for (const kind of ['paste', 'drop']) {
    await body(page).evaluate(
      (input, { kind, bytes }) => {
        const data = new DataTransfer()
        data.items.add(new File([new Uint8Array(bytes)], 'a.png', { type: 'image/png' }))
        const init = { bubbles: true, cancelable: true }
        input.dispatchEvent(
          kind === 'paste'
            ? new ClipboardEvent('paste', { ...init, clipboardData: data })
            : new DragEvent('drop', { ...init, dataTransfer: data }),
        )
      },
      { kind, bytes: [...file.buffer] },
    )
  }

  await expect(images(page).getByText('已传好')).toHaveCount(2)
  expect(await total(page)).toBe(2)
})

test('320px：没有横向滚动，按钮与输入框够大，无障碍检查通过', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 })
  await page.goto('/write/edit')
  await page.route(UPLOADS, (route) => route.abort())
  const svg = {
    name: `${'a'.repeat(80)}.svg`,
    mimeType: 'image/svg+xml',
    buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'),
  }

  await picker(page).setInputFiles([await sample(page), svg])
  await expect(images(page)).toContainText('没传上去')
  await expect(images(page)).toContainText('只支持 JPEG、PNG、WebP、GIF')

  expect(
    await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    '320px 下出现横向滚动',
  ).toBe(true)
  const targets = [
    button(page, '插入图片'),
    button(page, '重试'),
    button(page, '从正文删掉'),
    button(page, '知道了'),
    images(page).getByRole('textbox'),
  ]
  for (const target of targets) {
    const box = (await target.boundingBox())!
    expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44)
  }
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme })
    const { violations } = await new AxeBuilder({ page }).analyze()
    expect(
      violations.filter(({ impact }) => impact === 'serious' || impact === 'critical'),
    ).toEqual([])
  }
})

test('拖到正文的某一行上：插在落点，不是光标处', async ({ page }) => {
  await page.goto('/write/edit')
  await body(page).fill('第一行\n第二行\n第三行')
  const file = await sample(page)
  await body(page).scrollIntoViewIfNeeded()

  await body(page).evaluate(
    (input, bytes) => {
      const style = getComputedStyle(input)
      const box = input.getBoundingClientRect()
      const data = new DataTransfer()
      data.items.add(new File([new Uint8Array(bytes)], 'a.png', { type: 'image/png' }))
      input.dispatchEvent(
        new DragEvent('drop', {
          bubbles: true,
          cancelable: true,
          dataTransfer: data,
          // The very start of the second line, whatever the font.
          clientX: box.x + parseFloat(style.borderLeftWidth) + parseFloat(style.paddingLeft) + 1,
          clientY:
            box.y +
            parseFloat(style.borderTopWidth) +
            parseFloat(style.paddingTop) +
            parseFloat(style.lineHeight) * 1.5,
        }),
      )
    },
    [...file.buffer],
  )

  await expect(body(page)).toHaveValue(/^第一行\n\n!\[\]\(\/media\/[^)]+\)\n\n第二行\n第三行$/)
})

test('拖到正文框外：不打开文件、不离开页面，提示拖到正文里', async ({ page }) => {
  await page.goto('/write/edit')
  await body(page).fill('甲')
  const file = await sample(page)

  const opened = await field(page, '标题').evaluate(
    (input, bytes) => {
      const data = new DataTransfer()
      data.items.add(new File([new Uint8Array(bytes)], 'a.png', { type: 'image/png' }))
      const init = { bubbles: true, cancelable: true, dataTransfer: data }
      // true would let the browser open the file in place of this page.
      return ['dragover', 'drop'].map((type) => input.dispatchEvent(new DragEvent(type, init)))
    },
    [...file.buffer],
  )

  expect(opened).toEqual([false, false])
  await expect(page.locator('main').getByRole('alert')).toHaveText('请把图片拖到正文里')
  await expect(body(page)).toHaveValue('甲')
  await expect(images(page)).toHaveCount(0)
})

for (const width of [375, 1280]) {
  test(`打字时状态出现和收起，正文框在屏幕上不动 — ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 700 })
    await page.goto('/write/edit')
    await body(page).fill(Array.from({ length: 40 }, (_, i) => `第 ${i + 1} 行`).join('\n'))
    await body(page).focus()
    const top = () => body(page).evaluate((input) => input.getBoundingClientRect().top)
    /** Scrolls the page so that the text starts 100px below the top of the window. */
    await body(page).evaluate((input) =>
      window.scrollBy(0, input.getBoundingClientRect().top - 100),
    )
    const before = await top()
    const unmoved = async (when: string) => {
      await expect.poll(async () => Math.abs((await top()) - before), when).toBeLessThanOrEqual(1)
      // Still so once everything has settled.
      await page.evaluate(
        () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
      )
      expect(Math.abs((await top()) - before), when).toBeLessThanOrEqual(1)
      await expect(body(page)).toBeFocused()
    }
    let release!: () => void
    const held = new Promise<void>((resolve) => (release = resolve))
    await page.route(UPLOADS, async (route) => {
      await held
      await route.continue()
    })

    await picker(page).setInputFiles({
      name: 'a.svg',
      mimeType: 'image/svg+xml',
      buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'),
    })
    await expect(images(page)).toContainText('只支持')
    await unmoved('a file is refused')
    await picker(page).setInputFiles(await sample(page))
    await expect(images(page)).toContainText('上传中')
    await unmoved('uploading')
    release()
    await expect(images(page)).toContainText('已传好')
    await unmoved('the description box appears')

    // Taking the text away takes the image's entry with it.
    await page.keyboard.press('ControlOrMeta+a')
    await page.keyboard.type('短')
    await expect(images(page).getByRole('textbox')).toHaveCount(0)
    await unmoved('the entry goes')
  })

  test(`页面已在最顶上时收起状态，正文框也不动 — ${width}px`, async ({ page }) => {
    // Tall enough for the text to start above the bar at the bottom: else focusing it scrolls.
    await page.setViewportSize({ width, height: 1600 })
    await page.goto('/write/edit')
    await picker(page).setInputFiles(await sample(page))
    await expect(images(page)).toContainText('已传好')
    await body(page).focus()
    expect(await page.evaluate(() => window.scrollY)).toBe(0)
    const top = async () => (await body(page).boundingBox())!.y
    const before = await top()

    await page.keyboard.press('ControlOrMeta+a')
    await page.keyboard.press('Backspace')

    await expect(images(page)).toHaveCount(0)
    expect(Math.abs((await top()) - before)).toBeLessThanOrEqual(1)

    // Once the author has left the text, the room held open for it is given back.
    await page.getByRole('heading', { level: 1 }).click()
    await expect.poll(top).toBeLessThan(before - 40)
  })
}

for (const [width, height] of [
  [1920, 1400],
  [1280, 1400],
] as const) {
  test(`页面比窗口短时状态出现，正文框也不动 — ${width}×${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await page.goto('/write/edit')
    await body(page).fill('一行')
    const top = async () => (await body(page).boundingBox())!.y
    const before = await top()

    await picker(page).setInputFiles({
      name: 'a.svg',
      mimeType: 'image/svg+xml',
      buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'),
    })
    await expect(images(page)).toContainText('只支持')
    expect(Math.abs((await top()) - before), 'a file is refused').toBeLessThanOrEqual(1)

    // Once the image is in, it is the caret line that stays: the box itself goes up a line.
    const row = await caretRow(page)
    expect(row).not.toBeNaN()
    await picker(page).setInputFiles(await sample(page))
    await expect(images(page)).toContainText('已传好')
    await expect(images(page).getByRole('textbox')).toBeVisible()
    expect(Math.abs((await caretRow(page)) - row), 'an image is in').toBeLessThanOrEqual(2)
    await expect(body(page)).toBeFocused()

    // The room added to scroll into goes away once the author has left the text box.
    const room = () => page.evaluate(() => document.documentElement.style.minHeight)
    expect(await room()).not.toBe('')
    await page.getByRole('heading', { level: 1 }).click()
    await expect.poll(room).toBe('')
  })
}

/**
 * Where the line with the caret is on the screen, asked of the browser itself: the first row at
 * the left edge of the text that belongs to that line. The caret is never left on the image syntax,
 * the one line here long enough to wrap.
 */
const caretRow = (page: Page) =>
  body(page).evaluate((input: HTMLTextAreaElement) => {
    const style = getComputedStyle(input)
    const box = input.getBoundingClientRect()
    const x = box.x + parseFloat(style.borderLeftWidth) + parseFloat(style.paddingLeft) + 1
    const start = input.value.lastIndexOf('\n', input.selectionEnd - 1) + 1
    const rows: number[] = []
    // The padding above the text answers for the first line, so start below it.
    const text = box.top + parseFloat(style.borderTopWidth) + parseFloat(style.paddingTop)
    for (let y = Math.max(text, 0); y < Math.min(box.bottom, window.innerHeight); y++) {
      const point = document.caretPositionFromPoint(x, y)
      if (point?.offsetNode === input && point.offset === start) rows.push(y)
    }
    // The first of them: under an empty last line, every row below answers the same.
    return rows[0] ?? NaN
  })

/** Puts the caret at the end of the numbered line, and that line at the bottom of the text box. */
const caretAtEndOf = (page: Page, line: number, atBottom: boolean) =>
  body(page).evaluate(
    (input: HTMLTextAreaElement, { line, atBottom }) => {
      const at = input.value.split('\n').slice(0, line).join('\n').length
      input.focus()
      input.setSelectionRange(at, at)
      const style = getComputedStyle(input)
      const bottom = parseFloat(style.paddingTop) + line * parseFloat(style.lineHeight)
      input.scrollTop = bottom - (atBottom ? input.clientHeight : input.clientHeight / 2)
      // The line in the middle of the window.
      const row = input.getBoundingClientRect().top + bottom - input.scrollTop
      window.scrollBy(0, row - window.innerHeight / 2)
    },
    { line, atBottom },
  )

const lines = (count: number) =>
  Array.from({ length: count }, (_, i) => `第 ${i + 1} 行`).join('\n')

for (const width of [375, 1280]) {
  for (const [name, count, line, atBottom] of [
    ['长正文，光标在看得见的最后一行', 60, 40, true],
    ['长正文，光标在中间', 60, 30, false],
    ['短正文，光标在末尾', 3, 3, false],
  ] as const) {
    test(`插入图片时光标那一行在屏幕上不动：${name} — ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 })
      await page.goto('/write/edit')
      await body(page).fill(lines(count))
      await caretAtEndOf(page, line, atBottom)
      const before = await caretRow(page)
      expect(before).not.toBeNaN()

      await picker(page).setInputFiles([await sample(page), await sample(page)])
      await expect(images(page).getByText('已传好')).toHaveCount(2)

      await expect(body(page)).toHaveValue(/!\[\]\([\s\S]*!\[\]\(/)
      await expect(body(page)).toBeFocused()
      expect(Math.abs((await caretRow(page)) - before)).toBeLessThanOrEqual(2)
    })
  }

  test(`拖到光标上面时光标那一行也不动 — ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 })
    await page.goto('/write/edit')
    await body(page).fill(lines(60))
    await caretAtEndOf(page, 30, false)
    const before = await caretRow(page)
    expect(before).not.toBeNaN()
    const file = await sample(page)

    await body(page).evaluate(
      (input: HTMLTextAreaElement, bytes) => {
        const style = getComputedStyle(input)
        const box = input.getBoundingClientRect()
        const data = new DataTransfer()
        data.items.add(new File([new Uint8Array(bytes)], 'a.png', { type: 'image/png' }))
        // Five rows above the caret, at the start of the line.
        const caret = window.innerHeight / 2
        input.dispatchEvent(
          new DragEvent('drop', {
            bubbles: true,
            cancelable: true,
            dataTransfer: data,
            clientX: box.x + parseFloat(style.borderLeftWidth) + parseFloat(style.paddingLeft) + 1,
            clientY: caret - 5 * parseFloat(style.lineHeight),
          }),
        )
      },
      [...file.buffer],
    )

    await expect(images(page)).toContainText('已传好')
    await expect(body(page)).toHaveValue(/!\[\]\([\s\S]*第 30 行/)
    expect(Math.abs((await caretRow(page)) - before)).toBeLessThanOrEqual(2)
  })
}
