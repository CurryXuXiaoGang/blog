/** Previewing from /write/edit (post-authoring), compared with the article page. */
import { expect, test, type Page } from '@playwright/test'
import { signIn } from './auth'
import { clearPosts, clearWorkingCopies } from './seed'

const NOTE = '这是预览，只有你看得到。发布后，「复制」「目录」等按读者的语言显示。'
const SCRIPTS = '**/_next/static/**'
/** In the renderer's code only: the prefix it gives every id. */
const RENDERER = 'user-content-'

const SAMPLE = `# 一级标题

正文，<script>window.hacked = true</script>有**重点**和[链接](https://example.com/)。

| 甲 | 乙 |
| - | -: |
| 1 | 2 |

## 代码

\`\`\`bash
echo one
echo two
\`\`\`

## 任务

- [x] 做完的
- [ ] 没做的

<pre>甲<br>乙</pre>

再看[一级标题](#一级标题)。`

const field = (page: Page, name: string) => page.getByRole('textbox', { name })
const body = (page: Page) => field(page, '正文（Markdown）')
const status = (page: Page) => page.getByRole('status')
const heading = (page: Page) => page.getByRole('heading', { level: 1 })
const button = (page: Page, name: string) =>
  page.locator('main').getByRole('button', { name, exact: true })
const postBody = (page: Page) => page.locator('[data-post-body]')

/** Every element of the article body in order, with what the browser made of it. */
const outline = (page: Page) =>
  postBody(page).evaluate((root) =>
    Array.from(root.querySelectorAll('*'), (el) => ({
      tag: el.tagName,
      id: el.id,
      className: el.className,
      href: el.getAttribute('href'),
      text: Array.from(el.childNodes, (node) => (node.nodeType === 3 ? node.nodeValue : '')).join(
        '|',
      ),
      height: Math.round(el.getBoundingClientRect().height),
    })),
  )

/** Looks that the page around the article could change. */
const looks = (page: Page) =>
  page.locator('article').evaluate((article) =>
    ['h1', 'header > h1 + div', '[data-post-body]'].map((selector) => {
      const { font, color, overflowWrap } = getComputedStyle(article.querySelector(selector)!)
      const { width } = article.querySelector(selector)!.getBoundingClientRect()
      return { selector, font, color, overflowWrap, width }
    }),
  )

const minutes = async (page: Page) =>
  /约 \d+ 分钟读完/.exec(await page.locator('article header').innerText())?.[0]

async function write(page: Page, content = SAMPLE) {
  await page.goto('/write/edit', { waitUntil: 'networkidle' })
  await field(page, '标题').fill('示例')
  await field(page, '摘要').fill('一句话')
  await field(page, '地址').fill('my-post')
  await body(page).fill(content)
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

for (const width of [375, 1280]) {
  test(`预览 / 与发布后一致 — ${width}px`, async ({ page, request }) => {
    await page.setViewportSize({ width, height: 800 })
    await write(page)
    await button(page, '预览').click()

    await expect(page.locator('main')).toContainText(NOTE)
    await expect(heading(page)).toHaveText(['示例'])
    await expect(page.locator('article header')).toContainText('分钟读完')
    await expect(page.locator('main script')).toHaveCount(0)
    expect(await page.evaluate(() => 'hacked' in window)).toBe(false)
    // What only readers get: the action rail and the view count.
    await expect(page.getByRole('group', { name: '互动' })).toHaveCount(0)
    await expect(page.locator('article header')).not.toContainText(/阅读 \d/)
    expect((await request.get('/posts/my-post/')).status()).toBe(404)
    const previewed = [await outline(page), await looks(page), await minutes(page)]
    const text = await postBody(page).textContent()

    await button(page, width < 1024 ? '编辑' : '返回编辑').click()
    await button(page, '发布').click()
    await page.getByRole('dialog').getByRole('button', { name: '发布', exact: true }).click()
    await expect(heading(page)).toHaveText('修改已发布的文章')
    await page.goto('/posts/my-post/', { waitUntil: 'networkidle' })

    await expect(postBody(page).locator('table, pre, input, h2, h3')).toHaveCount(8)
    expect(await postBody(page).textContent()).toBe(text)
    expect([await outline(page), await looks(page), await minutes(page)]).toEqual(previewed)
  })
}

for (const width of [390, 320]) {
  test(`代码高亮与复制 / text 代码块换行：预览页 — ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 })
    await write(
      page,
      `\`\`\`text\n${'这是一句很长的中文，'.repeat(24)}\nhttps://example.com/${'a'.repeat(200)}\n\`\`\``,
    )
    await button(page, '预览').click()

    const pre = page.getByRole('group', { name: '代码，text' })
    await expect(pre).toBeVisible()
    expect(await pre.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
      ),
    ).toBe(true)
  })
}

