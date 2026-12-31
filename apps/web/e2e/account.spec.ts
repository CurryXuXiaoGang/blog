/**
 * e2e tests for the account's language (site-language): applied once the login service answers,
 * forgotten on sign-out, and saved when a signed-in reader clicks the language button.
 * Below that (integration-curryxu): reading with a slow, unreachable or confused login service or
 * without scripts, and the sign-in answer staying in the page.
 */
import { test, expect, type BrowserContext, type Page, type Route } from '@playwright/test'
import { refreshCount, resetFakeAuth, setAccount, signedInCount, signIn } from './auth'
import { clearPosts, seedPosts } from './seed'

// The stand-in for the login service.
const AUTH = 'http://localhost:5175'
const ASK = `${AUTH}/api/auth/signed-in`
const SAVE = `${AUTH}/api/auth/language`

test.beforeEach(async () => {
  await resetFakeAuth()
  clearPosts()
  seedPosts([{ slug: 'a', title: '账号样例', publishedAt: '2026-01-01T00:00:00Z' }])
})
test.afterEach(async () => {
  clearPosts()
  await resetFakeAuth()
})

const languageButton = (page: Page, name: 'English' | '中文') =>
  page.getByRole('banner').getByRole('button', { name, exact: true })

async function expectLanguage(page: Page, lang: 'zh' | 'en'): Promise<void> {
  const heading = lang === 'en' ? 'Latest posts' : '最新文章'
  await expect(page.getByRole('heading', { level: 2, name: heading })).toBeVisible()
  await expect(page.locator('html')).toHaveAttribute('lang', lang === 'en' ? 'en' : 'zh-CN')
}

/** The value of blog_lang; undefined when there is no record. */
const record = async (context: BrowserContext) =>
  (await context.cookies()).find((cookie) => cookie.name === 'blog_lang')?.value

const putRecord = (context: BrowserContext, value: string) =>
  context.addCookies([{ name: 'blog_lang', value, url: 'http://localhost:3100' }])

/** What the account holds, as the login service tells the signed-in browser. */
async function accountLanguage(context: BrowserContext): Promise<unknown> {
  const response = await context.request.get(`${AUTH}/api/auth/signed-in`)
  return ((await response.json()) as { language: unknown }).language
}

/** Loads the page, waits for the login service's answer and returns what the server sent. */
async function open(page: Page, path = '/'): Promise<string> {
  const response = await page.goto(path)
  // Read at once: the body is gone if the page leaves, and a test should fail on what it asserts.
  const html = await response!.text()
  await page.waitForLoadState('networkidle')
  return html
}

/** The addresses of the language requests the page sends. */
function languageRequests(page: Page): string[] {
  const sent: string[] = []
  page.on('request', (request) => {
    if (new URL(request.url()).pathname === '/api/auth/language') sent.push(request.method())
  })
  return sent
}

/** Clicks a language button and waits for the login service's answer to the save. */
async function clickAndSave(page: Page, name: 'English' | '中文'): Promise<number> {
  const answered = page.waitForResponse(
    (response) =>
      response.url() === `${AUTH}/api/auth/language` && response.request().method() === 'POST',
  )
  await languageButton(page, name).click()
  const status = (await answered).status()
  // Why a pause: what the page does with a refused save (a prompt, a retry) would come after the
  // response, and nothing on screen says when it has been handled.
  await page.waitForTimeout(500)
  return status
}

/** A failed save shows the reader nothing. */
function prompts(page: Page): string[] {
  const shown: string[] = []
  page.on('pageerror', (error) => shown.push(error.message))
  page.on('dialog', (dialog) => {
    shown.push(dialog.message())
    void dialog.dismiss()
  })
  return shown
}

async function expectNoAlert(page: Page): Promise<void> {
  await expect(page.getByRole('alert').filter({ hasText: /\S/ })).toHaveCount(0)
  await expect(page.getByRole('dialog')).toHaveCount(0)
}

