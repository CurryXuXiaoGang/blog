/**
 * Writing without being invited (open-writing, post-authoring): from the home page through the
 * login page and the start page to a submitted post, and what is public while it is on.
 */
import { randomUUID } from 'node:crypto'
import AxeBuilder from '@axe-core/playwright'
import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { resetFakeAuth, signIn } from './auth'
import {
  clearAuthors,
  clearPosts,
  clearWorkingCopies,
  clearWriters,
  openWriting,
  seedAuthor,
  seedPosts,
  seedWriter,
  setViews,
  stopWriter,
} from './seed'
import { expectSamePage } from './same-page'
import { boxOf, expectNoOverlap, expectTapTarget } from './tap'

const SITE = 'http://localhost:3100'
const AUTH = 'http://localhost:5175'
const ONE_PERSONS_BLOG = /curry\s*的(个人)?博客|curry(['’]|&#x27;)s\s+(personal\s+)?blog/i
const PAGES = ['/write/start', '/write/guidelines']
const TAG_PAGE = `/tags?name=${encodeURIComponent('样例')}`
const OTHER_PAGES = ['/posts/e2e-open/', '/tags', TAG_PAGE, '/archive', '/subscribe']
/** The pages with the link to the writing page. */
const LIST_PAGES = [
  ['首页', '/'],
  ['分类页', `/tags?name=${encodeURIComponent('软件')}`],
  ['排行榜', '/ranking'],
] as const

const WORDS = {
  zh: {
    entry: '写文章',
    choose: '先填一下笔名',
    start: '开始写作',
    penName: '笔名',
    address: '主页地址',
    bio: '简介（可不填）',
    agree: '我看过并同意作者守则、用户协议和隐私政策',
    agreeFirst: '要先同意才能开始',
    addressWrong: '地址格式不对，请照下面的要求改',
    addressHint:
      '例如 blog.curryxu.com/authors/linyi/。用 2 到 30 个小写字母、数字或连字符，定下以后不能改。',
    stopped: /^站长在 .+（北京时间）停了你的写作$/,
  },
  en: {
    entry: 'Write',
    choose: 'Choose a pen name first',
    start: 'Start writing',
    penName: 'Pen name',
    address: 'Page address',
    bio: 'Bio (optional)',
    agree:
      'I have read and agree to the author guidelines, the Terms of Service and the Privacy Policy',
    agreeFirst: 'Please agree before you start',
    addressWrong: 'That address doesn’t fit the rule below',
    addressHint:
      'For example, blog.curryxu.com/authors/linyi/. Use 2 to 30 lowercase letters, digits or hyphens. You can’t change it later.',
    stopped: /^The site owner stopped your writing on .+ \(Beijing time\)$/,
  },
} as const

const main = (page: Page) => page.getByRole('main')
/** Links that lead to writing, directly or by way of the login page, where the address is encoded. */
const toWriting = (page: Page) => page.locator('a[href*="/write"], a[href*="%2Fwrite"]')

/** The header has settled: before that, nothing that depends on the answer could have changed. */
async function expectSettled(page: Page, signedIn: boolean, lang = 'zh'): Promise<void> {
  // The account link is there, unseen, before the answer too, so here it has to be visible.
  if (signedIn) {
    await expect(
      page.getByRole('banner').getByRole('link', { name: lang === 'en' ? 'Account' : '账号' }),
    ).toBeVisible()
  }
  const loginLinks = page.locator(`body > header a[href^="${AUTH}/login"]`)
  await expect(loginLinks).toHaveCount(signedIn ? 0 : 2)
}

/** A new account for each test: an account may start only so many times within 24 hours. */
const newcomer = (context: BrowserContext) =>
  signIn(context, 'newcomer', { account: `e2e-newcomer-${randomUUID()}` })

/** The fake login service has no page: signing in there is done here, then back to `next`. */
async function loginPage(page: Page, context: BrowserContext): Promise<void> {
  await page.route(`${AUTH}/login?*`, async (route) => {
    await newcomer(context)
    const next = new URL(route.request().url()).searchParams.get('next')!
    await route.fulfill({
      contentType: 'text/html',
      body: `<script>location.replace(${JSON.stringify(next)})</script>`,
    })
  })
}

async function expectSound(page: Page, name: string): Promise<void> {
  const wider = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  )
  expect(wider, `${name} 横向滚动`).toBeLessThanOrEqual(0)
  const { violations } = await new AxeBuilder({ page }).analyze()
  expect(
    violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id),
    name,
  ).toEqual([])
}

