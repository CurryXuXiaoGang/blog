import { randomUUID } from 'node:crypto'
/** Unsaved content kept on this device, and the question before leaving (post-authoring). */
import { expect, test, type BrowserContext, type Locator, type Page } from '@playwright/test'
import { signIn } from './auth'
import { stubExternalSites } from './external'
import { clearPosts, clearWorkingCopies } from './seed'

const POSTS = '/api/v1/admin/posts'
const QUESTION = '有还没保存的内容，确定离开？'
const NEW_ADDRESS = /\/write\/edit\?id=[0-9a-f-]{36}&new=1$/

type Post = { id: string; title: string }

const title = (page: Page) => page.getByRole('textbox', { name: '标题' })
const status = (page: Page) => page.getByRole('status')
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const backups = (page: Page) => page.getByRole('region', { name: '这台设备上没保存的内容' })
const home = (page: Page) =>
  page.getByRole('navigation', { name: '主导航' }).getByRole('link', { name: '博客' })

/** Reads through the page, so that the browser adds the login cookie. */
const posts = async (page: Page) => {
  const answer = await page.evaluate(
    async (url) => (await (await fetch(url)).json()) as unknown,
    POSTS,
  )
  return (answer as { items: Post[] }).items
}

const stored = (page: Page) =>
  page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith('cx-write:backup')))

/** Discards after being asked first, about that title. */
async function drop(page: Page, open: Locator, title: string) {
  await open.click()
  await expect(page.getByRole('dialog', { name: '丢弃没保存的内容？' })).toContainText(
    `“${title}”丢弃后找不回来。`,
  )
  await page.getByRole('dialog').getByRole('button', { name: '丢弃', exact: true }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
}

async function openNew(page: Page) {
  await page.goto('/write/edit')
  await expect(title(page)).toBeEditable()
  await expect(page).toHaveURL(NEW_ADDRESS)
}

/** What the browser reports when the author switches to another app. */
async function hide(page: Page) {
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true })
    document.dispatchEvent(new Event('visibilitychange'))
  })
}

/**
 * Closes tabs that have not saved, so that nothing they send on the way out is accepted. Closing a
 * tab lifts its offline mode, so that last save can reach the server: there it finds no login.
 */
async function closeUnsaved(context: BrowserContext, ...pages: Page[]) {
  await context.clearCookies()
  for (const page of pages) await page.close()
  await context.setOffline(false)
  await signIn(context, 'author')
}