test('账号语言的应用 / 第一次换一次，站内换页沿用', async ({ page, context }) => {
  await signIn(context, 'author')
  await setAccount({ language: 'en' })
  const documents: string[] = []
  page.on('request', (request) => {
    if (request.resourceType() === 'document') documents.push(request.url())
  })

  const sent = await open(page)
  expect(sent).toContain('最新文章')
  await expectLanguage(page, 'en')
  await expect(page).toHaveTitle('Blog · curryxu')
  expect(await record(context)).toBe('en.account')

  // The first switch: no second request for the page.
  expect(documents).toHaveLength(1)
  expect(await signedInCount()).toBe(1)

  // The article link loads a whole page, which the server now draws in English and which asks
  // once more; the way back through the header stays in that page and does not ask.
  const article = page.waitForResponse((response) => response.url().endsWith('/posts/a/'))
  await page.getByRole('link', { name: '账号样例' }).click()
  expect(await (await article).text()).toContain('<html lang="en"')
  await expect(page).toHaveURL('/posts/a/')
  await expect(languageButton(page, '中文')).toBeVisible()
  await page.waitForLoadState('networkidle')
  await page.getByRole('banner').getByRole('link', { name: 'Blog', exact: true }).click()
  await expect(page).toHaveURL('/')
  await expectLanguage(page, 'en')
  await page.waitForLoadState('networkidle')
  await expect(page).toHaveTitle('Blog · curryxu')
  // Why a pause: the page stays loaded here, so networkidle returns at once, and a question that
  // should not be asked would not have arrived yet.
  await page.waitForTimeout(500)
  expect(documents).toHaveLength(2)
  expect(await signedInCount()).toBe(2)
  expect(await refreshCount()).toBe(0)
})

test('账号语言的应用 / 账号里后来改过，第二次直接是英文', async ({ page, context }) => {
  await signIn(context, 'author')
  await putRecord(context, 'zh.account')
  await setAccount({ language: 'en' })

  expect(await open(page)).toContain('最新文章')
  await expectLanguage(page, 'en')

  const second = await open(page)
  expect(second).toContain('Latest posts')
  expect(second).not.toContain('最新文章')
  await expectLanguage(page, 'en')
})

test('账号语言的应用 / 账号语言盖过浏览器里点的', async ({ page, context }) => {
  await open(page)
  await languageButton(page, 'English').click()
  await languageButton(page, '中文').click()
  expect(await record(context)).toBe('zh')

  await signIn(context, 'author')
  await setAccount({ language: 'en' })
  await open(page)

  await expectLanguage(page, 'en')
  expect(await record(context)).toBe('en.account')
})

test('账号语言的应用 / 账号没选过语言', async ({ page, context }) => {
  await putRecord(context, 'en')
  await signIn(context, 'author')
  const sent = languageRequests(page)

  await open(page)

  await expect(page.getByRole('banner').getByRole('link', { name: 'Account' })).toBeVisible()
  await expectLanguage(page, 'en')
  expect(await record(context)).toBe('en')
  expect(sent).toEqual([])
})

test('账号语言的应用 / 答复到达前点了按钮', async ({ page, context }) => {
  await signIn(context, 'author')
  await setAccount({ language: 'zh', delay: 1000 })
  let answered = false
  page.on('response', (response) => {
    if (response.url() === `${AUTH}/api/auth/signed-in`) answered = true
  })
  const saved = page.waitForResponse(
    (response) =>
      response.url() === `${AUTH}/api/auth/language` && response.request().method() === 'POST',
  )

  await page.goto('/')
  await languageButton(page, 'English').click()
  expect(answered, '点击要在答复之前').toBe(false)
  expect((await saved).status()).toBe(200)

  await expectLanguage(page, 'en')
  await expect.poll(() => record(context)).toBe('en.account')
  await setAccount({ delay: 0 })
  expect(await accountLanguage(context)).toBe('en')
})

test('账号语言的应用 / 问不到时不动语言', async ({ page, context }) => {
  await putRecord(context, 'en.account')
  await signIn(context, 'author', { session: 'down' })
  const answered = page.waitForResponse(`${AUTH}/api/auth/signed-in`)

  await open(page)

  expect((await answered).status()).toBe(503)
  await expectLanguage(page, 'en')
  expect(await record(context)).toBe('en.account')
})