test('文章页右栏的宽度 / 没有右栏、写作预览：预览里目录那一栏仍是 16rem', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await write(page, '## 一\n\n正文\n\n## 二\n\n正文\n\n## 三\n\n正文')
  await button(page, '预览').click()

  const column = page.locator('main [data-toc="aside"]').locator('..')
  await expect(column).toBeVisible()
  expect((await column.boundingBox())!.width).toBe(16 * 16)
})

test('预览 / 渲染脚本在首次预览时才加载', async ({ page }) => {
  const scripts: Promise<string>[] = []
  page.on('response', (response) => {
    if (response.request().resourceType() === 'script') scripts.push(response.text())
  })
  const loaded = async () => (await Promise.all(scripts)).some((code) => code.includes(RENDERER))
  await write(page)
  await button(page, '保存草稿').click()
  await expect(status(page)).toContainText('已保存')
  expect(scripts.length).toBeGreaterThan(0)
  expect(await loaded()).toBe(false)

  await button(page, '预览').click()
  await expect(postBody(page)).toBeVisible()
  expect(await loaded()).toBe(true)
})

test('预览 / 预览时保存失败', async ({ page, context }) => {
  await write(page, '第一稿')
  await button(page, '预览').click()
  await expect(page.locator('article header')).toContainText('约 1 分钟读完')
  await button(page, '返回编辑').click()

  await context.setOffline(true)
  await body(page).fill('断网后写的')
  await button(page, '预览').click()
  await expect(postBody(page)).toHaveText('断网后写的')
  await expect(status(page)).toHaveText('尚未保存')
  await expect(page.locator('main')).not.toContainText('分钟读完')

  await button(page, '返回编辑').click()
  await expect(body(page)).toHaveValue('断网后写的')
  await context.setOffline(false)
})

test('预览 / 渲染脚本加载失败', async ({ page }) => {
  await write(page, '写好的')
  await page.route(SCRIPTS, (route) => route.abort())
  await button(page, '预览').click()
  await expect(page.locator('main')).toContainText('预览加载失败')

  await button(page, '返回编辑').click()
  await expect(body(page)).toHaveValue('写好的')
  await button(page, '预览').click()
  await expect(page.locator('main')).toContainText('预览加载失败')

  await page.unroute(SCRIPTS)
  await button(page, '重试').click()
  await expect(postBody(page)).toHaveText('写好的')
  await expect(page.locator('main')).not.toContainText('预览加载失败')
})

test('预览 / 链接在新标签页打开，页内锚点照常', async ({ page, context }) => {
  await context.route('https://example.com/**', (route) => route.fulfill({ body: 'example' }))
  await write(page)
  await button(page, '预览').click()

  const popup = page.waitForEvent('popup')
  await postBody(page).getByRole('link', { name: '链接' }).click()
  expect((await popup).url()).toBe('https://example.com/')
  await expect(postBody(page)).toBeVisible()

  await postBody(page).getByRole('link', { name: '一级标题' }).click()
  await expect(postBody(page).getByRole('heading', { name: '一级标题' })).toBeInViewport()
  expect(new URL(page.url()).hash).not.toBe('')
  await page.goBack()
  await button(page, '返回编辑').click()
  await expect(body(page)).toHaveValue(SAMPLE)
})

test('手机上的操作条 / 编辑与预览在顶部切换，电脑上「预览」在按钮卡片里', async ({ page }) => {
  await write(page)
  await button(page, '保存草稿').click()
  await expect(status(page)).toContainText('已保存')
  const switches = page.locator('main button[aria-pressed]').filter({ hasText: /^(编辑|预览)$/ })
  await expect(switches.first()).toBeHidden()

  for (const width of [320, 375]) {
    await page.setViewportSize({ width, height: 800 })
    await expect(button(page, '预览')).toHaveCount(1)
    const title = (await field(page, '标题').boundingBox())!
    for (const each of await switches.all()) {
      const box = (await each.boundingBox())!
      expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44)
      expect(box.y + box.height).toBeLessThanOrEqual(title.y)
    }

    await button(page, '预览').click()
    await expect(postBody(page)).toBeVisible()
    await expect(button(page, '返回编辑')).toHaveCount(0)
    await expect(button(page, '预览')).toHaveAttribute('aria-pressed', 'true')
    expect(
      await page.evaluate(() => {
        const { scrollWidth, clientWidth } = document.documentElement
        return scrollWidth <= clientWidth
      }),
    ).toBe(true)
    await button(page, '编辑').click()
  }
})
