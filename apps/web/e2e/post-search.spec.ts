/**
 * e2e tests for the search box, the search page and the related posts (site-search).
 *
 * Every test that inserts posts empties the tables afterwards: the other specs
 * assert against an empty database.
 */
import AxeBuilder from '@axe-core/playwright'
import { test, expect, type Page } from '@playwright/test'
import { clearPosts, seedPosts, unpublish, type SeedPost } from './seed'

const LONG = 'ASampleTitleWithoutAnySpaces'.repeat(3)

const POSTS: SeedPost[] = [
  {
    slug: 'jia',
    title: `示例甲：数据库索引与缓存 ${LONG}`,
    body: `数据库索引让查询更快，缓存失效以后要重建索引。${LONG}`,
    publishedAt: '2026-12-12T04:00:00Z',
  },
  {
    slug: 'yi',
    title: `示例乙：数据库索引的代价 ${LONG}`,
    body: '数据库索引占地方，写入也会变慢。',
    publishedAt: '2026-12-20T04:00:00Z',
  },
  {
    slug: 'bing',
    title: '示例丙：做饭',
    body: '先洗米，再下锅。',
    publishedAt: '2026-12-27T04:00:00Z',
  },
]

const searchBox = (page: Page) => page.getByRole('searchbox', { name: '搜索文章' })
const related = (page: Page) => page.getByRole('region', { name: '相关文章' })

const hasNoHorizontalScroll = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)

async function seriousViolations(page: Page): Promise<string[]> {
  const { violations } = await new AxeBuilder({ page }).analyze()
  return violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map((v) => v.id)
}

test.beforeEach(() => seedPosts(POSTS))
test.afterEach(() => clearPosts())

// ─── 搜索入口与表单 ────────────────────────────────────────────────────────────

test('搜索入口与表单 / 从首页搜索并后退', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 })
  await page.goto('/')
  await searchBox(page).fill('缓存')
  await searchBox(page).press('Enter')

  await expect(page).toHaveURL(`/search?q=${encodeURIComponent('缓存')}`)
  await expect(searchBox(page)).toHaveValue('缓存')
  await expect(page.getByText('找到 1 篇')).toBeVisible()
  await expect(page.locator('main li').getByRole('heading').getByRole('link')).toHaveAttribute(
    'href',
    '/posts/jia/',
  )

  await page.goBack()
  await expect(page).toHaveURL('/')
  await expect(page.getByRole('heading', { level: 2, name: '最新文章' })).toBeVisible()
})

test('搜索入口与表单 / 打字途中不搜索', async ({ page }) => {
  await page.goto('/', { waitUntil: 'networkidle' })
  const searches: string[] = []
  page.on('request', (request) => {
    if (/\/search\b/.test(new URL(request.url()).pathname)) searches.push(request.url())
  })

  await searchBox(page).pressSequentially('huancun', { delay: 50 })
  // Long enough for a search that waits for a pause in the typing.
  await page.waitForTimeout(1000)
  expect(searches).toEqual([])
  await expect(page).toHaveURL('/')

  // The listener does see a search once it is sent.
  await searchBox(page).press('Enter')
  await expect(page).toHaveURL('/search?q=huancun')
  expect(searches).toHaveLength(1)
})

test('搜索入口与表单 / 关闭脚本', async ({ browser, page }) => {
  const list = (from: Page) => from.locator('main ul')
  const search = async (from: Page) => {
    await from.goto('/search')
    await searchBox(from).fill('索引')
    await from.getByRole('button', { name: '搜索', exact: true }).click()
    await expect(from).toHaveURL(`/search?q=${encodeURIComponent('索引')}`)
    await expect(from.getByText('找到 2 篇')).toBeVisible()
    return list(from).innerHTML()
  }
  const withScripts = await search(page)

  const context = await browser.newContext({ javaScriptEnabled: false })
  try {
    expect(await search(await context.newPage())).toBe(withScripts)
  } finally {
    await context.close()
  }
  expect(withScripts).toContain('<mark>索引</mark>')
})

// ─── 无法搜索的输入与空结果 ────────────────────────────────────────────────────

test('无法搜索的输入与空结果 / 超长与无结果：提示与首页「还没有文章」同样', async ({ page }) => {
  const look = (text: string) =>
    page.getByText(text, { exact: true }).evaluate((message) => {
      const { color, font, margin } = getComputedStyle(message)
      const { textAlign, padding, backgroundColor } = getComputedStyle(message.parentElement!)
      return { color, font, margin, textAlign, padding, backgroundColor }
    })
  await page.goto(`/search?q=${encodeURIComponent('火星')}`)
  const noMatches = await look('没有找到相关的文章，换个词试试')

  clearPosts()
  await page.goto('/')
  expect(noMatches).toEqual(await look('还没有文章'))
})

// ─── 搜索界面的语言与可访问性 ──────────────────────────────────────────────────

for (const scheme of ['light', 'dark'] as const) {
  test(`搜索界面的语言与可访问性 / 窄屏与无障碍 — ${scheme}`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 })
    await page.emulateMedia({ colorScheme: scheme })

    for (const [path, shown] of [
      ['/', '最新文章'],
      [`/search?q=${encodeURIComponent('索引')}`, '找到 2 篇'],
      [`/search?q=${encodeURIComponent('火星')}`, '没有找到相关的文章，换个词试试'],
      ['/search?q=%2B%2B', '请输入文字或数字'],
      ['/posts/jia/', '相关文章'],
    ] as const) {
      await page.goto(path, { waitUntil: 'networkidle' })
      await expect(page.getByText(shown, { exact: true }), path).toBeVisible()
      expect(await hasNoHorizontalScroll(page), path).toBe(true)
      expect(await seriousViolations(page), path).toEqual([])
    }
  })
}

// ─── 相关文章的更新与缺省 ──────────────────────────────────────────────────────

test('相关文章的更新与缺省 / 下线后消失', async ({ page }) => {
  // A fourth post, so that three are left and the section can still be there.
  seedPosts([
    {
      slug: 'ding',
      title: '示例丁：数据库索引怎么选',
      body: '数据库索引要看查询。',
      publishedAt: '2026-12-28T04:00:00Z',
    },
  ])
  await page.goto('/posts/jia/')
  await expect(related(page).getByRole('link', { name: /示例乙/ })).toBeVisible()

  unpublish('yi')
  await page.reload()

  await expect(related(page).getByRole('link', { name: /示例丁/ })).toBeVisible()
  await expect(page.getByText('示例乙')).toHaveCount(0)
})