test('点过的语言记到账号 / 换设备跟着走', async ({ page, context, browser, baseURL }) => {
  await signIn(context, 'author')
  await open(page)
  expect(await clickAndSave(page, 'English')).toBe(200)
  await expect.poll(() => record(context)).toBe('en.account')

  const device = await browser.newContext({ baseURL, locale: 'zh-CN' })
  try {
    await signIn(device, 'author')
    const second = await device.newPage()
    expect(await open(second)).toContain('最新文章')
    await expectLanguage(second, 'en')
  } finally {
    await device.close()
  }
})

test('点过的语言记到账号 / 没登录不发请求', async ({ page, context }) => {
  const sent = languageRequests(page)
  await open(page)

  await languageButton(page, 'English').click()
  await expectLanguage(page, 'en')
  await page.waitForLoadState('networkidle')
  // Why a pause: nothing on screen would show a request that should not be there.
  await page.waitForTimeout(500)

  expect(sent).toEqual([])
  expect(await record(context)).toBe('en')
})

test('点过的语言记到账号 / 续期换不出可用凭证时只换本页', async ({ page, context }) => {
  await signIn(context, 'author', { session: 'stale' })
  await setAccount({ language: 'zh' })
  const shown = prompts(page)
  const sent = languageRequests(page)
  await open(page)

  expect(await clickAndSave(page, 'English')).toBe(403)
  await page.waitForLoadState('networkidle')

  await expectLanguage(page, 'en')
  await expectNoAlert(page)
  expect(shown).toEqual([])
  expect(sent.filter((method) => method === 'POST')).toHaveLength(1)
  expect(await record(context)).toBe('en.unsaved')
  expect(await accountLanguage(context)).toBe('zh')
})

test('点过的语言记到账号 / 会话已失效', async ({ page, context }) => {
  await signIn(context, 'author')
  const shown = prompts(page)
  await open(page)
  // The session ends elsewhere, after this page has heard that the reader is signed in.
  await signIn(context, 'author', { session: 'ended', access: 'none' })

  expect(await clickAndSave(page, 'English')).toBe(401)
  await page.waitForLoadState('networkidle')
  await expectLanguage(page, 'en')
  await expectNoAlert(page)
  expect(shown).toEqual([])

  await open(page)
  await expectLanguage(page, 'zh')
  expect(await record(context)).toBeUndefined()
})

test('点过的语言记到账号 / 要重新同意协议', async ({ page, context }) => {
  await signIn(context, 'author')
  await setAccount({ language: 'zh', terms: true })
  const shown = prompts(page)
  await open(page)

  expect(await clickAndSave(page, 'English')).toBe(403)
  await expectNoAlert(page)
  expect(await record(context)).toBe('en.unsaved')

  await open(page)
  await expectLanguage(page, 'en')
  await open(page, '/posts/a/')
  await expect(page.locator('html')).toHaveAttribute('lang', 'en')
  await expect(languageButton(page, '中文')).toBeVisible()
  expect(await record(context)).toBe('en.unsaved')
  expect(shown).toEqual([])

  await setAccount({ terms: false })
  expect(await clickAndSave(page, '中文')).toBe(200)
  expect(await clickAndSave(page, 'English')).toBe(200)
  await expect.poll(() => record(context)).toBe('en.account')
  expect(await accountLanguage(context)).toBe('en')
})

test('账号语言的应用 / 存上了但页面没等到答复', async ({ page, context }) => {
  await signIn(context, 'author')
  await setAccount({ language: 'zh', saveDelay: 5000 })
  await open(page)
  let answered = false
  page.on('response', (response) => {
    if (response.url() === SAVE && response.request().method() === 'POST') answered = true
  })

  await languageButton(page, 'English').click()
  // The save has arrived and is kept; its answer is still to come.
  await expect.poll(() => accountLanguage(context)).toBe('en')
  expect(await record(context)).toBe('en.unsaved')
  await page.getByRole('link', { name: '账号样例' }).click()
  await expect(page).toHaveURL('/posts/a/')
  await expect(languageButton(page, '中文')).toBeVisible()
  expect(answered, '要在保存的答复之前离开').toBe(false)
  await expect.poll(() => record(context)).toBe('en.account')

  // Changed elsewhere later: the blog follows.
  await setAccount({ language: 'zh' })
  await open(page)
  await expectLanguage(page, 'zh')
  expect(await record(context)).toBe('zh.account')
})

