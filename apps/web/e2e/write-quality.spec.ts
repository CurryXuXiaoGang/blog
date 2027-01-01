/**
 * The writing pages on a phone, by keyboard and for assistive technology (post-authoring), plus
 * the screenshots the owner reviews (`make e2e SCREENSHOTS=1`).
 */
import AxeBuilder from '@axe-core/playwright'
import {
  expect,
  test,
  type Browser,
  type BrowserContext,
  type Locator,
  type Page,
} from '@playwright/test'
import { join } from 'node:path'
import { signIn, type Kind } from './auth'
import { clearPosts, clearWorkingCopies, seedPosts, seedWorkingCopies } from './seed'

const POSTS = '/api/v1/admin/posts'
const SCHEMES = ['light', 'dark'] as const
const LONG = `示例：${'ASampleTitleWithoutAnySpaces'.repeat(3)}`
/** Published, then changed without telling the readers. */
const CHANGED = '示例：改过的一篇'
const LINES = Array.from({ length: 60 }, (_, i) => `第 ${i + 1} 行`).join('\n')

const SAMPLE = `## 示例小标题

这里写正文，支持表格和代码，也有[链接](https://example.com/)。

| 项目 | 说明 |
| - | - |
| 甲 | 第一项 |

## 代码

\`\`\`bash
make check
\`\`\`

## 收尾

${'https://example.com/a-very-long-address/'.repeat(6)}`

const field = (page: Page, name: string) => page.getByRole('textbox', { name })
const body = (page: Page) => field(page, '正文（Markdown）')
const status = (page: Page) => page.locator('main').getByRole('status')
const alert = (page: Page) => page.locator('main').getByRole('alert')
const heading = (page: Page) => page.getByRole('heading', { level: 1 })
const button = (page: Page, name: string) =>
  page.locator('main').getByRole('button', { name, exact: true })
const dialog = (page: Page) => page.getByRole('dialog')
const answer = (page: Page, name: string) => dialog(page).getByRole('button', { name, exact: true })

const box = async (target: Locator) => (await target.boundingBox())!

const scrollToEnd = (page: Page) =>
  page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))

/** Saved in this order, so listed the other way round: a draft, a changed post, one taken offline. */
async function seedList(page: Page, titles = ['示例：下线的一篇', CHANGED, LONG]) {
  const [offline, live, draft] = titles as [string, string, string]
  seedPosts([
    {
      slug: 'sample-offline',
      title: offline,
      status: 'unpublished',
      publishedAt: '2026-12-12T04:00:00Z',
    },
    {
      slug: 'sample-live',
      title: live,
      summary: '示例：一两句话说明这篇讲什么。',
      body: SAMPLE,
      publishedAt: '2026-12-20T04:00:00Z',
    },
  ])
  seedWorkingCopies()
  await page.goto('/write')
  await page.evaluate(
    async ([url, liveTitle, draftTitle]) => {
      async function send(path: string, method: string, data: object) {
        const response = await fetch(url + path, {
          method,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(data),
        })
        if (!response.ok) throw new Error(`${method} ${path}: ${response.status}`)
      }
      const { items } = (await (await fetch(url)).json()) as {
        items: { id: string; title: string }[]
      }
      const { id } = items.find((item) => item.title === liveTitle)!
      const post = (await (await fetch(`${url}/${id}`)).json()) as Record<string, unknown>
      await send(`/${id}`, 'PUT', {
        version: post['version'],
        title: liveTitle,
        summary: post['summary'],
        slug: post['slug'],
        bodyMarkdown: `${post['bodyMarkdown'] as string}\n\n还没更新给读者的一段。`,
      })
      await send('', 'POST', { id: crypto.randomUUID(), title: draftTitle })
    },
    [POSTS, live, draft] as const,
  )
}

/** Opens a post by its title, not by where it is in the list: that depends on the clock. */
async function openFromList(page: Page, title: string) {
  await page.goto('/write')
  await page
    .getByRole('main')
    .getByRole('listitem')
    .filter({ hasText: title })
    .getByRole('link')
    .click()
  await expect(field(page, '标题')).toHaveValue(title)
  // It arrives on its own and makes the page longer: measure only once it is in.
  await expect(page.getByText('网站上别人看不到你的草稿')).toBeVisible()
}