const shot = (page: Page, name: string) =>
  page.screenshot({ path: `test-results/screenshots/open-writing-${name}.png`, fullPage: true })

function clear(): void {
  clearPosts()
  clearWorkingCopies()
  clearAuthors()
  clearWriters()
}

test.beforeEach(async () => {
  await resetFakeAuth()
  clear()
  seedPosts([
    { slug: 'e2e-open', title: '公开样例', publishedAt: '2026-01-01T00:00:00Z', tags: ['样例'] },
  ])
})
test.afterAll(async () => {
  clear()
  await resetFakeAuth()
})

test.describe('开放写作关着', () => {
  test('开放写作开关 / 默认关闭：两页与不存在的网址一样是 404，首页没有入口', async ({ page }) => {
    const missing = await page.goto('/write/nothing-here')
    const said = await main(page).innerText()
    expect(missing?.status()).toBe(404)
    for (const path of PAGES) {
      const response = await page.goto(path)
      expect(response?.status(), path).toBe(404)
      expect(response?.headers()['content-security-policy'], path).toBeUndefined()
      await expect(main(page), path).toHaveText(said, { useInnerText: true })
    }
    await page.goto('/')
    await expect(main(page)).toContainText('公开样例')
    await expect(toWriting(page)).toHaveCount(0)
  })
})