for (const [name, refuse] of [
  ['403', () => setAccount({ terms: true })],
  ['断网', (context: BrowserContext) => context.route(SAVE, (route) => route.abort())],
] as const) {
  test(`账号语言的应用 / 没存上的点击继续生效（${name}）`, async ({ page, context }) => {
    await signIn(context, 'author')
    await setAccount({ language: 'zh' })
    await refuse(context)
    const sent = languageRequests(page)
    await open(page)
    await languageButton(page, 'English').click()
    await expect.poll(() => sent).toContain('POST')
    // Why a pause: nothing on screen says when the page has handled the refusal.
    await page.waitForTimeout(500)
    expect(await record(context)).toBe('en.unsaved')
    sent.length = 0

    await open(page)
    await expectLanguage(page, 'en')
    await open(page, '/posts/a/')
    await expect(page.locator('html')).toHaveAttribute('lang', 'en')
    await expect(languageButton(page, '中文')).toBeVisible()

    expect(await record(context)).toBe('en.unsaved')
    expect(sent).toEqual([])
    expect(await accountLanguage(context)).toBe('zh')
  })
}

test('点过的语言记到账号 / 进后退缓存时还没发出的保存不再发出', async ({ page, context }) => {
  await signIn(context, 'author')
  await setAccount({ saveDelay: 2000 })
  const sent = languageRequests(page)
  const posts = () => sent.filter((method) => method === 'POST')
  await open(page)

  const firstAnswer = page.waitForResponse(
    (response) => response.url() === SAVE && response.request().method() === 'POST',
  )
  await languageButton(page, 'English').click()
  await expect.poll(posts).toHaveLength(1)
  await languageButton(page, '中文').click()
  const askedAgain = page.waitForResponse(ASK)
  // Playwright's Chromium keeps no back-forward cache, so the page is told it was restored.
  await page.evaluate(() => {
    for (const type of ['pagehide', 'pageshow']) {
      window.dispatchEvent(new PageTransitionEvent(type, { persisted: true }))
    }
  })
  await askedAgain
  expect((await firstAnswer).status()).toBe(200)
  // Why a pause: nothing on screen would show a save that should not be sent.
  await page.waitForTimeout(500)

  expect(posts()).toHaveLength(1)
  expect(await accountLanguage(context)).toBe('en')
  expect(await record(context)).toBe('zh.unsaved')
  await expectLanguage(page, 'zh')

  await setAccount({ saveDelay: 0 })
  expect(await clickAndSave(page, 'English')).toBe(200)
  expect(posts()).toHaveLength(2)
  await expect.poll(() => record(context)).toBe('en.account')
})

// A known gap, pinned as it is (design, Risks): until the answer the page does not know the
// reader is signed in, so a click is recorded without a mark and nothing is saved.
test('点过的语言记到账号 / 答复到达前点了就换页，这次点击不进账号', async ({ page, context }) => {
  await signIn(context, 'author')
  await setAccount({ language: 'zh', delay: 5000 })
  const sent = languageRequests(page)
  let answered = false
  page.on('response', (response) => {
    if (response.url() === ASK) answered = true
  })
  const asked = page.waitForRequest(ASK)
  await page.goto('/')
  await asked

  await languageButton(page, 'English').click()
  expect(await record(context)).toBe('en')
  expect(answered, '要在答复之前点并离开').toBe(false)
  // Only the page left behind waits for its answer.
  await setAccount({ delay: 0 })
  await page.getByRole('link', { name: '账号样例' }).click()
  await expect(page).toHaveURL('/posts/a/')

  await expect.poll(() => record(context)).toBe('zh.account')
  await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN')
  expect(sent).toEqual([])
  expect(await accountLanguage(context)).toBe('zh')
})

