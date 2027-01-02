/**
 * A writer's posts on their way through the site owner's review (post-authoring, post-review): the
 * list and the editing page, by keyboard, on narrow screens and for assistive technology.
 */
import { randomUUID } from 'node:crypto'
import AxeBuilder from '@axe-core/playwright'
import {
  expect,
  test,
  type APIRequestContext,
  type BrowserContext,
  type Page,
} from '@playwright/test'
import { resetFakeAuth, setAccount, signIn } from './auth'
import { approve, expectApprovalRefused, giveBack } from './reviews'
import {
  addWriter,
  clearAuthors,
  clearPosts,
  clearWorkingCopies,
  openWriting,
  removeWriter,
  seedAuthor,
} from './seed'
import { expectTapTarget } from './tap'

const POSTS = '/api/v1/admin/posts'
const WAITING = '正在等待审核，要修改请先撤回'
const STOPPED = '刚才没有提交。看过原因后，再点一次「提交审核」。'
const REASON = '请注明出处。\n第二段的 <b>数字</b> 也要写来源。'

const field = (page: Page, name: string) => page.getByRole('textbox', { name })
const heading = (page: Page) => page.getByRole('heading', { level: 1 })
const button = (page: Page, name: string) =>
  page.locator('main').getByRole('button', { name, exact: true })
const dialog = (page: Page) => page.getByRole('dialog')
const rows = (page: Page) => page.getByRole('main').getByRole('listitem')

/** Everything that can be written into, each of which has to be locked while the post waits. */
const INPUTS = ['标题', '摘要', '标签', '地址', '正文（Markdown）']
async function expectLocked(page: Page, locked: boolean) {
  for (const name of INPUTS) {
    await expect(field(page, name)).toBeEditable({ editable: !locked })
  }
  for (const name of ['中文', 'English']) {
    await expect(page.getByRole('radio', { name })).toBeEnabled({ enabled: !locked })
  }
  await expect(button(page, '插入图片')).toBeEnabled({ enabled: !locked })
}

async function act(page: Page, name: string) {
  await button(page, name).click()
  await dialog(page).getByRole('button', { name, exact: true }).click()
  await expect(dialog(page)).toHaveCount(0)
}

/** What is asked before the action is done; cancelled again. */
async function expectAsked(page: Page, name: string, lines: string[], not: string[] = []) {
  await button(page, name).click()
  for (const line of lines) await expect(dialog(page)).toContainText(line)
  // The recent posts there are the site owner's alone.
  for (const line of ['curryxu.com', ...not]) await expect(dialog(page)).not.toContainText(line)
  await dialog(page).getByRole('button').first().click()
  await expect(dialog(page)).toHaveCount(0)
}

/** What a reader gets, who is not signed in. */
const visit = (request: APIRequestContext, slug: string) =>
  request.get(`/posts/${slug}/`, { maxRedirects: 0 })

/** Creates a complete post through the writer's API. */
async function create(page: Page, title: string, slug: string): Promise<string> {
  const id = randomUUID()
  const made = await page.request.post(POSTS, {
    headers: { Origin: 'http://localhost:3100' },
    data: { id, title, slug, summary: '示例摘要', bodyMarkdown: '示例正文' },
  })
  expect(made.status()).toBe(201)
  return id
}

async function submit(page: Page, id: string, version = 1) {
  const sent = await page.request.post(`${POSTS}/${id}/submit`, {
    headers: { Origin: 'http://localhost:3100' },
    data: { version },
  })
  expect(sent.status()).toBe(200)
}

const sideways = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)

async function expectAccessible(page: Page): Promise<void> {
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme })
    const { violations } = await new AxeBuilder({ page }).analyze()
    expect(violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')).toEqual([])
  }
  await page.emulateMedia({ colorScheme: 'light' })
}

/** An account for each test: an account may submit only so many times within 24 hours. */
let writer = ''
async function signInWriter(context: BrowserContext) {
  writer = `e2e-writer-${randomUUID()}`
  addWriter(writer)
  await signIn(context, 'writer', { account: writer })
}

// A writer on the list writes only while open writing is on (add-open-writing design D22).
test.beforeAll(() => openWriting(true))
test.afterAll(() => openWriting(false))