async function write(page: Page, content: Partial<Record<'title' | 'body', string>> = {}) {
  await page.goto('/write/edit', { waitUntil: 'networkidle' })
  await field(page, '标题').fill(content.title ?? '示例：还没写完的一篇')
  await field(page, '摘要').fill('示例：一两句话说明这篇讲什么。')
  await field(page, '地址').fill('my-example-post')
  await body(page).fill(content.body ?? SAMPLE)
  await button(page, '保存草稿').click()
  await expect(status(page)).toContainText('已保存')
}

/** The same post saved on a second device, then changed here. */
async function conflict(page: Page, browser: Browser) {
  const context = await browser.newContext()
  await signIn(context, 'author')
  const other = await context.newPage()
  await other.goto(page.url())
  await expect(field(other, '摘要')).toBeEditable()
  await field(other, '摘要').fill('示例：电脑上写的摘要。')
  await body(other).fill(`${await body(other).inputValue()}\n\n电脑上加的一段。`)
  await button(other, '保存草稿').click()
  await expect(status(other)).toContainText('已保存')
  await context.close()
  await field(page, '摘要').fill('示例：手机上写的摘要。')
  await button(page, '保存草稿').click()
  await expect(button(page, '用本机内容覆盖')).toBeVisible()
}

/** Small targets of this page. Only links within the text of an article may be small. */
const small = (page: Page) =>
  page.locator('main').evaluate((main) =>
    [...main.querySelectorAll<HTMLElement>('a, button, input, textarea, summary')]
      .filter(
        (each) => each.checkVisibility() && !each.matches('[data-post-body] :is(p, li, td) a'),
      )
      // A radio is operated through the label around it; without one it is measured itself.
      .map((each) => (each.matches('input[type="radio"]') && each.closest('label')) || each)
      .map((each) => ({ text: each.innerText || each.id, box: each.getBoundingClientRect() }))
      .filter(({ box }) => box.width < 44 || box.height < 44)
      .map(({ text, box }) => `${text} ${box.width}×${box.height}`),
  )

/**
 * The bar and the open dialog, and what is in them, that reach past the sides of the window.
 * Neither is in the flow of the page, so they need not make it scroll.
 */
const outside = (page: Page) =>
  page.locator('main').evaluate((main) => {
    const { clientWidth } = document.documentElement
    return [...main.querySelectorAll<HTMLElement>('[data-dock], dialog[open]')]
      .flatMap((each) => [each, ...each.querySelectorAll<HTMLElement>('*')])
      .filter((each) => each.checkVisibility())
      .map((each) => ({ each, box: each.getBoundingClientRect() }))
      .filter(
        ({ each, box }) =>
          box.left < 0 || box.right > clientWidth || each.scrollWidth > each.clientWidth + 1,
      )
      .map(({ each, box }) => `${each.tagName} ${each.innerText} ${box.left}–${box.right}`)
  })