// A known gap, pinned as it is (design, Risks): the second save waits behind the first and dies
// with the page, and the next page reads the account before the first one has taken effect.
test('点过的语言记到账号 / 很快点两次就离开且保存慢时，最后一次点击丢掉', async ({
  page,
  context,
}) => {
  await signIn(context, 'author')
  await setAccount({ language: 'zh' })
  const held: string[] = []
  // The first save is on its way and has not reached the account yet.
  await context.route(SAVE, (route) => {
    held.push(route.request().postData() ?? '')
  })
  await open(page)

  await languageButton(page, 'English').click()
  await expect.poll(() => held).toHaveLength(1)
  await languageButton(page, '中文').click()
  expect(await record(context)).toBe('zh.unsaved')
  await page.getByRole('link', { name: '账号样例' }).click()
  await expect(page).toHaveURL('/posts/a/')

  // The account still says zh, which looks as if the last click had been saved (design D19).
  await expect.poll(() => record(context)).toBe('zh.account')
  expect(held).toEqual(['{"language":"en"}'])

  // The first save takes effect now; the second never went out.
  await setAccount({ language: 'en' })
  await open(page)
  await expectLanguage(page, 'en')
  expect(await record(context)).toBe('en.account')
  expect(await accountLanguage(context)).toBe('en')
})

test('退出登录后忘掉账号语言 / 退出后下一个人', async ({ page, context }) => {
  await putRecord(context, 'en.account')

  expect(await open(page)).toContain('Latest posts')
  await expectLanguage(page, 'zh')
  expect(await record(context)).toBeUndefined()

  expect(await open(page)).toContain('最新文章')
  await expectLanguage(page, 'zh')
})

test('退出登录后忘掉账号语言 / 从后退缓存回来', async ({ page, context }) => {
  await signIn(context, 'author')
  await setAccount({ language: 'en' })
  await open(page)
  await expectLanguage(page, 'en')

  await context.clearCookies({ name: /^cx_/ })
  // Playwright's Chromium keeps no back-forward cache, so the page is told it was restored.
  await page.evaluate(() => {
    for (const type of ['pagehide', 'pageshow']) {
      window.dispatchEvent(new PageTransitionEvent(type, { persisted: true }))
    }
  })

  await expectLanguage(page, 'zh')
  expect(await record(context)).toBeUndefined()
})

test('退出登录后忘掉账号语言 / 自己点的记录保留', async ({ page, context }) => {
  await putRecord(context, 'en')

  await open(page)

  await expect(page.getByRole('banner').getByRole('link', { name: 'Sign in' })).toBeVisible()
  await expectLanguage(page, 'en')
  expect(await record(context)).toBe('en')
})

test('账号语言的应用 / 写作页与首页都是账号语言', async ({ page, context }) => {
  await signIn(context, 'author')
  await setAccount({ language: 'en' })

  await open(page, '/write')
  await expect(page.locator('html')).toHaveAttribute('lang', 'en')
  await expect(page.getByRole('main').getByRole('link', { name: 'New post' })).toBeVisible()
  await expect(page.getByRole('contentinfo').getByRole('link')).toHaveText([
    'Terms of Service',
    'Privacy Policy',
    'Subscribe',
  ])
  expect(await record(context)).toBe('en.account')

  await page.getByRole('navigation').getByRole('link', { name: 'Blog', exact: true }).click()
  await expect(page).toHaveURL('/')
  await expectLanguage(page, 'en')
})

// ─── 慢、不通、关脚本与不外传（integration-curryxu） ──────────────────────────

const SITE = 'http://localhost:3100'

const banner = (page: Page) => page.getByRole('banner')
const signInLink = (page: Page) => banner(page).getByRole('link', { name: '登录', exact: true })
const accountLink = (page: Page) => banner(page).getByRole('link', { name: '账号', exact: true })

/** The list, then the article behind its link. */
async function read(page: Page): Promise<void> {
  await expect(page.getByRole('heading', { level: 2, name: '最新文章' })).toBeVisible()
  await page.getByRole('link', { name: '账号样例' }).click()
  await expect(page).toHaveURL('/posts/a/')
  await expect(page.getByRole('heading', { level: 1, name: '账号样例' })).toBeVisible()
}

