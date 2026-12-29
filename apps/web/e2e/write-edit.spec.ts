/** Writing and saving a post on /write/edit (post-authoring), against the real authoring API. */
import { randomUUID } from 'node:crypto'
import { expect, test, type Locator, type Page } from '@playwright/test'
import { refreshCount, resetFakeAuth, signIn } from './auth'
import { clearPosts, clearWorkingCopies, setSavedAt } from './seed'

const POSTS = '/api/v1/admin/posts'
const UUID = '[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}'
const NEW_ADDRESS = new RegExp(`/write/edit\\?id=${UUID}&new=1$`)

type Saved = { id: string; title: string; summary: string; bodyMarkdown: string }

const field = (page: Page, name: string) => page.getByRole('textbox', { name })
const body = (page: Page) => field(page, '正文（Markdown）')
const status = (page: Page) => page.getByRole('status')
const idOf = (page: Page) => new URL(page.url()).searchParams.get('id')

/** Reads through the page, so that the browser adds the login cookie. */
const read = <T>(page: Page, path: string) =>
  page.evaluate(
    async (url) => (await (await fetch(url)).json()) as unknown,
    `${POSTS}${path}`,
  ) as Promise<T>

const total = async (page: Page) => (await read<{ total: number }>(page, '')).total
const saved = (page: Page) => read<Saved>(page, `/${idOf(page)}`)

async function openNew(page: Page) {
  await page.goto('/write/edit')
  await expect(field(page, '标题')).toBeVisible()
  await expect(page).toHaveURL(NEW_ADDRESS)
}

async function save(page: Page) {
  await page.getByRole('button', { name: '保存草稿' }).click()
  await expect(status(page)).toContainText('已保存')
}