test.describe('开放写作开着', () => {
  test.beforeAll(() => openWriting(true))
  test.afterAll(() => openWriting(false))

  for (const lang of ['zh', 'en'] as const) {
    for (const [size, width] of [
      ['phone', 390],
      ['desktop', 1280],
    ] as const) {
      test(`首页的写文章入口、开始写作 / 首页到开始写作（${lang}，${width}px）`, async ({
        context,
        page,
      }) => {
        const words = WORDS[lang]
        await page.setViewportSize({ width, height: 844 })
        await context.addCookies([{ name: 'blog_lang', value: lang, url: SITE }])
        await loginPage(page, context)

        await page.goto('/')
        const entry = main(page).getByRole('link', { name: words.entry, exact: true })
        await expect(entry).toHaveAttribute(
          'href',
          `${AUTH}/login?next=${encodeURIComponent(`${SITE}/write`)}`,
        )
        await shot(page, `home-${lang}-${size}`)
        await entry.click()

        await expect(main(page).getByText(words.choose)).toBeVisible()
        await shot(page, `not-started-${lang}-${size}`)
        await main(page).getByRole('link', { name: words.start }).click()

        const heading = main(page).getByRole('heading', { level: 1, name: words.start })
        await expect(heading).toBeVisible()
        await expect(page).toHaveTitle(words.start)
        const submit = main(page).getByRole('button', { name: words.start })
        await expect(submit).toBeVisible()
        await shot(page, `start-${lang}-${size}`)
        await expectSound(page, 'start')

        await submit.click()
        await expect(main(page).getByText(words.agreeFirst)).toBeVisible()
        await expect(main(page).getByRole('textbox', { name: words.penName })).toBeFocused()
        // The refusal points below itself: the rule it speaks of is seen there.
        const wrong = main(page).getByText(words.addressWrong)
        const rule = main(page).getByText(words.addressHint)
        await expect(wrong).toBeVisible()
        await expect(rule).toBeVisible()
        const [said, below] = [await boxOf(wrong), await boxOf(rule)]
        expect(below.y).toBeGreaterThanOrEqual(said.y + said.height)
        await shot(page, `start-errors-${lang}-${size}`)
        await expectSound(page, 'start with errors')

        await page.goto('/write/guidelines')
        await expect(main(page).getByRole('listitem')).toHaveCount(10)
        await shot(page, `guidelines-${lang}-${size}`)
        await expectSound(page, 'guidelines')
      })
    }
  }

  for (const lang of ['zh', 'en'] as const) {
    for (const [size, width] of [
      ['phone', 390],
      ['desktop', 1280],
    ] as const) {
      test(`身份不够时的页面 / 被停写（${lang}，${width}px）`, async ({ context, page }) => {
        await page.setViewportSize({ width, height: 844 })
        await context.addCookies([{ name: 'blog_lang', value: lang, url: SITE }])
        const account = 'e2e-stopped-sample'
        seedAuthor({ userId: account, handle: 'linyi', name: '林一' })
        seedWriter(account)
        stopWriter(account)
        await signIn(context, 'newcomer', { account })

        await page.goto('/write')
        await expect(main(page).getByText(WORDS[lang].stopped)).toBeVisible()
        await shot(page, `stopped-${lang}-${size}`)
        await expectSound(page, 'stopped')
      })
    }
  }

  test('开始写作 / 只用键盘开始，写一篇并提交审核', async ({ context, page }) => {
    await newcomer(context)
    await page.goto('/write/start')
    const words = WORDS.zh
    await main(page).getByRole('textbox', { name: words.penName }).focus()
    await page.keyboard.type('林一')
    await page.keyboard.press('Tab')
    await page.keyboard.type('linyi')
    await page.keyboard.press('Tab')
    await page.keyboard.type('写点日常')
    await page.keyboard.press('Tab')
    await expect(main(page).getByRole('checkbox', { name: words.agree })).toBeFocused()
    await page.keyboard.press('Space')
    await main(page).getByRole('button', { name: words.start }).focus()
    await page.keyboard.press('Enter')

    await expect(page).toHaveURL('/write')
    await page.goto('/write/edit')
    await page.getByRole('textbox', { name: '标题' }).fill('示例：第一篇')
    await page.getByRole('textbox', { name: '摘要' }).fill('示例摘要')
    await page.getByRole('textbox', { name: '地址' }).fill('e2e-first')
    await page.getByRole('textbox', { name: '正文（Markdown）' }).fill('示例正文')
    await page.getByRole('button', { name: '提交审核' }).click()
    await page.getByRole('dialog').getByRole('button', { name: '提交审核', exact: true }).click()
    await expect(page.getByText('正在等待审核，要修改请先撤回')).toBeVisible()

    // started already: the start page leads on
    await page.goto('/write/start')
    await expect(page).toHaveURL('/write')
  })

  test('开始写作 / 不合格：地址已被使用，指出字段并保留输入', async ({ context, page }) => {
    seedAuthor({ userId: 'e2e-taken', handle: 'taken', name: '王二' })
    await newcomer(context)
    await page.goto('/write/start')
    const words = WORDS.zh
    const address = main(page).getByRole('textbox', { name: words.address })
    await main(page).getByRole('textbox', { name: words.penName }).fill('陈小满')
    await address.fill('taken')
    await main(page).getByRole('checkbox', { name: words.agree }).check()
    await main(page).getByRole('button', { name: words.start }).click()

    await expect(main(page).getByText('这个地址已被使用')).toBeVisible()
    await expect(address).toBeFocused()
    await expect(address).toHaveValue('taken')
    await expect(page).toHaveURL('/write/start')
  })

  test('开始写作 / 320px 无横向滚动，可点区域够大', async ({ context, page }) => {
    await page.setViewportSize({ width: 320, height: 640 })
    await newcomer(context)
    await page.goto('/write/start')
    const submit = main(page).getByRole('button', { name: WORDS.zh.start })
    await expectTapTarget(page, submit)
    await expectSound(page, 'start at 320px')
    await page.goto('/write/guidelines')
    await expectSound(page, 'guidelines at 320px')
  })

  for (const width of [320, 390, 1280]) {
    for (const lang of ['zh', 'en'] as const) {
      test(`开始写作 / 同意那一行的链接点得准（${width}px ${lang}）`, async ({ context, page }) => {
        await page.setViewportSize({ width, height: 800 })
        await context.addCookies([{ name: 'blog_lang', value: lang, url: SITE }])
        // The terms and the privacy policy are on another site, which no test may ask for.
        await context.route('https://curryxu.com/**', (route) =>
          route.fulfill({ contentType: 'text/html', body: '<title>legal</title>' }),
        )
        await newcomer(context)
        await page.goto('/write/start')
        const words = WORDS[lang]
        const box = main(page).getByRole('checkbox', { name: words.agree })
        const sentence = main(page).locator('label', { has: page.getByRole('checkbox') })
        const links = sentence.getByRole('link')
        await expect(links).toHaveCount(3)
        const least = width < 1024 ? 44 : 24

        for (const link of await links.all()) {
          await link.evaluate((el) => el.scrollIntoView({ block: 'center' }))
          const name = await link.innerText()
          const area = await boxOf(link)
          console.log(`agreement link ${name} @ ${width} ${lang}: ${area.width}×${area.height}`)
          expect.soft(area.width, `「${name}」宽`).toBeGreaterThanOrEqual(least)
          expect.soft(area.height, `「${name}」高`).toBeGreaterThanOrEqual(least)
          if (width < 1024) await expectTapTarget(page, link)
          // The middle and just inside each corner of the area: all of it opens the link.
          const [left, right] = [area.x + 1, area.x + area.width - 1]
          const [top, bottom] = [area.y + 1, area.y + area.height - 1]
          for (const [x, y] of [
            [area.x + area.width / 2, area.y + area.height / 2],
            [left, top],
            [right, top],
            [left, bottom],
            [right, bottom],
          ]) {
            const opened = page.waitForEvent('popup', { timeout: 3000 })
            await page.mouse.click(x, y)
            const popup = await opened
            await expect(popup).toHaveURL(
              new URL((await link.getAttribute('href'))!, SITE).toString(),
            )
            await popup.close()
            await expect(box, `「${name}」(${x}, ${y})`).not.toBeChecked()
          }
        }
        const [first, second, third] = await links.all()
        await expectNoOverlap(first, second)
        await expectNoOverlap(first, third)
        await expectNoOverlap(second, third)

        // The box itself and every other piece of the sentence still tick and untick.
        await box.click()
        await expect(box).toBeChecked()
        await box.click()
        await expect(box).not.toBeChecked()
        await box.evaluate((el) => el.scrollIntoView({ block: 'center' }))
        const pieces = await sentence.evaluate((label) => {
          const walker = document.createTreeWalker(label, NodeFilter.SHOW_TEXT)
          const found: { text: string; x: number; y: number }[] = []
          for (let node = walker.nextNode(); node; node = walker.nextNode()) {
            const text = node.textContent!.trim()
            if (!text || node.parentElement!.closest('a')) continue
            const range = document.createRange()
            range.selectNodeContents(node)
            const rect = range.getClientRects()[0]
            found.push({ text, x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 })
          }
          return found
        })
        expect(pieces.length).toBeGreaterThan(1)
        let ticked = false
        for (const { text, x, y } of pieces) {
          await page.mouse.click(x, y)
          ticked = !ticked
          await expect(box, `「${text}」`).toBeChecked({ checked: ticked })
        }
        await expectSound(page, 'agreement line')
      })
    }
  }

  test('开始写作 / 同意那一行折行时，标点不落在行首（320 到 430px）', async ({ context, page }) => {
    await page.setViewportSize({ width: 320, height: 800 })
    await newcomer(context)
    for (const lang of ['zh', 'en'] as const) {
      await context.addCookies([{ name: 'blog_lang', value: lang, url: SITE }])
      await page.goto('/write/start')
      const links = main(page).locator('label a')
      await expect(links).toHaveCount(3)
      const stranded: string[] = []
      for (let width = 320; width <= 430; width += 1) {
        await page.setViewportSize({ width, height: 800 })
        const found = await links.evaluateAll((all) =>
          all.flatMap((link) => {
            const walker = document.createTreeWalker(link.closest('label')!, NodeFilter.SHOW_TEXT)
            walker.currentNode = link.lastChild!
            const next = walker.nextNode()
            if (!next || !/^[,、]/.test(next.textContent!)) return []
            const range = document.createRange()
            range.setStart(next, 0)
            range.setEnd(next, 1)
            const mark = range.getBoundingClientRect()
            const box = link.getBoundingClientRect()
            const middle = mark.y + mark.height / 2
            return middle > box.top && middle < box.bottom ? [] : [link.textContent!]
          }),
        )
        stranded.push(...found.map((link) => `${lang} ${width}px 「${link}」`))
      }
      expect(stranded).toEqual([])
    }
  })

  test('网址里看不出某个人的状态 / 没开始写作的人打开写作页，不预取开始写作页', async ({
    context,
    page,
  }) => {
    await newcomer(context)
    const asked: string[] = []
    page.on('request', (request) => asked.push(new URL(request.url()).pathname))
    await page.goto('/write')
    await expect(main(page).getByRole('link', { name: WORDS.zh.start })).toBeVisible()
    await page.waitForLoadState('networkidle')

    expect(asked.filter((path) => path.startsWith('/write/start'))).toEqual([])
  })

  for (const lang of ['zh', 'en'] as const) {
    test(`开放后不说博客是某一个人的（${lang}）`, async ({ context, page }) => {
      await context.addCookies([{ name: 'blog_lang', value: lang, url: SITE }])
      seedAuthor({ userId: 'e2e-lin', handle: 'linyi', name: '林一' })
      // an author's page opens only once a post of theirs is public
      seedPosts([
        {
          slug: 'lin-1',
          title: '示例：一篇已公开的文章',
          publishedAt: '2026-12-20T04:00:00Z',
          userId: 'e2e-lin',
        },
      ])
      for (const path of ['/', ...OTHER_PAGES, '/search?q=x', '/authors/linyi/', '/nothing']) {
        const response = await page.goto(path)
        expect(response?.status(), path).toBe(path === '/nothing' ? 404 : 200)
        expect(await page.content(), path).not.toMatch(ONE_PERSONS_BLOG)
      }
    })
  }

  for (const signedIn of [false, true]) {
    test(`首页的写文章入口 / 开启时只有首页一处（${signedIn ? '已登录' : '没登录'}）`, async ({
      context,
      page,
    }) => {
      if (signedIn) await newcomer(context)
      for (const path of [...OTHER_PAGES, '/search?q=x', '/authors/curry/']) {
        await page.goto(path)
        await expect(main(page).getByRole('heading', { level: 1 })).toBeVisible()
        await expectSettled(page, signedIn)
        await expect(toWriting(page), path).toHaveCount(0)
      }
      // An ordinary tag has no most liked list: the address is no page, and has no link either.
      expect((await page.goto(`${TAG_PAGE}&sort=hot`))?.status()).toBe(404)
      await expectSettled(page, signedIn)
      await expect(toWriting(page)).toHaveCount(0)
      for (const [, path] of LIST_PAGES) {
        await page.goto(path)
        await expectSettled(page, signedIn)
        await expect(main(page).getByRole('link', { name: '写文章' }), path).toHaveCount(1)
        await expect(toWriting(page), path).toHaveCount(1)
      }
    })
  }

  for (const [where, path] of LIST_PAGES) {
    for (const lang of ['zh', 'en'] as const) {
      for (const signedIn of [false, true]) {
        const who = signedIn ? '已登录' : '没登录'
        test(`首页的写文章入口 / 开启时点写文章（${where} ${lang}，${who}）`, async ({
          context,
          page,
        }) => {
          await context.addCookies([{ name: 'blog_lang', value: lang, url: SITE }])
          if (signedIn) await newcomer(context)
          else await loginPage(page, context)
          await page.goto(path)
          await expectSettled(page, signedIn, lang)

          const entry = main(page).getByRole('link', { name: WORDS[lang].entry, exact: true })
          await expect(entry).toHaveAttribute(
            'href',
            signedIn ? '/write' : `${AUTH}/login?next=${encodeURIComponent(`${SITE}/write`)}`,
          )
          await entry.click()

          await expect(page).toHaveURL('/write')
        })
      }
    }
  }

  test('首页的写文章入口 / 开启时分类页与排行榜的最热、第二页、没有文章', async ({ page }) => {
    const more = Array.from({ length: 11 }, (_, i) => ({
      slug: `more-${i}`,
      title: `分页样例 ${i}`,
      publishedAt: `2026-02-${String(i + 1).padStart(2, '0')}T00:00:00Z`,
      tags: ['软件'],
    }))
    seedPosts(more)
    for (const [i, { slug }] of more.entries()) setViews(slug, 10 + i)
    const category = LIST_PAGES[1][1]

    for (const path of [
      `${category}&sort=hot`,
      `${category}&page=2`,
      `${category}&sort=hot&page=2`,
      `/tags?name=${encodeURIComponent('硬件')}`,
      '/ranking?page=2',
    ]) {
      expect((await page.goto(path))?.status(), path).toBe(200)
      await expectSettled(page, false)
      await expect(toWriting(page), path).toHaveText('写文章')
      await expect(toWriting(page), path).toHaveAttribute('href', /\/login\?next=/)
    }
  })

  test('首页的写文章入口 / 开启时初始页面与登录 Cookie 无关', async ({ request }) => {
    const token = await request.get('http://127.0.0.1:5175/e2e/token?sub=e2e-newcomer&mfa=0')
    const cookie = `cx_access=${((await token.json()) as { token: string }).token}`
    for (const [, path] of LIST_PAGES) {
      const anonymous = await request.get(path)
      const signedIn = await request.get(path, { headers: { Cookie: cookie } })

      expect(anonymous.status(), path).toBe(200)
      expect(signedIn.status(), path).toBe(200)
      const [without, withCookie] = [await anonymous.text(), await signedIn.text()]
      expectSamePage(withCookie, without)
      expect(without.match(/<a\b[^>]*href="\/write"/g), path).toHaveLength(1)
    }
  })

  for (const [where, path] of LIST_PAGES) {
    // The home page's cases keep their names.
    const suffix = path === '/' ? '' : ` ${where}`
    for (const width of [320, 390, 1280]) {
      for (const lang of ['zh', 'en'] as const) {
        for (const colorScheme of ['light', 'dark'] as const) {
          test(`写文章入口的版式 / 各种宽度下不挤，没登录（${width}px ${lang} ${colorScheme}${suffix}）`, async ({
            context,
            page,
          }) => {
            await page.setViewportSize({ width, height: 800 })
            await page.emulateMedia({ colorScheme })
            await context.addCookies([{ name: 'blog_lang', value: lang, url: SITE }])
            await page.goto(path)
            await expectSettled(page, false, lang)
            const link = toWriting(page)
            await expect(link).toHaveText(WORDS[lang].entry)
            await expect(link).toHaveAttribute('href', /\/login\?next=/)

            const lines = await link.evaluate((el) => {
              const range = document.createRange()
              range.selectNodeContents(el)
              return range.getClientRects().length
            })
            expect(lines).toBe(1)
            const heading = main(page).getByRole('heading', { level: 1 })
            const [box, title] = [await boxOf(link), await boxOf(heading)]
            expect(
              Math.abs(box.y + box.height / 2 - (title.y + title.height / 2)),
            ).toBeLessThanOrEqual(1)
            expect(box.x).toBeGreaterThanOrEqual(title.x + title.width)
            await expectNoOverlap(link, heading)
            await expectNoOverlap(link, page.locator('main form'))
            await expectTapTarget(page, link)
            await expectSound(page, where)
          })
        }
      }
    }
  }
})