test('查到登录状态之前与查不到时 / 超时后又收到答复', async ({ page, context }) => {
  await signIn(context, 'author')
  await setAccount({ delay: 3000 })
  let answered = false
  page.on('response', (response) => {
    if (response.url() === ASK) answered = true
  })

  await page.goto('/')

  await expect(page.getByRole('link', { name: '账号样例' })).toBeVisible()
  await expect(signInLink(page)).toBeVisible()
  expect(answered, '「登录」要出现在答复之前').toBe(false)
  await expect(accountLink(page)).toBeVisible()
  expect(answered).toBe(true)
  await expect(signInLink(page)).toHaveCount(0)
})

// What the browser gets instead of an answer. The CORS headers are spelled out, not required:
// Playwright adds origin and credentials headers to a cross-origin fulfill that lacks them. That
// the page does read these bodies, and so rejects them for their content, the control case shows.
const CORS = {
  'access-control-allow-origin': SITE,
  'access-control-allow-credentials': 'true',
}
const answerWith = (body: string) => (route: Route) =>
  route.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body })

for (const [name, handle] of [
  ['连不上', (route: Route) => route.abort('connectionrefused')],
  ['一直不答复', () => {}],
  ['200 但不是 JSON', answerWith('<html>维护中</html>')],
  ['200 但没有 signedIn', answerWith('{"language":"en"}')],
  ['200 但 signedIn 是字符串', answerWith('{"signedIn":"true","language":"en"}')],
  ['200 但正文是 null', answerWith('null')],
] as const) {
  test(`查到登录状态之前与查不到时 / 登录服务不通时照常阅读（${name}）`, async ({
    page,
    context,
  }) => {
    let asked = 0
    await context.route(ASK, (route) => {
      asked += 1
      return handle(route)
    })
    const shown = prompts(page)

    await page.goto('/')
    await expect(signInLink(page)).toBeVisible()
    await read(page)

    await expect(signInLink(page)).toBeVisible()
    await expect(accountLink(page)).toHaveCount(0)
    // Why a pause: an error or a change of language would come after the answer, and nothing on
    // screen says when the page has handled it.
    await page.waitForTimeout(500)
    await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN')
    await expectNoAlert(page)
    expect(shown).toEqual([])
    expect(await record(context)).toBeUndefined()
    expect(asked, '问的是被替换掉的地址').toBeGreaterThan(0)
  })
}

// The control for the made-up bodies above: one that says the reader is signed in changes the
// entry, so the page does read what the browser is given in place of an answer.
test('查到登录状态之前与查不到时 / 替身的正文读得到（登录入口对照）', async ({ page, context }) => {
  await context.route(ASK, answerWith('{"signedIn":true,"language":null}'))

  await page.goto('/')

  await expect(accountLink(page)).toBeVisible()
  await expect(signInLink(page)).toHaveCount(0)
})

test('查到登录状态之前与查不到时 / 登录服务返回 503 时照常阅读', async ({ page, context }) => {
  await signIn(context, 'author', { session: 'down' })
  const shown = prompts(page)
  const answered = page.waitForResponse(ASK)

  await page.goto('/')
  expect((await answered).status()).toBe(503)
  await expect(signInLink(page)).toBeVisible()
  await read(page)

  await expect(signInLink(page)).toBeVisible()
  // Why a pause: as above.
  await page.waitForTimeout(500)
  await expectNoAlert(page)
  expect(shown).toEqual([])
})

test.describe(() => {
  test.use({ javaScriptEnabled: false })

  test('查到登录状态之前与查不到时 / 关闭脚本', async ({ page }) => {
    await page.goto('/')

    await expect(accountLink(page)).toBeVisible()
    await expect(accountLink(page)).toHaveAttribute('href', `${AUTH}/account`)
    await expect(signInLink(page)).toHaveCount(0)
    expect(await signedInCount()).toBe(0)
  })
})