/** The profile the site owner approves along with a post. */
const seedProfile = () => seedAuthor({ userId: writer, handle: 'sample', name: '示例作者' })

test.beforeEach(async ({ context }) => {
  clearPosts()
  clearWorkingCopies()
  await resetFakeAuth()
  await signInWriter(context)
})

test.afterEach(async () => {
  clearPosts()
  clearWorkingCopies()
  clearAuthors()
  removeWriter(writer)
  await resetFakeAuth()
})

test('提交、撤回、退回、再提交、通过', async ({ page, request }) => {
  seedAuthor({ userId: writer, handle: 'linyi', name: '林一' })
  await page.goto('/write/edit')
  await field(page, '标题').fill('示例：第一稿')
  await field(page, '摘要').fill('示例摘要')
  await field(page, '地址').fill('reviewed')
  await field(page, '正文（Markdown）').fill('示例正文')
  await expect(button(page, '发布')).toHaveCount(0)

  // 提交：还没保存的字先存好，再提交
  await button(page, '提交审核').click()
  await expect(dialog(page)).toContainText('提交后要等站长通过才公开，等待期间不能改')
  await expect(dialog(page)).toContainText(
    '通过后，所有人都能在博客首页和 /posts/reviewed/ 看到它，不用登录',
  )
  await expect(dialog(page)).toContainText('会写着你的笔名「林一」')
  await expect(dialog(page)).not.toContainText('原因会删掉')
  await dialog(page).getByRole('button', { name: '提交审核', exact: true }).click()
  await expect(page.getByText(WAITING)).toBeVisible()
  await expect(page.getByText('已提交，站长通过后才会公开。')).toBeVisible()
  await expect(heading(page)).toBeFocused()
  await expectLocked(page, true)
  await expect(button(page, '保存草稿')).toHaveCount(0)
  expect((await visit(request, 'reviewed')).status()).toBe(404)

  // 撤回后能改，再提交
  await expectAsked(page, '撤回', ['撤回不会退还提交次数'])
  await act(page, '撤回')
  await expect(page.getByText('已撤回，现在可以修改。')).toBeVisible()
  await expectLocked(page, false)
  await field(page, '标题').fill('示例：第二稿')
  await act(page, '提交审核')
  await expect(page.getByText(WAITING)).toBeVisible()

  // 站长退回：列表与编辑页都有原因，原因是纯文字
  await giveBack('示例：第二稿', REASON)
  await page.goto('/write')
  await expect(rows(page).filter({ hasText: '示例：第二稿' })).toContainText('需要修改')
  const reason = page.getByText('请注明出处。')
  await expect(reason).toHaveText(REASON, { useInnerText: true })
  await rows(page).filter({ hasText: '示例：第二稿' }).getByRole('link').click()
  await expect(page.getByRole('heading', { level: 2, name: '需要修改' })).toBeVisible()
  await expect(reason).toHaveText(REASON, { useInnerText: true })
  await expectLocked(page, false)

  // 改好再提交，原因消失；通过后匿名能打开
  await expectAsked(page, '提交审核', ['再次提交后，上一次退回的原因会删掉'])
  await expect(page.getByText(STOPPED)).toHaveCount(0)
  await field(page, '标题').fill('示例：第三稿')
  await act(page, '提交审核')
  await expect(page.getByText(WAITING)).toBeVisible()
  await expect(reason).toHaveCount(0)
  expect((await visit(request, 'reviewed')).status()).toBe(404)
  await approve('示例：第三稿')
  const open = await visit(request, 'reviewed')
  expect(open.status()).toBe(200)
  expect(await open.text()).toContain('示例：第三稿')
  await page.goto('/write')
  await expect(rows(page).filter({ hasText: '示例：第三稿' })).toContainText('已发布')
})