/** What every screen has to hold at 320px. */
async function expectFits(page: Page, screen: string) {
  const [content, visible] = await page.evaluate(() => {
    const { scrollWidth, clientWidth } = document.documentElement
    return [scrollWidth, clientWidth]
  })
  expect.soft(content, `${screen}：横向滚动`).toBeLessThanOrEqual(visible!)
  expect.soft(await small(page), `${screen}：小于 44×44`).toEqual([])
  expect.soft(await outside(page), `${screen}：超出左右边`).toEqual([])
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

test.beforeEach(async ({ context }) => {
  clearPosts()
  clearWorkingCopies()
  await signIn(context, 'author')
})

test.afterAll(() => {
  clearPosts()
  clearWorkingCopies()
})

test.describe('写作页面的手机与无障碍', () => {
  /** Calls `check` on every screen of the writing pages. */
  async function eachScreen(
    page: Page,
    browser: Browser,
    check: (page: Page, screen: string) => Promise<void>,
  ) {
    await seedList(page)
    await page.goto('/write')
    await expect(page.getByRole('main').getByRole('listitem')).toHaveCount(3)
    await check(page, '列表')

    await openFromList(page, CHANGED)
    await expect(page.locator('main')).toContainText('读者现在看到的还是旧内容')
    await check(page, '编辑已发布的文章')
    await button(page, '更新').click()
    await expect(dialog(page)).toBeVisible()
    await check(page, '确认框')
    await answer(page, '先不更新').click()

    await button(page, '预览').click()
    await expect(page.locator('[data-post-body] table')).toBeVisible()
    await check(page, '预览')

    await write(page, { title: LONG })
    await check(page, '编辑草稿')
    await conflict(page, browser)
    await check(page, '冲突')
  }

  /** Calls `check` where something went wrong, may be lost or is left over from before. */
  async function eachTrouble(
    page: Page,
    context: BrowserContext,
    check: (page: Page, screen: string) => Promise<void>,
  ) {
    await write(page, { title: LONG })
    await button(page, '删除草稿').click()
    await expect(dialog(page)).toContainText('删掉后找不回来')
    await check(page, '删除确认框')
    await answer(page, '先不删').click()

    await context.setOffline(true)
    await field(page, '摘要').fill('示例：断网时写的。')
    await button(page, '保存草稿').click()
    await expect(alert(page)).toContainText('保存失败')
    await check(page, '保存失败')
    await context.setOffline(false)
    await expect(status(page)).toContainText('已保存')

    const id = new URL(page.url()).searchParams.get('id')!
    const address = page.url()
    await page.goto('/write')
    await page.evaluate(
      ([key, title]) =>
        localStorage.setItem(
          key!,
          JSON.stringify({
            title,
            summary: '示例：没保存的。',
            slug: 'my-example-post',
            bodyMarkdown: '示例：没保存的正文。',
            baseVersion: 1,
            changedAt: '2026-12-28T04:00:00Z',
          }),
        ),
      [`cx-write:backup:${id}:another-page`, LONG],
    )
    await page.reload()
    await expect(page.getByRole('region', { name: '这台设备上没保存的内容' })).toBeVisible()
    await check(page, '列表里有本机内容')

    await page.goto(address)
    await expect(button(page, '恢复')).toBeVisible()
    await check(page, '恢复或丢弃')
    await button(page, '丢弃').click()
    await expect(dialog(page)).toContainText('丢弃后找不回来')
    await check(page, '丢弃确认框')
    await answer(page, '丢弃').click()
    await expect(field(page, '标题')).toBeEditable()

    const deleted = await page.evaluate(async (url) => {
      const { version } = (await (await fetch(url)).json()) as { version: number }
      const { status } = await fetch(`${url}/delete`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ version }),
      })
      return status
    }, `${POSTS}/${id}`)
    expect(deleted).toBe(204)
    await field(page, '摘要').fill('示例：删掉之后写的。')
    await button(page, '保存草稿').click()
    await expect(button(page, '另存为新草稿')).toBeVisible()
    await check(page, '草稿已被删除')
  }

  test('320px', async ({ page, browser }) => {
    await page.setViewportSize({ width: 320, height: 640 })
    await eachScreen(page, browser, expectFits)
  })

  test('320px / 出错、找回与删除时', async ({ page, context }) => {
    await page.setViewportSize({ width: 320, height: 640 })
    await eachTrouble(page, context, expectFits)
  })

  for (const width of [320, 375, 1280]) {
    test(`写作页面的手机与无障碍 / 浅色与深色下无障碍检查 — ${width}px`, async ({
      page,
      browser,
    }) => {
      await page.setViewportSize({ width, height: 800 })
      await eachScreen(page, browser, expectAccessible)
    })

    test(`写作页面的手机与无障碍 / 出错、找回与删除时的无障碍检查 — ${width}px`, async ({
      page,
      context,
    }) => {
      await page.setViewportSize({ width, height: 800 })
      await eachTrouble(page, context, expectAccessible)
    })
  }

  test('输入框的字号：窄屏或手指操作时 17px', async ({ page, browser }) => {
    const sizes = (on: Page) =>
      on
        .locator('main')
        .locator('input:not([type="radio"]), textarea')
        .evaluateAll((all) => [...new Set(all.map((each) => getComputedStyle(each).fontSize))])
    for (const [width, size] of [
      [375, '17px'],
      [1023, '17px'],
      [1024, '15px'],
    ] as const) {
      await page.setViewportSize({ width, height: 800 })
      await page.goto('/write/edit')
      await expect(body(page)).toBeEditable()
      expect(await sizes(page), `${width}px`).toEqual([size])
    }

    const tablet = await browser.newContext({
      viewport: { width: 1280, height: 800 },
      hasTouch: true,
      isMobile: true,
    })
    await signIn(tablet, 'author')
    const touched = await tablet.newPage()
    await touched.goto('/write/edit')
    await expect(body(touched)).toBeEditable()
    expect(await sizes(touched)).toEqual(['17px'])
    await tablet.close()
  })

  for (const [kind, title] of [
    ['none', '需要登录'],
    ['no-mfa', '需要两步验证'],
    ['stranger', '这个账号没有写作权限'],
  ] as const) {
    test(`320px / 身份提示：${title}`, async ({ page, context }) => {
      await context.clearCookies()
      if (kind !== 'none') await signIn(context, kind)
      await page.setViewportSize({ width: 320, height: 640 })
      for (const path of ['/write', '/write/edit']) {
        await page.goto(path)
        await expect(page.getByText(title)).toBeVisible()
        await expectFits(page, path)
        await expectAccessible(page, path)
      }
    })
  }

  test('320px / 列表里长标题不把编辑链接挤到下一行', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 800 })
    await seedList(page)
    await page.goto('/write')

    const row = page.getByRole('main').getByRole('listitem').filter({ hasText: LONG })
    const [title, link] = [await box(row.getByText(LONG)), await box(row.getByRole('link'))]
    expect(link.x).toBeGreaterThanOrEqual(title.x + title.width)
    expect(link.y).toBeLessThan(title.y + title.height)
  })

  test('预览 / 提示框里没有多余的空白', async ({ page }) => {
    await write(page)
    await button(page, '预览').click()
    await expect(page.locator('article header')).toContainText('分钟读完')
    await expect(page.getByText('尚未保存')).toHaveCount(0)

    const note = page.getByText('这是预览，只有你看得到')
    const [text, tip] = [await box(note), await box(note.locator('..'))]
    const above = text.y - tip.y
    expect(tip.y + tip.height - (text.y + text.height)).toBeCloseTo(above, 0)
  })

  for (const width of [375, 1280]) {
    test(`只用键盘发布 — ${width}px`, async ({ page, request }) => {
      await page.setViewportSize({ width, height: 800 })

      /** Presses Tab until the target has the focus. */
      async function tabTo(target: Locator) {
        for (let i = 0; i < 40; i += 1) {
          await page.keyboard.press('Tab')
          if (await target.evaluate((element) => element === document.activeElement)) return
        }
        await expect(target).toBeFocused()
      }
      const inDialog = () =>
        dialog(page).evaluate((element) => element.contains(document.activeElement))

      await page.goto('/write')
      const start = page.getByRole('link', { name: '写新文章' })
      await expect(start).toBeVisible()
      await tabTo(start)
      await page.keyboard.press('Enter')
      await expect(field(page, '标题')).toBeEditable()

      for (const [name, text] of [
        ['标题', '示例：键盘写的'],
        ['摘要', '示例：一句话'],
        ['地址', 'by-keyboard'],
        ['正文（Markdown）', '只用键盘写的正文'],
      ] as const) {
        await tabTo(field(page, name))
        await page.keyboard.type(text)
      }

      const narrow = width < 1024
      const preview = narrow
        ? page
            .locator('main button[aria-pressed]')
            .filter({ hasText: /^(编辑|预览)$/ })
            .last()
        : button(page, '预览')
      await tabTo(preview)
      await page.keyboard.press('Enter')
      await expect(page.locator('[data-post-body]')).toHaveText('只用键盘写的正文')
      await tabTo(button(page, narrow ? '编辑' : '返回编辑'))
      await page.keyboard.press('Enter')
      await expect(body(page)).toHaveValue('只用键盘写的正文')
      await expect(status(page)).toContainText('已保存')

      const publish = button(page, '发布')
      await tabTo(publish)
      await page.keyboard.press('Enter')
      expect(await inDialog()).toBe(true)
      await page.keyboard.press('Escape')
      await expect(dialog(page)).toHaveCount(0)
      await expect(publish).toBeFocused()

      await page.keyboard.press('Enter')
      expect(await inDialog()).toBe(true)
      await tabTo(answer(page, '发布'))
      await page.keyboard.press('Enter')

      await expect(heading(page)).toHaveText('修改已发布的文章')
      await expect(dialog(page)).toHaveCount(0)
      // The same button, now with nothing to update.
      await expect(button(page, '更新')).toBeFocused()
      await expect(button(page, '更新')).toBeDisabled()
      expect((await request.get('/posts/by-keyboard/')).status()).toBe(200)
    })
  }
})