test('登录状态的答复不保存不回传 / 已登录读者看一圈之后', async ({ page, context }) => {
  await signIn(context, 'author')
  await setAccount({ language: 'en' })
  const given = await context.cookies()
  const sent: Promise<string>[] = []
  const elsewhere: string[] = []
  page.on('request', (request) => {
    const url = new URL(request.url())
    if (url.origin === AUTH) return
    if (url.origin !== SITE) return void elsewhere.push(request.url())
    sent.push(
      request
        .allHeaders()
        .then((headers) =>
          [request.url(), JSON.stringify(headers), request.postData() ?? ''].join('\n'),
        ),
    )
  })
  const printed: string[] = []
  page.on('console', (message) => printed.push(message.text()))

  await open(page)
  await expect(banner(page).getByRole('link', { name: 'Account' })).toBeVisible()
  await page.getByRole('link', { name: '账号样例' }).click()
  await expect(page).toHaveURL('/posts/a/')
  await expect(banner(page).getByRole('link', { name: 'Account' })).toBeVisible()
  await page.waitForLoadState('networkidle')
  await banner(page).getByRole('link', { name: 'Blog', exact: true }).click()
  await expectLanguage(page, 'en')
  await expect(page).toHaveURL('/')
  await page.waitForLoadState('networkidle')
  // Why a pause: what should not be stored, sent or printed would not show on screen.
  await page.waitForTimeout(500)

  // The two the stand-in set are as they were; the site added the language and nothing else.
  const cookies = await context.cookies()
  expect(cookies.filter((cookie) => cookie.name !== 'blog_lang')).toEqual(given)
  expect(cookies.filter((cookie) => cookie.name === 'blog_lang')).toMatchObject([
    { value: 'en.account', expires: -1, path: '/', sameSite: 'Lax' },
  ])
  expect(
    await page.evaluate(async () => ({
      local: localStorage.length,
      session: sessionStorage.length,
      databases: (await indexedDB.databases()).length,
      caches: (await caches.keys()).length,
    })),
  ).toEqual({ local: 0, session: 0, databases: 0, caches: 0 })
  const requests = await Promise.all(sent)
  expect(requests.length).toBeGreaterThan(0)
  expect(requests.filter((request) => /signed.?in/i.test(request))).toEqual([])
  expect(elsewhere).toEqual([])
  expect(printed).toEqual([])
})

test('浏览器向登录服务询问登录状态 / 从后退缓存回来（手动派发 pageshow）', async ({
  page,
  context,
}) => {
  await open(page)
  await expect(signInLink(page)).toBeVisible()

  await signIn(context, 'author')
  await setAccount({ delay: 1500 })
  // Playwright's Chromium keeps no back-forward cache, so the page is told it was restored.
  await page.evaluate(() => {
    for (const type of ['pagehide', 'pageshow']) {
      window.dispatchEvent(new PageTransitionEvent(type, { persisted: true }))
    }
  })
  // Why a pause: an entry emptied by the restore would be empty by now; the answer is not due.
  await page.waitForTimeout(500)
  expect(await signInLink(page).isVisible()).toBe(true)

  await expect(accountLink(page)).toBeVisible()
  expect(await signedInCount()).toBe(2)
})

test('查到登录状态之前与查不到时 / 从后退缓存回来时答复很慢', async ({ page, context }) => {
  await signIn(context, 'author')
  await open(page)
  await expect(accountLink(page)).toBeVisible()

  // Signed out elsewhere, so the late answer shows when it comes.
  await context.clearCookies({ name: /^cx_/ })
  await setAccount({ delay: 3000 })
  let answered = false
  page.on('response', (response) => {
    if (response.url() === ASK) answered = true
  })
  // Playwright's Chromium keeps no back-forward cache, so the page is told it was restored.
  await page.evaluate(() => {
    for (const type of ['pagehide', 'pageshow']) {
      window.dispatchEvent(new PageTransitionEvent(type, { persisted: true }))
    }
  })
  // Past the second after which a page load would show the sign-in link.
  for (let looks = 0; looks < 4; looks += 1) {
    await page.waitForTimeout(500)
    expect(await accountLink(page).isVisible()).toBe(true)
  }
  expect(answered, '要在答复之前看').toBe(false)

  await expect(signInLink(page)).toBeVisible()
  expect(answered).toBe(true)
})