test('还没有作者资料的人提交：确认框不说会署名，公开后也没有署名', async ({ page, request }) => {
  const id = await create(page, '示例：没有署名', 'nameless')
  await page.goto(`/write/edit?id=${id}`)
  await expect(heading(page)).toBeVisible()
  await expectAsked(page, '提交审核', ['/posts/nameless/ 看到它，不用登录'], ['笔名'])

  await act(page, '提交审核')
  await expect(page.getByText(WAITING)).toBeVisible()
  // 没有资料时通过不了；有了资料才通过，之后没了资料的文章没有署名
  await expectApprovalRefused('示例：没有署名')
  expect((await request.get('/api/v1/posts/nameless')).status()).toBe(404)
  seedProfile()
  await approve('示例：没有署名')
  clearAuthors()
  const public_ = await request.get('/api/v1/posts/nameless')
  expect(await public_.json()).toMatchObject({ author: null })
})

test('两个窗口：旧窗口只看过第一次的原因，再提交前先看到第二次的', async ({
  page,
  context,
  request,
}) => {
  const title = '示例：两个窗口'
  const second = '第二次：标题太长。'
  seedProfile()
  const id = await create(page, title, 'two-windows')
  await submit(page, id)
  await giveBack(title, '第一次：请注明出处。')

  const old = await context.newPage()
  await old.setViewportSize({ width: 390, height: 700 })
  for (const each of [old, page]) {
    await each.goto(`/write/edit?id=${id}`)
    await expect(each.getByText('第一次：请注明出处。')).toBeVisible()
  }
  await act(page, '提交审核')
  await expect(page.getByText(WAITING)).toBeVisible()
  await giveBack(title, second)

  // 旧窗口还是第一次退回的样子；手机上按钮在底部，原因在最上面
  await old.bringToFront()
  await field(old, '正文（Markdown）').fill('旧窗口里改的正文')
  await act(old, '提交审核')
  const note = old.getByRole('group', { name: '需要修改' })
  await expect(note).toBeFocused()
  await expect(note).toBeInViewport({ ratio: 1 })
  await expect(note).toContainText(second)
  await expect(note).toHaveAccessibleDescription(`${STOPPED} ${second}`)
  await expect(old.getByText('第一次：请注明出处。')).toHaveCount(0)
  await expect(old.getByText('已提交，站长通过后才会公开。')).toHaveCount(0)
  await expect(field(old, '正文（Markdown）')).toHaveValue('旧窗口里改的正文')
  await expectAccessible(old)
  const now = await page.request.get(`${POSTS}/${id}`)
  expect(((await now.json()) as { review: object }).review).toMatchObject({
    state: 'returned',
    reason: second,
  })

  await act(old, '提交审核')
  await expect(old.getByText(WAITING)).toBeVisible()
  await expect(old.getByText(STOPPED)).toHaveCount(0)
  await approve(title)
  expect(await (await visit(request, 'two-windows')).text()).toContain('旧窗口里改的正文')
})

test('两个窗口改得不一样：先看到这一次的原因，用键盘选一版，再提交', async ({ page, context }) => {
  seedProfile()
  const id = await create(page, '示例：两处都改', 'both-changed')
  await submit(page, id)
  await giveBack('示例：两处都改', '第一次：请注明出处。')
  const old = await context.newPage()
  await old.setViewportSize({ width: 390, height: 700 })
  for (const each of [old, page]) {
    await each.goto(`/write/edit?id=${id}`)
    await expect(each.getByText('第一次：请注明出处。')).toBeVisible()
  }
  await field(page, '标题').fill('示例：别处写的')
  await act(page, '提交审核')
  await expect(page.getByText(WAITING)).toBeVisible()
  await giveBack('示例：别处写的', '第二次：标题太长。')

  await old.bringToFront()
  await field(old, '标题').fill('示例：我写的')
  await act(old, '提交审核')
  const note = old.getByRole('group', { name: '需要修改' })
  await expect(note).toBeFocused()
  await expect(note).toBeInViewport({ ratio: 1 })
  await expect(note).toContainText('第二次：标题太长。')
  await expect(note).toContainText(STOPPED)
  await expect(old.getByText('第一次：请注明出处。')).toHaveCount(0)
  await expectAccessible(old)

  await old.keyboard.press('Tab')
  await expect(button(old, '用本机内容覆盖')).toBeFocused()
  await old.keyboard.press('Enter')
  await expect(button(old, '用本机内容覆盖')).toHaveCount(0)
  await expect(note).toContainText('第二次：标题太长。')
  await expect(field(old, '标题')).toHaveValue('示例：我写的')
  await act(old, '提交审核')
  await expect(old.getByText(WAITING)).toBeVisible()
  await approve('示例：我写的')
})

