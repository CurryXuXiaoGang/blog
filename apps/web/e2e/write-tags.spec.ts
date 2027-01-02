/**
 * Tag text not added yet when a confirmation is asked for (post-authoring / 编辑标签), and the
 * category buttons (post-authoring / 点选分类标签). Composing needs a real input method, driven
 * here through the browser's debugging protocol.
 */
import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Locator, type Page } from '@playwright/test'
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
async function open(page: Page, state: 'draft' | 'published' | 'changed', field = '标签') {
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
  await expect(page.getByRole('textbox', { name: field, exact: true })).toBeEditable()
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

test.describe('点选分类标签', () => {
  const NAMES = ['AI', '软件', '硬件', '具身智能', '开发工具', '项目管理', '职场', '商业', '生活']

  const group = (page: Page) => page.getByRole('group', { name: '分类', exact: true })
  const category = (page: Page, name: string) =>
    group(page).getByRole('button', { name, exact: true })

  /** What the server has of the post in the address. */
  async function saved(page: Page) {
    const id = new URL(page.url()).searchParams.get('id')!
    const response = await page.request.get(`${POSTS}/${id}`)
    expect(response.status()).toBe(200)
    return (await response.json()) as { tags: string[]; hasUnpublishedChanges: boolean }
  }
  /** Waits for the autosave. */
  const expectSaved = (page: Page, tags: string[]) =>
    expect.poll(async () => (await saved(page)).tags, { timeout: 15_000 }).toEqual(tags)

  /** A colour token as the browser computes it. */
  const token = (page: Page, name: string) =>
    page.evaluate((property) => {
      const probe = document.createElement('div')
      probe.style.color = `var(${property})`
      document.body.append(probe)
      const { color } = getComputedStyle(probe)
      probe.remove()
      return color
    }, name)

  /** Every button, in the order of the names, where it is in the window. */
  const boxes = (buttons: Locator, count = NAMES.length) =>
    Promise.all(
      Array.from({ length: count }, async (_, i) => (await buttons.nth(i).boundingBox())!),
    )

  /**
   * The buttons are big enough and inside their group, and nothing scrolls sideways. Returns where
   * they are, with the group in the middle of the window: a click then has no reason to scroll.
   */
  async function expectFits(page: Page, group: Locator, names: string[]) {
    await expect(group.getByRole('button')).toHaveText(names)
    await group.evaluate((element) => element.scrollIntoView({ block: 'center' }))
    const before = await boxes(group.getByRole('button'))
    const area = (await group.boundingBox())!
    for (const [i, box] of before.entries()) {
      expect(box.width, `${names[i]} 宽`).toBeGreaterThanOrEqual(44)
      expect(box.height, `${names[i]} 高`).toBeGreaterThanOrEqual(44)
      expect(box.x, `${names[i]} 左`).toBeGreaterThanOrEqual(area.x - 0.5)
      expect(box.x + box.width, `${names[i]} 右`).toBeLessThanOrEqual(area.x + area.width + 0.5)
    }
    expect(
      await page.evaluate(() => {
        const { scrollWidth, clientWidth } = document.documentElement
        return scrollWidth <= clientWidth
      }),
    ).toBe(true)
    return before
  }

  /** Clicks one, and expects every button to stay where it was. */
  async function clickInPlace(
    group: Locator,
    name: string,
    pressed: boolean,
    before: Awaited<ReturnType<typeof boxes>>,
  ) {
    const clicked = group.getByRole('button', { name, exact: true })
    await clicked.click()
    await expect(clicked).toHaveAttribute('aria-pressed', String(pressed))
    const after = await boxes(group.getByRole('button'))
    for (const [i, box] of after.entries()) {
      for (const side of ['x', 'y', 'width', 'height'] as const) {
        const moved = Math.abs(box[side] - before[i]![side])
        expect(moved, `点「${name}」后第 ${i + 1} 个按钮的 ${side}`).toBeLessThanOrEqual(0.5)
      }
    }
  }

  test('点一下选上，再点取消', async ({ page }) => {
    await open(page, 'draft')
    const buttons = group(page).getByRole('button')
    await expect(buttons).toHaveCount(NAMES.length)
    for (const [i, name] of NAMES.entries()) {
      await expect(buttons.nth(i)).toHaveAccessibleName(name)
    }
    const software = category(page, '软件')
    await expect(software).toHaveAttribute('aria-pressed', 'false')
    await expect(software).toHaveCSS('background-color', await token(page, '--surface'))
    await expect(software).toHaveCSS('color', await token(page, '--fg-2'))
    await expect(software).toHaveCSS('border-top-color', await token(page, '--border'))
    await expect(software).toHaveCSS('border-top-left-radius', '999px')

    await software.click()
    await expect(software).toHaveAttribute('aria-pressed', 'true')
    await expectSaved(page, ['软件'])

    await page.reload()
    await expect(software).toHaveAttribute('aria-pressed', 'true')
    await software.click()
    await expect(software).toHaveAttribute('aria-pressed', 'false')
    await expectSaved(page, [])
  })

  for (const width of [320, 390, 1280]) {
    test(`${width}px：够大、不超出，选中前后位置不变`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 })
      await open(page, 'draft')
      const before = await expectFits(page, group(page), NAMES)

      const five = ['AI', '软件', '具身智能', '项目管理', '生活']
      for (const name of five) await clickInPlace(group(page), name, true, before)
      for (const name of five) await clickInPlace(group(page), name, false, before)
    })
  }

  test.describe('英文界面', () => {
    test.use({ locale: 'en-US' })

    const ENGLISH = [
      'AI',
      'Software',
      'Hardware',
      'Embodied AI',
      'Developer tools',
      'Project management',
      'Careers',
      'Business',
      'Life',
    ]

    for (const width of [320, 390]) {
      test(`英文界面：点 Software，存的是软件 — ${width}px`, async ({ page }) => {
        await page.setViewportSize({ width, height: 800 })
        await open(page, 'draft', 'Tags')
        const categories = page.getByRole('group', { name: 'Categories', exact: true })
        const before = await expectFits(page, categories, ENGLISH)

        await clickInPlace(categories, 'Software', true, before)

        await expectSaved(page, ['软件'])
      })
    }
  })

  for (const width of [390, 1280]) {
    for (const from of ['顶部', '下面'] as const) {
      test(`已发布的文章，上方多出提示时按钮不动 — ${width}px，页面在${from}`, async ({ page }) => {
        await page.setViewportSize({ width, height: 800 })
        await open(page, 'published')
        const software = category(page, '软件')
        const hardware = category(page, '硬件')
        const tip = page.getByText('读者现在看到的还是旧内容')
        await expect(software).toBeEnabled()
        if (from === '下面') {
          await software.evaluate((element) =>
            window.scrollBy(0, element.getBoundingClientRect().top - 150),
          )
        }
        const scrollY = () => page.evaluate(() => window.scrollY)
        const started = await scrollY()
        if (from === '顶部') expect(started).toBe(0)
        else expect(started).toBeGreaterThan(0)
        await expect(software).toBeInViewport({ ratio: 1 })
        await expect(tip).toHaveCount(0)
        const first = (await software.boundingBox())!
        const second = (await hardware.boundingBox())!
        const click = (box: typeof first) =>
          page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)

        await click(first)
        await expect(software).toHaveAttribute('aria-pressed', 'true')
        await expect(tip).toBeVisible()
        const now = (await software.boundingBox())!
        expect(Math.abs(now.y - first.y)).toBeLessThanOrEqual(0.5)
        expect(Math.abs(now.x - first.x)).toBeLessThanOrEqual(0.5)

        // The next tap, where 「硬件」 was before anything was said above.
        await click(second)
        await expect(hardware).toHaveAttribute('aria-pressed', 'true')

        // Nor does what saving says move it later.
        await expectSaved(page, ['软件', '硬件'])
        await expect(page.getByText(/修改已保存/)).toBeVisible()
        const later = (await software.boundingBox())!
        expect(Math.abs(later.y - first.y)).toBeLessThanOrEqual(0.5)
      })
    }
  }

  test('打开不点就没有未发布的修改', async ({ page }) => {
    await open(page, 'published')
    const address = page.url()
    await page.waitForTimeout(5000)
    await page.goto('/write')
    const row = page.getByRole('main').getByRole('listitem').filter({ hasText: CONTENT.title })
    await expect(row).toContainText('已发布')
    await expect(row).not.toContainText('有未发布的修改')

    await page.goto(address)
    await expect(tagInput(page)).toBeEditable()
    expect((await saved(page)).hasUnpublishedChanges).toBe(false)
    await category(page, '软件').click()
    await expect
      .poll(async () => (await saved(page)).hasUnpublishedChanges, { timeout: 15_000 })
      .toBe(true)
  })

  for (const kind of ['typed', 'composing'] as const) {
    for (const stays of [true, false]) {
      test(`没加完的字留着，不加进去 — ${kind}，焦点${stays ? '留住' : '不留住'}`, async ({
        page,
      }) => {
        await open(page, 'draft')
        if (stays) await keepsFocus(page)
        await write(page, kind)
        const text = kind === 'composing' ? 'shili' : '示例'
        await expect(tagInput(page)).toHaveValue(text)

        // The buttons keep the focus themselves, so in Chromium it stays in the input even
        // without the iPhone stand-in, and composing goes on.
        await category(page, '硬件').click()

        await expect(category(page, '硬件')).toHaveAttribute('aria-pressed', 'true')
        await expectSaved(page, ['硬件'])
        await expect(tagInput(page)).toHaveValue(text)
        expect(await chips(page)).toEqual([])
      })
    }
  }

  test('点完马上发布', async ({ page }) => {
    await open(page, 'draft')
    await category(page, '软件').click()
    await button(page, '发布').click()
    await answer(page, '发布').click()

    await expect(page.getByText('已发布，读者现在能看到。')).toBeVisible()
    expect(await publicTags(page)).toEqual(['软件'])
  })

  test('键盘：Tab 走到下一个，空格选上', async ({ page }) => {
    await open(page, 'draft')
    await category(page, '项目管理').focus()
    await page.keyboard.press('Tab')
    const next = category(page, '职场')
    await expect(next).toBeFocused()
    await page.keyboard.press('Space')
    await expect(next).toHaveAttribute('aria-pressed', 'true')
    await expect(next).toBeFocused()
  })

  test('只读：先处理本机内容时不能点', async ({ page }) => {
    await open(page, 'draft')
    await category(page, '软件').click()
    await expectSaved(page, ['软件'])
    const id = new URL(page.url()).searchParams.get('id')!
    await page.evaluate(
      (key) =>
        localStorage.setItem(
          key,
          JSON.stringify({
            title: '示例：没保存的',
            summary: '一句话',
            slug: 'my-post',
            bodyMarkdown: '示例：没保存的正文。',
            baseVersion: 1,
            changedAt: '2026-12-28T04:00:00Z',
          }),
        ),
      `cx-write:backup:${id}:another-page`,
    )
    await page.reload()
    await expect(button(page, '恢复')).toBeVisible()

    for (const name of NAMES) await expect(category(page, name)).toBeDisabled()
    const muted = await token(page, '--muted')
    await expect(category(page, 'AI')).toHaveCSS('color', muted)
    const chosen = category(page, '软件')
    await expect(chosen).toHaveAttribute('aria-pressed', 'true')
    await expect(chosen).toHaveCSS('color', muted)
    await expect(chosen).toHaveCSS('background-color', await token(page, '--accent-soft'))
    await expect(chosen).toHaveCSS('border-top-color', await token(page, '--accent'))
  })

  test('选上一个后无障碍检查 — 浅色与深色', async ({ page }) => {
    await open(page, 'draft')
    await category(page, '软件').click()
    await expect(category(page, '软件')).toHaveAttribute('aria-pressed', 'true')
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme })
      const { violations } = await new AxeBuilder({ page }).analyze()
      expect(
        violations
          .filter(({ impact }) => impact === 'serious' || impact === 'critical')
          .map(({ id, nodes }) => [id, ...nodes.map(({ target }) => target.join(' '))]),
        colorScheme,
      ).toEqual([])
    }
  })
})