test.describe('手机上的操作条', () => {
  /**
   * Where the line with the caret is in the window. The lines of the text must not wrap: a
   * textarea does not say where its caret is.
   */
  const caretLine = (page: Page) =>
    body(page).evaluate((element) => {
      const area = element as HTMLTextAreaElement
      const style = getComputedStyle(area)
      const height = parseFloat(style.lineHeight)
      const before = area.value.slice(0, area.selectionStart).split('\n').length - 1
      const top =
        area.getBoundingClientRect().top +
        area.clientTop +
        parseFloat(style.paddingTop) +
        before * height -
        area.scrollTop
      return { top, bottom: top + height }
    })

  /** Both main buttons are whole and in reach, and what is being written is above them. */
  async function expectReachable(page: Page, when: string) {
    const { height } = page.viewportSize()!
    const dock = page.locator('main [data-dock]')
    for (const name of ['保存草稿', '发布']) {
      await expect.soft(button(page, name), `${when}：${name}`).toBeInViewport({ ratio: 1 })
    }
    const edge = await box(dock)
    expect.soft(edge.y + edge.height, `${when}：贴着底部`).toBeCloseTo(height, 0)
    const line = await caretLine(page)
    expect.soft(line.top, `${when}：光标行上沿`).toBeGreaterThanOrEqual(0)
    expect.soft(line.bottom, `${when}：光标行下沿`).toBeLessThanOrEqual(edge.y)
  }

  test('长文与输入法', async ({ page, context }) => {
    await page.setViewportSize({ width: 320, height: 400 })
    await write(page, { body: LINES })
    await body(page).focus()

    await page.keyboard.press('ControlOrMeta+End')
    await page.keyboard.type('接着写')
    await expectReachable(page, '写在最后')
    for (let i = 0; i < 40; i += 1) await page.keyboard.press('ArrowUp')
    await expectReachable(page, '往上 40 行')
    for (let i = 0; i < 25; i += 1) await page.keyboard.press('ArrowDown')
    await expectReachable(page, '往下 25 行')

    // The reason makes the bar higher.
    await context.setOffline(true)
    await button(page, '保存草稿').click()
    await expect(alert(page)).toContainText('保存失败')
    await body(page).focus()
    await page.keyboard.press('ControlOrMeta+End')
    await page.keyboard.type('断网了')
    await expectReachable(page, '保存失败')
    await context.setOffline(false)
  })

  test('页脚链接滚到操作条后面时，不盖在按钮上', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 400 })
    await write(page, { body: LINES })
    const save = button(page, '保存草稿')
    const link = page.getByRole('contentinfo').getByRole('link').first()
    // Scrolls until the first footer link lies behind the button.
    const [from, to] = [await box(link), await box(save)]
    await page.evaluate((by) => window.scrollBy(0, by), from.y - to.y)
    const [behind, front] = [await box(link), await box(save)]
    const x = Math.max(behind.x, front.x) + 2
    const y = behind.y + behind.height / 2
    expect(y).toBeGreaterThan(front.y)
    expect(y).toBeLessThan(front.y + front.height)

    const hit = await page.evaluate(
      ([x, y]) => document.elementFromPoint(x!, y!)?.textContent,
      [x, y],
    )

    expect(hit).toBe('保存草稿')
  })

  test('保存状态与错误在两个按钮上方，两个按钮并排', async ({ page, context }) => {
    await page.setViewportSize({ width: 375, height: 800 })
    await write(page)
    const [save, publish] = [button(page, '保存草稿'), button(page, '发布')]
    const [left, right] = [await box(save), await box(publish)]
    expect(left.y).toBeCloseTo(right.y, 0)
    expect(left.width).toBeCloseTo(right.width, 0)
    expect(left.x + left.width).toBeLessThan(right.x)
    await expect(status(page)).toHaveCount(1)
    const saved = await box(status(page))
    expect(saved.y + saved.height).toBeLessThanOrEqual(left.y)
    expect(saved.y).toBeGreaterThan(700 - left.height)

    await context.setOffline(true)
    await field(page, '标题').fill('示例：断网')
    await save.click()
    const reason = alert(page)
    await expect(reason).toContainText('保存失败：网络断开了')
    await expect(status(page)).toHaveText('')
    await expect(reason).toBeInViewport({ ratio: 1 })
    const above = await box(reason)
    expect(above.y + above.height).toBeLessThanOrEqual((await box(save)).y)
    await context.setOffline(false)
  })

  /** At the end of the page, wholly above the bar, and what a finger there would hit. */
  async function expectUncovered(page: Page, target: Locator) {
    const [{ x, y, width, height }, dock] = [
      await box(target),
      await box(page.locator('main [data-dock]')),
    ]
    expect.soft(y + height).toBeLessThanOrEqual(dock.y)
    const hit = await target.evaluate(
      (element, [left, top]) => element.contains(document.elementFromPoint(left!, top!)),
      [x + width / 2, y + height / 2],
    )
    expect.soft(hit).toBe(true)
  }

  test('其余按钮位置', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 800 })
    await seedList(page)
    await openFromList(page, CHANGED)
    await scrollToEnd(page)
    const end = await box(body(page))
    for (const name of ['放弃修改', '下线']) {
      expect((await box(button(page, name))).y).toBeGreaterThanOrEqual(end.y + end.height)
      await expectUncovered(page, button(page, name))
    }
    await expectUncovered(page, page.getByRole('contentinfo').getByRole('link').first())

    await openFromList(page, LONG)
    await scrollToEnd(page)
    const text = await box(body(page))
    expect((await box(button(page, '删除草稿'))).y).toBeGreaterThanOrEqual(text.y + text.height)
    await expectUncovered(page, button(page, '删除草稿'))
  })

  test('编辑与预览的切换在提示之上，两边位置相同', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 800 })
    await seedList(page)
    await openFromList(page, CHANGED)
    const switches = page.locator('main button[aria-pressed]').filter({ hasText: /^(编辑|预览)$/ })
    const at = await box(switches.first())
    expect(at.y).toBeLessThan((await box(heading(page))).y)
    expect(at.y).toBeLessThan((await box(page.getByText('读者现在看到的还是旧内容'))).y)

    await switches.last().click()
    await expect(page.locator('[data-post-body]')).toBeVisible()
    expect(await box(switches.first())).toEqual(at)
    await expect(page.locator('main [data-dock]')).toBeHidden()
    await scrollToEnd(page)
    // No room is left for a bar that is not there.
    const footer = await box(page.getByRole('contentinfo'))
    expect(footer.y + footer.height).toBeCloseTo(800, 0)
  })

  for (const width of [320, 375, 1280]) {
    test(`确认框居中显示 — ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 700 })
      await write(page)
      await button(page, '发布').click()
      const { x, y, width: wide, height } = await box(dialog(page))
      expect(x + wide / 2).toBeCloseTo(width / 2, 0)
      expect(y + height / 2).toBeCloseTo(350, 0)
    })
  }

  test('手机上的操作条 / 电脑上按钮在右侧卡片，状态与标题同一行，没有操作条', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 })
    await write(page)
    await expect(page.locator('main [data-dock]')).toHaveCount(0)
    const [text, publish] = [await box(body(page)), await box(button(page, '发布'))]
    expect(publish.x).toBeGreaterThan(text.x + text.width)
    const [title, saved] = [await box(heading(page)), await box(status(page))]
    expect(saved.y + saved.height / 2).toBeCloseTo(title.y + title.height / 2, 0)

    // Turning a tablet: the same inputs, the buttons go to the bar.
    await page.setViewportSize({ width: 800, height: 1000 })
    await expect(page.locator('main [data-dock]')).toBeVisible()
    await expect(field(page, '标题')).toHaveValue('示例：还没写完的一篇')
  })

  test('手机上的操作条 / 键盘弹出时页面跟着变矮', async ({ page }) => {
    await page.goto('/write/edit')
    await expect(page.locator('meta[name="viewport"]')).toHaveAttribute(
      'content',
      /interactive-widget=resizes-content/,
    )
  })
})

test.describe('写作页面的手机与无障碍_给 owner 看的截图', () => {
  test.skip(!process.env['SCREENSHOTS'], '只在 SCREENSHOTS=1 时生成')
  test.use({ deviceScaleFactor: 2 })

  const SHOTS = join(import.meta.dirname, '../../../.superpowers/shots')
  const TITLES = ['示例：三个网站共用一套登录', '示例：把个人博客搬上 AWS', '示例：还没写完的一篇']

  for (const scheme of SCHEMES) {
    for (const width of [320, 375, 1280]) {
      test(`写作页面的手机与无障碍 / 截图 ${width}px — ${scheme}`, async ({
        page,
        browser,
        context,
      }) => {
        const height = width < 1024 ? 740 : 800
        await page.setViewportSize({ width, height })
        await page.emulateMedia({ colorScheme: scheme })
        /** As it looks in the window: the bar at the bottom is part of it. */
        const shoot = (name: string) =>
          page.screenshot({ path: `${SHOTS}/${name}-${width}-${scheme}.png` })

        await seedList(page, TITLES)
        await page.goto('/write')
        await expect(page.getByRole('main').getByRole('listitem')).toHaveCount(3)
        await shoot('list')

        await openFromList(page, TITLES[1]!)
        await expect(status(page)).toContainText('修改已保存')
        await shoot('edit-published')
        await scrollToEnd(page)
        await shoot('edit-published-end')
        await button(page, '更新').click()
        await shoot('confirm-update')
        await answer(page, '先不更新').click()

        await write(page)
        await page.evaluate(() => window.scrollTo(0, 0))
        await shoot('edit-draft')
        await button(page, '预览').click()
        await expect(page.locator('article header')).toContainText('分钟读完')
        await shoot('preview')
        await button(page, width < 1024 ? '编辑' : '返回编辑').click()
        await button(page, '发布').click()
        await shoot('confirm-publish')
        await answer(page, '先不发布').click()

        await context.setOffline(true)
        await field(page, '摘要').fill('示例：断网时写的。')
        await button(page, '保存草稿').click()
        await expect(alert(page)).toContainText('保存失败')
        await shoot('edit-failed')
        await context.setOffline(false)
        await expect(status(page)).toContainText('已保存')

        await conflict(page, browser)
        await page.evaluate(() => window.scrollTo(0, 0))
        await shoot('conflict')
        await button(page, '改用别处的版本').click()

        await button(page, '发布').click()
        await answer(page, '发布').click()
        await expect(page.getByRole('link', { name: '查看文章' })).toBeVisible()
        await page.evaluate(() => window.scrollTo(0, 0))
        await shoot('published')
        await button(page, '下线').click()
        await answer(page, '下线').click()
        await expect(button(page, '下线')).toHaveCount(0)
        await page.evaluate(() => window.scrollTo(0, 0))
        await shoot('edit-offline')

        await page.route(`**${POSTS}/*`, (route) =>
          route.request().method() === 'PUT' ? route.abort() : route.fallback(),
        )
        await field(page, '摘要').fill('示例：没保存的摘要。')
        await expect(alert(page)).toContainText('保存失败')
        page.once('dialog', (leaving) => leaving.accept())
        await page.reload()
        await button(page, '丢弃').click()
        await shoot('confirm-drop')

        for (const [kind, name, title] of [
          [null, 'login', '需要登录'],
          ['no-mfa', 'mfa', '需要两步验证'],
        ] as [Kind | null, string, string][]) {
          await context.clearCookies()
          if (kind) await signIn(context, kind)
          await page.goto('/write')
          await expect(page.getByText(title)).toBeVisible()
          await shoot(name)
        }
      })
    }
  }
})