test('别处已经提交，这里还有没保存的字：写明撤回以后才能保存，撤回后照常存上', async ({ page }) => {
  const id = await create(page, '示例：没存上的字', 'held-back')
  await page.setViewportSize({ width: 390, height: 700 })
  await page.goto(`/write/edit?id=${id}`)
  await expect(field(page, '标题')).toBeEditable()
  await submit(page, id)

  await field(page, '标题').fill('示例：又改了标题')
  const later = page.getByText('撤回以后才能保存')
  await expect(later).toBeVisible()
  await expect(field(page, '标题')).toHaveValue('示例：又改了标题')
  expect(await sideways(page)).toBe(0)
  await expectAccessible(page)

  await act(page, '撤回')
  await expect(later).toHaveCount(0)
  await expect(page.locator('main').getByText(/已保存/)).toBeVisible()
  await expect(field(page, '标题')).toHaveValue('示例：又改了标题')
})

test('已发布文章的修改被退回：放弃修改写明原因一起删掉，下线不提 curryxu.com', async ({ page }) => {
  seedProfile()
  const id = await create(page, '示例：改过的', 'returned-change')
  await submit(page, id)
  await approve('示例：改过的')
  await page.goto(`/write/edit?id=${id}`)
  await expect(button(page, '提交审核')).toBeDisabled()
  await field(page, '标题').fill('示例：又改过的')
  await act(page, '提交审核')
  await expect(page.getByText(WAITING)).toBeVisible()
  await giveBack('示例：又改过的', REASON)
  await page.goto(`/write/edit?id=${id}`)

  await expectAsked(page, '提交审核', ['不用登录', '上一次退回的原因会删掉'])
  await expectAsked(page, '放弃修改', ['站长写的原因也会一起删掉'])
  await expectAsked(page, '下线', ['博客首页和文章地址都看不到它'])
})

test('撤回时站长已经通过：说明已公开，不说已撤回', async ({ page }) => {
  seedProfile()
  const id = await create(page, '示例：抢先通过', 'approved-first')
  await submit(page, id)
  await page.goto(`/write/edit?id=${id}`)
  await expect(page.getByText(WAITING)).toBeVisible()
  await approve('示例：抢先通过')

  await act(page, '撤回')

  await expect(page.getByText('撤回之前站长已经通过，读者现在能看到。')).toBeVisible()
  await expect(page.getByText('已撤回')).toHaveCount(0)
  await expect(page.locator('main').getByRole('alert')).toHaveCount(0)
  await expect(heading(page)).toHaveText('修改已发布的文章')
  await expect(page.getByRole('link', { name: '查看文章' })).toHaveAttribute(
    'href',
    '/posts/approved-first/',
  )
})

test('已发布文章的修改在等待审核：列表写明，能下线，读者一直看旧版', async ({ page, request }) => {
  seedProfile()
  const id = await create(page, '示例：旧标题', 'changed')
  await submit(page, id)
  await approve('示例：旧标题')
  await page.goto(`/write/edit?id=${id}`)
  await expect(button(page, '提交审核')).toBeDisabled()
  await field(page, '标题').fill('示例：新标题')
  await expect(page.getByText('站长通过后才会换成这里的内容')).toBeVisible()
  await act(page, '提交审核')
  await expect(page.getByText(WAITING)).toBeVisible()
  expect(await (await visit(request, 'changed')).text()).toContain('示例：旧标题')

  await page.goto('/write')
  const row = rows(page).filter({ hasText: '示例：新标题' })
  await expect(row).toContainText('已发布')
  await expect(row).toContainText('修改等待审核')
  await row.getByRole('link', { name: '查看' }).click()
  await button(page, '下线').click()
  await expect(dialog(page)).toContainText('正在等待审核的修改会一起撤回')
  await dialog(page).getByRole('button', { name: '下线', exact: true }).click()

  await expect(page.getByText('已下线')).toBeVisible()
  await expect(button(page, '提交审核')).toBeEnabled()
  expect((await visit(request, 'changed')).status()).toBe(404)
})