/** A real paste, through the browser's clipboard. */
async function paste(page: Page, target: Locator, text: string) {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.evaluate((value) => navigator.clipboard.writeText(value), text)
  await target.focus()
  await page.keyboard.press('ControlOrMeta+V')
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

test.describe('编辑页的新建与载入', () => {
  test('首次保存前后刷新', async ({ page }) => {
    await page.goto('/write')
    await page.getByRole('link', { name: '写新文章' }).click()
    await expect(page).toHaveURL(NEW_ADDRESS)
    const id = idOf(page)
    await page.reload()
    await expect(field(page, '标题')).toBeVisible()
    expect(idOf(page)).toBe(id)

    await field(page, '标题').fill('开头')
    await save(page)
    await expect(page).toHaveURL(new RegExp(`/write/edit\\?id=${id}$`))
    await page.reload()

    await expect(field(page, '标题')).toHaveValue('开头')
    expect(await total(page)).toBe(1)
  })

  test('什么都不填', async ({ page }) => {
    await openNew(page)
    await page.reload()
    await expect(field(page, '标题')).toHaveValue('')
    await expect(page).toHaveURL(NEW_ADDRESS)

    await page.goto('/write')

    await expect(page.getByText('还没有文章')).toBeVisible()
  })

  test('编辑页的新建与载入_保存后去首页再后退，还是同一篇', async ({ page }) => {
    await openNew(page)
    const id = idOf(page)
    await field(page, '标题').fill('开头')
    await save(page)

    await page
      .getByRole('navigation', { name: '主导航' })
      .getByRole('link', { name: '博客' })
      .click()
    await expect(page).toHaveURL('/')
    await expect(page.getByRole('textbox')).toHaveCount(0)
    await page.goBack()

    await expect(field(page, '标题')).toHaveValue('开头')
    await expect(page).toHaveURL(new RegExp(`/write/edit\\?id=${id}$`))
    expect(await total(page)).toBe(1)
  })

  test('编辑页的新建与载入_没保存就去首页再后退，编号不变', async ({ page }) => {
    await openNew(page)
    const id = idOf(page)

    await page
      .getByRole('navigation', { name: '主导航' })
      .getByRole('link', { name: '博客' })
      .click()
    await expect(page).toHaveURL('/')
    await expect(page.getByRole('textbox')).toHaveCount(0)
    await page.goBack()

    await expect(field(page, '标题')).toHaveValue('')
    await expect(page).toHaveURL(new RegExp(`/write/edit\\?id=${id}&new=1$`))
    await field(page, '标题').fill('接着写')
    await save(page)
    await expect(page).toHaveURL(new RegExp(`/write/edit\\?id=${id}$`))
    expect(await total(page)).toBe(1)
  })

  test('文章不存在', async ({ page }) => {
    await page.goto(`/write/edit?id=${randomUUID()}`)

    await expect(page.getByText('文章不存在')).toBeVisible()
    await expect(page.locator('main a[href="/write"]')).toBeVisible()
    await expect(page.getByRole('textbox')).toHaveCount(0)
  })
})

test.describe('新建重试不产生重复草稿', () => {
  test('新建成功但响应丢失', async ({ page }) => {
    await openNew(page)
    let lost = 0
    await page.route(`**${POSTS}`, async (route) => {
      if (route.request().method() !== 'POST' || lost > 0) return route.fallback()
      lost += 1
      await route.fetch()
      await route.abort()
    })
    await field(page, '标题').fill('写到一半')
    await expect(status(page)).toHaveText('保存失败')
    expect(lost).toBe(1)

    await field(page, '标题').fill('写完了')
    await expect(status(page)).toContainText('已保存')

    expect(await total(page)).toBe(1)
    expect((await saved(page)).title).toBe('写完了')
  })
})

test.describe('自动保存与手动保存', () => {
  test('停止输入后自动保存', async ({ page }) => {
    await openNew(page)
    await body(page).fill('正文')
    await expect(status(page)).toHaveText('尚未保存')

    await expect(status(page)).toHaveText(/已保存 \d{2}:\d{2}$/)

    expect((await saved(page)).bodyMarkdown).toBe('正文')
  })

  test('保存途中继续输入', async ({ page }) => {
    await openNew(page)
    await field(page, '标题').fill('标题')
    await save(page)
    let release = () => {}
    const held = new Promise<void>((resolve) => {
      release = resolve
    })
    let puts = 0
    await page.route(`**${POSTS}/*`, async (route) => {
      if (route.request().method() === 'PUT' && ++puts === 1) await held
      await route.fallback()
    })
    await body(page).fill('前面')
    await expect(status(page)).toHaveText('保存中')
    await body(page).pressSequentially('后续')
    release()

    await expect(status(page)).toContainText('已保存')
    await expect(body(page)).toHaveValue('前面后续')
    expect((await saved(page)).bodyMarkdown).toBe('前面后续')
    expect(puts).toBe(2)
  })
})

test.describe('写作页面静默续期', () => {
  test('续期后继续保存', async ({ page, context }) => {
    await openNew(page)
    await resetFakeAuth()
    await signIn(context, 'author', { access: 'expired' })
    const visited: string[] = []
    page.on('framenavigated', (frame) => visited.push(frame.url()))
    await field(page, '标题').fill('过期后写的')
    await expect(status(page)).toContainText('已保存')

    expect(await refreshCount()).toBe(1)
    expect((await saved(page)).title).toBe('过期后写的')
    await expect(field(page, '标题')).toHaveValue('过期后写的')
    // Only the mark of a new post left the address; the page was not loaded again.
    expect(visited.every((url) => url.includes(`/write/edit?id=${idOf(page)}`))).toBe(true)
  })
})

test.describe('未过两步验证时给链接', () => {
  test('关闭两步验证后', async ({ page, context }) => {
    await openNew(page)
    await resetFakeAuth()
    await signIn(context, 'no-mfa', { access: 'expired' })
    await field(page, '标题').fill('还没保存')

    const notice = page.locator('main').getByRole('alert')
    await expect(notice).toContainText('需要两步验证')
    expect(await refreshCount()).toBe(1)
    await expect(notice.getByRole('link')).toHaveAttribute('href', /\/login\?mfa=1&next=/)
    await expect(field(page, '标题')).toHaveValue('还没保存')
  })
})

test.describe('身份无法确认时可重试', () => {
  test('续期接口出错', async ({ page, context }) => {
    await openNew(page)
    await signIn(context, 'author', { access: 'expired', session: 'down' })
    await field(page, '标题').fill('还没保存')

    const notice = page.locator('main').getByRole('alert')
    await expect(notice).toContainText('暂时无法确认身份')
    await expect(notice.getByRole('button', { name: '重试' })).toBeVisible()
    await expect(page.locator('main a[href*="/login"]')).toHaveCount(0)
    await expect(field(page, '标题')).toHaveValue('还没保存')

    await signIn(context, 'author')
    await notice.getByRole('button', { name: '重试' }).click()
    await expect(status(page)).toContainText('已保存')
  })
})

test.describe('保存状态与错误提示', () => {
  test('空白文章点保存草稿', async ({ page }) => {
    await openNew(page)
    await page.getByRole('button', { name: '保存草稿' }).click()

    await expect(page.locator('main').getByRole('alert')).toHaveText('先写点内容再保存')
    expect(await total(page)).toBe(0)
    await field(page, '标题').fill('写了')
    await expect(page.locator('main').getByRole('alert')).toHaveCount(0)
  })

  test('保存时间不是今天就带日期', async ({ page }) => {
    await openNew(page)
    await field(page, '标题').fill('旧的一篇')
    await save(page)
    await expect(status(page)).toHaveText(/已保存 \d{2}:\d{2}$/)
    setSavedAt(idOf(page)!, '2026-12-02T16:05:00Z')
    await page.reload()

    await expect(status(page)).toHaveText('✓ 已保存 2026-12-03 00:05')
  })

  test('断网时保存', async ({ page, context }) => {
    await openNew(page)
    await context.setOffline(true)
    await field(page, '标题').fill('路上写的')
    await page.getByRole('button', { name: '保存草稿' }).click()

    await expect(page.locator('main').getByRole('alert')).toContainText('保存失败：网络断开了')
    await expect(field(page, '标题')).toHaveValue('路上写的')
    await context.setOffline(false)

    await expect(status(page)).toContainText('已保存')
    expect((await saved(page)).title).toBe('路上写的')
  })
})

test.describe('身份不够时的页面', () => {
  test('编辑途中失去权限', async ({ page, context }) => {
    await openNew(page)
    await signIn(context, 'no-mfa')
    await field(page, '标题').fill('还没保存')

    const notice = page.locator('main').getByRole('alert')
    await expect(notice).toContainText('需要两步验证')
    await expect(notice.getByRole('link')).toHaveAttribute('href', /\/login\?mfa=1&next=/)
    await expect(field(page, '标题')).toHaveValue('还没保存')
  })

  test('身份不够时的页面_不是作者打开新文章', async ({ page, context }) => {
    await signIn(context, 'stranger')
    await page.goto('/write/edit')

    await expect(page.locator('main')).toHaveText('编辑文章这个账号没有写作权限回到博客首页')
    await expect(page).toHaveURL(NEW_ADDRESS)
  })

  test('不是作者', async ({ page, context }) => {
    await openNew(page)
    await field(page, '标题').fill('秘密草稿')
    await save(page)
    const existing = idOf(page)
    await signIn(context, 'stranger')

    for (const id of [existing, randomUUID()]) {
      await page.goto(`/write/edit?id=${id}`)
      await expect(page.locator('main')).toHaveText('编辑文章这个账号没有写作权限回到博客首页')
    }
  })
})

test.describe('输入内容里存不进去的字符', () => {
  test('输入内容里存不进去的字符_粘贴两行标题', async ({ page }) => {
    await openNew(page)
    await paste(page, field(page, '标题'), '甲\n乙\t丙')
    await expect(field(page, '标题')).toHaveValue('甲 乙 丙')
    await save(page)

    expect((await saved(page)).title).toBe('甲 乙 丙')
  })

  test('输入内容里存不进去的字符_摘要框按回车', async ({ page }) => {
    await openNew(page)
    await field(page, '摘要').pressSequentially('甲')
    await page.keyboard.press('Enter')
    await field(page, '摘要').pressSequentially('乙')
    await expect(field(page, '摘要')).toHaveValue('甲乙')
    await save(page)

    expect((await saved(page)).summary).toBe('甲乙')
  })

  test('输入内容里存不进去的字符_正文保留换行与制表符', async ({ page }) => {
    await openNew(page)
    await paste(page, body(page), 'if a:\n\tb\0 = 1')
    await save(page)

    expect((await saved(page)).bodyMarkdown).toBe('if a:\n\tb = 1')
  })
})