/** Writes a new post without a network, then loses the tab. Returns its address. */
async function loseTab(context: BrowserContext, text: string) {
  const page = await context.newPage()
  await openNew(page)
  await context.setOffline(true)
  await title(page).fill(text)
  await hide(page)
  // Going to the background also saves; let that one fail first.
  await expect(status(page)).toHaveText('保存失败')
  const address = page.url()
  await closeUnsaved(context, page)
  return address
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

test.describe('未保存内容的本机备份', () => {
  test('标签页被回收后恢复', async ({ page, context }) => {
    const address = await loseTab(context, '没保存的话')
    await page.goto(address)
    await expect(page.locator('main').getByRole('alert')).toBeVisible()
    await expect(title(page)).not.toBeEditable()

    await button(page, '恢复').click()
    await expect(title(page)).toHaveValue('没保存的话')
    await expect(status(page)).toContainText('已保存')

    expect((await posts(page)).map((post) => post.title)).toEqual(['没保存的话'])
    expect(await stored(page)).toEqual([])
    await page.reload()
    await expect(title(page)).toHaveValue('没保存的话')
    await expect(button(page, '恢复')).toHaveCount(0)
  })

  test('账号问到前就断网关掉，内容仍能找回', async ({ page, context }) => {
    // Never answered: the page goes offline and away before it learns the account.
    await context.route('**/api/v1/admin/me', () => {})
    const address = await loseTab(context, '账号没问到')
    await context.unroute('**/api/v1/admin/me')

    await page.goto(address)
    await expect(page.locator('main')).toContainText('账号没确认时写下的')
    await button(page, '恢复').click()

    await expect(title(page)).toHaveValue('账号没问到')
    await expect(status(page)).toContainText('已保存')
    expect(await stored(page)).toEqual([])
  })

  test('已删除的文章只有未认领备份时，离开再回来仍提示', async ({ page }) => {
    const address = `/write/edit?id=${randomUUID()}`
    const id = address.split('=')[1]!
    await page.goto('/write')
    await page.evaluate((key) => {
      const data = { title: '删掉前写的', summary: '', slug: '', bodyMarkdown: '' }
      localStorage.setItem(
        key,
        JSON.stringify({ ...data, baseVersion: 1, changedAt: new Date().toISOString() }),
      )
    }, `cx-write:backup-unclaimed:${id}:another-page`)

    await page.goto(address)
    await expect(page.locator('main')).toContainText('账号没确认时写下的')
    await page.reload()

    await expect(page.locator('main')).toContainText('账号没确认时写下的')
    expect(await stored(page)).toEqual([`cx-write:backup-unclaimed:${id}:another-page`])
  })

  test('保存成功后清除', async ({ page }) => {
    await openNew(page)
    await title(page).fill('写一点')
    await expect.poll(() => stored(page)).toHaveLength(1)
    await expect(status(page)).toContainText('已保存')

    expect(await stored(page)).toEqual([])
  })
})

test.describe('新建重试不产生重复草稿', () => {
  test('两个标签页同时写新文章', async ({ page, context }) => {
    const other = await context.newPage()
    await openNew(page)
    await openNew(other)
    await context.setOffline(true)
    await title(page).fill('第一篇')
    await title(other).fill('第二篇')
    await expect.poll(() => stored(page)).toHaveLength(2)
    await context.setOffline(false)

    await expect(status(page)).toContainText('已保存')
    await expect(status(other)).toContainText('已保存')

    expect((await posts(page)).map((post) => post.title).sort()).toEqual(['第一篇', '第二篇'])
    await expect(title(page)).toHaveValue('第一篇')
    await expect(title(other)).toHaveValue('第二篇')
  })
})

test.describe('同一个新文章地址开在两个标签页', () => {
  test('新建重试不产生重复草稿 / 另一个标签页先建成：进冲突，服务器内容不变', async ({
    page,
    context,
  }) => {
    await openNew(page)
    const late = await context.newPage()
    await late.goto(page.url())
    await expect(title(late)).toBeEditable()
    // Only this tab is offline: the other one goes on saving.
    await late.route(`**${POSTS}**`, (route) => route.abort())
    await title(late).fill('后到的')
    await expect(status(late)).toHaveText('保存失败')
    await title(page).fill('先建成的')
    await expect(status(page)).toContainText('已保存')

    await late.unroute(`**${POSTS}**`)
    await late.evaluate(() => window.dispatchEvent(new Event('online')))

    await expect(button(late, '用本机内容覆盖')).toBeVisible()
    await expect(late.getByRole('definition').filter({ hasText: '先建成的' })).toBeVisible()
    await expect(late.getByRole('definition').filter({ hasText: '后到的' })).toBeVisible()
    expect((await posts(page)).map((post) => post.title)).toEqual(['先建成的'])
  })
})

test.describe('从列表找回本机内容', () => {
  test('没创建成功就关掉的新文章', async ({ page, context }) => {
    await loseTab(context, '路上写的')
    await page.goto('/write')
    await expect(backups(page)).toContainText('路上写的')
    await backups(page).getByRole('link').click()
    await button(page, '恢复').click()
    await expect(status(page)).toContainText('已保存')

    await page.goto('/write')
    await expect(page.getByRole('main').getByRole('listitem')).toHaveCount(1)
    await expect(page.getByRole('main').getByRole('listitem')).toContainText('路上写的')
    await expect(backups(page)).toHaveCount(0)
  })

  test('从列表找回本机内容_丢弃', async ({ page, context }) => {
    await loseTab(context, '不要了')
    await page.goto('/write')
    await backups(page).getByRole('button', { name: '丢弃' }).click()
    await page.getByRole('dialog').getByRole('button', { name: '先不丢弃' }).click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    expect(await stored(page)).toHaveLength(1)
    await drop(page, backups(page).getByRole('button', { name: '丢弃' }), '不要了')

    await expect(backups(page)).toHaveCount(0)
    await page.reload()
    await expect(page.getByText('还没有文章')).toBeVisible()
    await expect(backups(page)).toHaveCount(0)
  })

  test('未登录', async ({ page, context }) => {
    await loseTab(context, '秘密草稿')
    await context.clearCookies()
    await page.goto('/write')

    await expect(page.getByText('需要登录')).toBeVisible()
    await expect(page.locator('main')).not.toContainText('秘密草稿')
  })
})

test.describe('两个标签页编辑同一篇', () => {
  /** Two tabs with the same draft open, each with new text that is on this device only. */
  async function collide(page: Page, context: BrowserContext) {
    await openNew(page)
    await title(page).fill('原样')
    await expect(status(page)).toContainText('已保存')
    const address = page.url()
    const other = await context.newPage()
    await other.goto(address)
    await expect(title(other)).toHaveValue('原样')
    await context.setOffline(true)
    await title(page).fill('第一页写的')
    await expect(status(page)).toHaveText('保存失败')
    await title(other).fill('第二页写的')
    await expect(status(other)).toHaveText('保存失败')
    expect(await stored(page)).toHaveLength(2)
    return { other, address }
  }

  /** Closes both without letting them save, and opens a third tab. */
  async function reopen(page: Page, context: BrowserContext) {
    const { other, address } = await collide(page, context)
    await closeUnsaved(context, page, other)
    return { again: await context.newPage(), address }
  }

  test('两份都列出，逐份恢复，都不丢', async ({ page, context }) => {
    const { again } = await reopen(page, context)
    await again.goto('/write')
    await expect(backups(again).getByRole('listitem')).toHaveCount(2)
    await expect(backups(again)).toContainText('第一页写的')
    await expect(backups(again)).toContainText('第二页写的')

    // The one picked is the one asked about, also when it is not the newest.
    const row = backups(again).getByRole('listitem').filter({ hasText: '第一页写的' })
    await row.getByRole('link').click()
    await expect(button(again, '恢复')).toHaveCount(1)
    await button(again, '恢复').click()
    await expect(title(again)).toHaveValue('第一页写的')
    await expect(status(again)).toContainText('已保存')
    expect(await stored(again)).toHaveLength(1)

    await again.reload()
    await expect(button(again, '恢复')).toHaveCount(1)
    await button(again, '恢复').click()
    await expect(title(again)).toHaveValue('第二页写的')
  })

  test('丢弃一份，另一份还在', async ({ page, context }) => {
    const { again, address } = await reopen(page, context)
    await again.goto(address)
    await expect(button(again, '丢弃')).toHaveCount(2)
    await drop(again, button(again, '丢弃').first(), '第二页写的')
    await expect(button(again, '丢弃')).toHaveCount(1)
    await expect(title(again)).not.toBeEditable()

    await again.goto('/write')
    await expect(backups(again).getByRole('listitem')).toHaveCount(1)
    await expect(backups(again)).toContainText('第一页写的')
  })

  test('保存成功只删本页那一份', async ({ page, context }) => {
    const { other } = await collide(page, context)
    await context.setOffline(false)
    // Whichever saves first, the other then finds the post changed and waits for the author.
    await expect
      .poll(async () => (await Promise.all([page, other].map((tab) => stored(tab))))[0]!.length)
      .toBe(1)
    const waiting = (await button(page, '用本机内容覆盖').count()) ? '第一页写的' : '第二页写的'
    const kept = await page.evaluate((key) => localStorage.getItem(key!)!, (await stored(page))[0])

    expect(JSON.parse(kept)).toMatchObject({ title: waiting })
  })

  test('另一页丢弃了这一页的备份：还没存上就补写回来', async ({ page, context }) => {
    const { other } = await collide(page, context)
    const list = await context.newPage()
    // The two tabs still cannot save, but the list can be read.
    await page.route(`**${POSTS}/*`, (route) => route.abort())
    await other.route(`**${POSTS}/*`, (route) => route.abort())
    await context.setOffline(false)
    await list.goto('/write')
    const row = backups(list).getByRole('listitem').filter({ hasText: '第一页写的' })
    await drop(list, row.getByRole('button', { name: '丢弃' }), '第一页写的')

    await expect(row).toHaveCount(0)
    await expect.poll(() => stored(list)).toHaveLength(2)
    await list.reload()
    await expect(row).toHaveCount(1)
  })

  test('丢弃时已不是显示的那份：不删，改为显示现在的', async ({ page, context }) => {
    const address = await loseTab(context, '先写的')
    await page.goto('/write')
    await expect(backups(page)).toContainText('先写的')
    const editor = await context.newPage()
    await editor.goto(address)
    await expect(button(editor, '丢弃')).toBeVisible()
    // Another tab writes on, after both were opened.
    await page.evaluate(() => {
      const key = Object.keys(localStorage).find((each) => each.startsWith('cx-write:backup'))!
      const data = JSON.parse(localStorage.getItem(key)!) as object
      localStorage.setItem(
        key,
        JSON.stringify({ ...data, title: '后写的', changedAt: '2026-12-29T00:00:00.000Z' }),
      )
    })
    await drop(page, backups(page).getByRole('button', { name: '丢弃' }), '先写的')
    await expect(backups(page)).toContainText('后写的')
    await drop(editor, button(editor, '丢弃'), '先写的')
    await expect(editor.locator('main').getByRole('alert')).toContainText('2026-12-29 08:00')

    await button(editor, '恢复').click()
    await expect(title(editor)).toHaveValue('后写的')
  })
})

test.describe('离开前确认', () => {
  test('点页眉链接', async ({ page }) => {
    const asked: string[] = []
    let leave = false
    page.on('dialog', (dialog) => {
      asked.push(dialog.message())
      return leave ? dialog.accept() : dialog.dismiss()
    })
    await openNew(page)
    await title(page).fill('还没保存')
    await home(page).click()
    expect(asked).toEqual([QUESTION])
    await expect(page).toHaveURL(NEW_ADDRESS)
    await expect(title(page)).toHaveValue('还没保存')

    leave = true
    await home(page).click()

    await expect(page).toHaveURL('/')
    expect(asked).toEqual([QUESTION, QUESTION])
  })

  test('已全部保存', async ({ page }) => {
    const asked: string[] = []
    page.on('dialog', (dialog) => {
      asked.push(dialog.message())
      return dialog.dismiss()
    })
    await openNew(page)
    await title(page).fill('写完了')
    await expect(status(page)).toContainText('已保存')
    await home(page).click()

    await expect(page).toHaveURL('/')
    expect(asked).toEqual([])
  })
})

test.describe('需要登录时给登录链接', () => {
  test('编辑途中会话失效', async ({ page, context }) => {
    const asked: string[] = []
    page.on('dialog', (dialog) => {
      asked.push(dialog.type())
      return dialog.accept()
    })
    await openNew(page)
    const address = page.url()
    await signIn(context, 'author', { access: 'expired', session: 'expired' })
    await title(page).fill('重置密码前写的')
    const login = page.locator('main').getByRole('alert').getByRole('link')
    await expect(login).toBeVisible()
    await login.click()

    await page.waitForURL(/\/login\?next=/)
    // One question, not a second one from the browser.
    expect(asked).toEqual(['confirm'])
    const next = new URL(page.url()).searchParams.get('next')!
    expect(next).toBe(address)
    await signIn(context, 'author')
    await page.goto(next)
    await button(page, '恢复').click()

    await expect(title(page)).toHaveValue('重置密码前写的')
    await expect(status(page)).toContainText('已保存')
    expect((await posts(page)).map((post) => post.title)).toEqual(['重置密码前写的'])
  })
})

test.describe('离开前确认：页眉的各个入口', () => {
  test.beforeEach(({ context }) => stubExternalSites(context))

  const banner = (page: Page) => page.getByRole('banner')
  const siteName = (page: Page) => banner(page).getByRole('link', { name: 'curryxu' })
  const nav = (page: Page) => page.getByRole('navigation', { name: '主导航' })
  const expanded = (page: Page) => banner(page).locator('[aria-expanded="true"]')

  /** A new post with content that the server does not have: saving fails from here on. */
  async function writeUnsaved(page: Page) {
    await openNew(page)
    // Only writes: after going back, the page still has to learn that the post was never made.
    await page.route('**/api/v1/admin/**', (route) =>
      route.request().method() === 'GET' ? route.fallback() : route.abort(),
    )
    await title(page).fill('路上写的')
    // In the alert: the phone layout leaves the status empty when saving fails.
    await expect(page.locator('main')).toContainText('保存失败')
    return page.url()
  }

  /** Answers every question the same way, and records the kind of each. */
  function answer(page: Page, leave: boolean) {
    const asked: string[] = []
    page.on('dialog', (dialog) => {
      asked.push(dialog.type())
      return leave ? dialog.accept() : dialog.dismiss()
    })
    return asked
  }

  test('点通往别的网站的入口并取消', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 })
    const asked = answer(page, false)
    const address = await writeUnsaved(page)
    const download = nav(page).getByRole('button', { name: '下载' })
    const downloadLink = nav(page).getByRole('link', { name: /我的秘书.*AI 秘书/ })
    const entries = [
      siteName(page),
      home(page),
      nav(page).getByRole('link', { name: '我的秘书', exact: true }),
      nav(page).getByRole('link', { name: '每日 AI 新闻' }),
      nav(page).getByRole('link', { name: '账号' }),
      downloadLink,
    ]

    for (const [index, entry] of entries.entries()) {
      if (entry === downloadLink) await download.click()
      await entry.click()

      expect(asked, `第 ${index + 1} 个入口`).toEqual(Array(index + 1).fill('confirm'))
      await expect(page).toHaveURL(address)
      await expect(title(page)).toHaveValue('路上写的')
      await expect(expanded(page)).toHaveCount(0)
      await expect(downloadLink).toBeHidden()
    }
  })

  test('点「登录」并取消', async ({ page, context }) => {
    // The session the login service no longer knows: the header says 「登录」, the post still loads.
    await signIn(context, 'author', { session: 'expired' })
    await page.setViewportSize({ width: 1280, height: 800 })
    const asked = answer(page, false)
    const address = await writeUnsaved(page)

    await nav(page).getByRole('link', { name: '登录' }).click()

    expect(asked).toEqual(['confirm'])
    await expect(page).toHaveURL(address)
    await expect(title(page)).toHaveValue('路上写的')
  })

  test('确认离开：点「登录」后带着写作页的网址', async ({ page, context }) => {
    await signIn(context, 'author', { session: 'expired' })
    const asked = answer(page, true)
    const address = await writeUnsaved(page)

    await nav(page).getByRole('link', { name: '登录' }).click()

    await page.waitForURL(/\/login\?next=/)
    expect(asked).toEqual(['confirm'])
    expect(new URL(page.url()).searchParams.get('next')).toBe(address)
  })

  test('手机菜单里的链接', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    const asked = answer(page, false)
    const address = await writeUnsaved(page)

    await page.getByRole('button', { name: '菜单' }).click()
    await nav(page)
      .getByRole('list', { name: '下载' })
      .getByRole('link', { name: '我的秘书' })
      .click()

    expect(asked).toEqual(['confirm'])
    await expect(page).toHaveURL(address)
    await expect(title(page)).toHaveValue('路上写的')
    await expect(expanded(page)).toHaveCount(0)
  })

  // The site name unloads the page; 「博客」 changes page inside the application.
  for (const { entry, link, destination } of [
    { entry: 'curryxu', link: siteName, destination: 'https://curryxu.com/' },
    { entry: '博客', link: home, destination: '/' },
  ]) {
    test(`确认离开：点「${entry}」后稿子还在本机`, async ({ page, context }) => {
      const asked = answer(page, true)
      const address = await writeUnsaved(page)

      await link(page).click()

      await expect(page).toHaveURL(destination)
      if (entry === 'curryxu') await expect(page.getByText('占位页')).toBeVisible()
      expect(asked).toEqual(['confirm'])

      await page.goBack()
      await expect(page).toHaveURL(address)
      const recover = button(page, '恢复')
      await expect
        .poll(async () => (await recover.count()) > 0 || (await title(page).inputValue()) !== '')
        .toBe(true)
      await expect(expanded(page)).toHaveCount(0)
      if (await recover.count()) await recover.click()
      await expect(title(page)).toHaveValue('路上写的')

      await closeUnsaved(context, page)
      const again = await context.newPage()
      await again.goto(address)
      await button(again, '恢复').click()
      await expect(title(again)).toHaveValue('路上写的')
      await expect(status(again)).toContainText('已保存')
    })
  }
})
