/**
 * Tag text not added yet when a confirmation is asked for (post-authoring / 编辑标签). Composing
 * needs a real input method, driven here through the browser's debugging protocol.
 */
import { expect, test, type Page } from '@playwright/test'
import { randomUUID } from 'node:crypto'
import { signIn } from './auth'
import { clearPosts, clearWorkingCopies } from './seed'

const ORIGIN = 'http://localhost:3100'
const POSTS = `${ORIGIN}/api/v1/admin/posts`
const CONTENT = { title: '示例', summary: '一句话', bodyMarkdown: '正文' }

test.beforeEach(async ({ context }) => {
  clearPosts()
  clearWorkingCopies()
  await signIn(context, 'author')
})

test.afterAll(() => {
  clearPosts()
  clearWorkingCopies()
})

const button = (page: Page, name: string) =>
  page.locator('main').getByRole('button', { name, exact: true })
const answer = (page: Page, name: string) =>
  page.getByRole('dialog').getByRole('button', { name, exact: true })
const tagInput = (page: Page) => page.getByRole('textbox', { name: '标签', exact: true })
const chips = (page: Page) => page.getByRole('button', { name: /^删除标签 / }).allTextContents()

/** A post of the author's, made through the API, and opened in the editor. */
async function open(page: Page, state: 'draft' | 'published' | 'changed') {
  const id = randomUUID()
  const headers = { Origin: ORIGIN }
  const content = { ...CONTENT, slug: 'my-post' }
  const created = await page.request.post(POSTS, { headers, data: { id, ...content } })
  expect(created.status()).toBe(201)
  if (state !== 'draft') {
    const data = { version: 1 }
    const published = await page.request.post(`${POSTS}/${id}/publish`, { headers, data })
    expect(published.status()).toBe(200)
  }
  if (state === 'changed') {
    const data = { ...content, version: 2, title: '改过的示例' }
    expect((await page.request.put(`${POSTS}/${id}`, { headers, data })).status()).toBe(200)
  }
  await page.goto(`/write/edit?id=${id}`)
  await expect(tagInput(page)).toBeEditable()
}

/** As on an iPhone: tapping a button leaves the focus in the input. */
const keepsFocus = (page: Page) =>
  page.evaluate(() => {
    document.addEventListener(
      'mousedown',
      (event) => {
        if ((event.target as Element).closest('button')) event.preventDefault()
      },
      true,
    )
  })

type Kind = 'typed' | 'composed' | 'composing' | 'never-ended'

async function write(page: Page, kind: Kind) {
  const input = tagInput(page)
  await input.focus()
  const keyboard = await page.context().newCDPSession(page)
  const compose = () =>
    keyboard.send('Input.imeSetComposition', {
      text: 'shili',
      selectionStart: 5,
      selectionEnd: 5,
    })
  if (kind === 'composed' || kind === 'composing') await compose()
  // An engine that starts composing and never says it ended.
  if (kind === 'never-ended') await input.dispatchEvent('compositionstart')
  if (kind !== 'composing') await keyboard.send('Input.insertText', { text: '示例' })
}

const publicTags = async (page: Page) => {
  const response = await page.request.get(`${process.env['API_BASE_URL']}/posts/my-post`)
  expect(response.status()).toBe(200)
  return ((await response.json()) as { tags: string[] }).tags
}

/** The letters are where they were, the keyboard is back on them, and they can still be added. */
async function expectKept(page: Page, text: string) {
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect(await chips(page)).toEqual([])
  await expect(tagInput(page)).toHaveValue(text)
  await expect(tagInput(page)).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('button', { name: `删除标签 ${text}` })).toBeVisible()
}

test.describe('编辑标签：没加的文字与「发布」', () => {
  for (const kind of ['typed', 'composed', 'composing', 'never-ended'] as const) {
    for (const stays of [true, false]) {
      test(`${kind}，焦点${stays ? '留在输入框' : '移走'}`, async ({ page }) => {
        await open(page, 'draft')
        if (stays) await keepsFocus(page)
        await write(page, kind)
        // Half-composed letters go with the focus when it leaves the input for the button.
        const kept = stays && (kind === 'composing' || kind === 'never-ended')
        const text = kind === 'composing' ? 'shili' : '示例'

        await button(page, '发布').click()
        await expect(page.getByRole('dialog')).toBeVisible()
        expect(await chips(page)).toEqual(kept ? [] : [`${text}×`])
        await expect(tagInput(page)).toHaveValue(kept ? text : '')
        await answer(page, '发布').click()

        await expect(page.getByText('已发布，读者现在能看到。')).toBeVisible()
        expect(await publicTags(page)).toEqual(kept ? [] : [text])
        if (kept) await expectKept(page, text)
      })
    }
  }
})

test.describe('编辑标签：别的确认框也不添加组字中的文字', () => {
  const cases = [
    { from: 'changed', ask: '更新', agree: '更新', cancel: '先不更新' },
    { from: 'published', ask: '下线', agree: '下线', cancel: '先不下线' },
    { from: 'changed', ask: '放弃修改', agree: '放弃修改', cancel: '先不放弃' },
    { from: 'draft', ask: '删除草稿', agree: '删除草稿', cancel: '先不删' },
  ] as const

  for (const { from, ask, agree, cancel } of cases) {
    test(`${ask}：取消后文字还在，能接着添加`, async ({ page }) => {
      await open(page, from)
      await keepsFocus(page)
      await write(page, 'composing')

      await button(page, ask).click()
      await expect(page.getByRole('dialog')).toBeVisible()
      expect(await chips(page)).toEqual([])
      await answer(page, cancel).click()

      await expectKept(page, 'shili')
    })

    test(`${ask}：确认后照常完成`, async ({ page }) => {
      await open(page, from)
      await keepsFocus(page)
      await write(page, 'composing')

      await button(page, ask).click()
      await answer(page, agree).click()

      await expect(page.getByRole('dialog')).toHaveCount(0)
      if (ask === '删除草稿') return expect(page).toHaveURL(`${ORIGIN}/write`)
      if (ask === '更新') {
        await expect(page.getByText('已更新，读者现在看到的是新内容。')).toBeVisible()
        expect(await publicTags(page)).toEqual([])
      }
      if (ask === '下线') await expect(button(page, '发布')).toBeVisible()
      if (ask === '放弃修改') {
        await expect(page.getByRole('textbox', { name: '标题', exact: true })).toHaveValue('示例')
      }
      expect(await chips(page)).toEqual([])
    })
  }
})