test('只用键盘提交与撤回', async ({ page }) => {
  const id = await create(page, '示例：只用键盘', 'by-keyboard')
  await page.goto(`/write/edit?id=${id}`)
  await expect(field(page, '标题')).toBeEditable()

  async function press(name: string) {
    for (let i = 0; i < 60; i += 1) {
      await page.keyboard.press('Tab')
      if (await button(page, name).evaluate((each) => each === document.activeElement)) break
    }
    await expect(button(page, name)).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(dialog(page)).toBeVisible()
    // 先到取消，再到确认
    const yes = dialog(page).getByRole('button', { name, exact: true })
    for (let i = 0; i < 3 && !(await yes.evaluate((e) => e === document.activeElement)); i += 1) {
      await page.keyboard.press('Tab')
    }
    await page.keyboard.press('Enter')
    await expect(dialog(page)).toHaveCount(0)
    await expect(heading(page)).toBeFocused()
  }

  await press('提交审核')
  await expect(page.getByText(WAITING)).toBeVisible()
  await press('撤回')
  await expect(field(page, '标题')).toBeEditable()
})

for (const width of [320, 390, 1280]) {
  test(`${width}px：三种审核状态的列表与编辑页、确认框，axe 与点按范围`, async ({ page }) => {
    const ids = {
      waiting: await create(page, '示例：等待审核的一篇', 'waiting'),
      returned: await create(page, `示例：${'ALongTitle'.repeat(6)}`, 'returned'),
      draft: await create(page, '示例：还没提交的草稿', 'draft'),
    }
    await submit(page, ids.waiting)
    await submit(page, ids.returned)
    await giveBack(
      `示例：${'ALongTitle'.repeat(6)}`,
      `${REASON}\nhttps://example.com/${'a'.repeat(80)}`,
    )
    await page.setViewportSize({ width, height: 800 })

    await page.goto('/write')
    await expect(page.getByText('需要修改')).toBeVisible()
    expect(await sideways(page)).toBe(0)
    await expectAccessible(page)

    for (const [id, name, text] of [
      [ids.waiting, '撤回', WAITING],
      [ids.returned, '提交审核', '需要修改'],
      [ids.draft, '提交审核', '还没提交'],
    ] as const) {
      await page.goto(`/write/edit?id=${id}`)
      await expect(button(page, name)).toBeVisible()
      if (id !== ids.draft) await expect(page.getByText(text)).toBeVisible()
      expect(await sideways(page)).toBe(0)
      await expectTapTarget(page, button(page, name))
      await expectAccessible(page)
      await button(page, name).click()
      await expect(dialog(page)).toBeVisible()
      expect(await sideways(page)).toBe(0)
      await expectAccessible(page)
    }
  })
}

test('英文界面 320px：列表、等待审核与被退回的编辑页没有中文', async ({ context, page }) => {
  await setAccount({ language: 'en' })
  await signIn(context, 'writer', { account: writer })
  const [waiting, returned] = [
    await create(page, 'Sample waiting', 'waiting'),
    await create(page, 'Sample returned', 'returned'),
  ]
  await submit(page, waiting)
  await submit(page, returned)
  await giveBack('Sample returned', 'Please name your sources.')
  await page.setViewportSize({ width: 320, height: 640 })

  await page.goto('/write')
  await expect(rows(page).filter({ hasText: 'Sample waiting' })).toContainText('Waiting for review')
  await expect(rows(page).filter({ hasText: 'Sample returned' })).toContainText('Changes needed')
  await expect(page.getByRole('link', { name: 'View', exact: true })).toHaveCount(1)
  expect(await sideways(page)).toBe(0)
  await expectAccessible(page)

  for (const [id, name] of [
    [waiting, 'Withdraw'],
    [returned, 'Submit for review'],
  ] as const) {
    await page.goto(`/write/edit?id=${id}`)
    await button(page, name).click()
    await expect(dialog(page)).toBeVisible()
    expect(await sideways(page)).toBe(0)
    // 「中文」是语言的名字，不翻译
    const text = (await page.locator('main').innerText()).replaceAll('中文', '')
    expect(text).not.toMatch(/[\u4e00-\u9fff]/)
    await expectAccessible(page)
  }
})
