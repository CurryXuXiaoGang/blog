/** The editing page of a writer whose posts the site owner reviews (post-review). */
import { act, fireEvent, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AdminFailure, AdminPost, PostFields } from '@/lib/admin-api'
import type { Lang } from '@/lib/i18n/lang'
import { setBackupScope, writeBackup } from './backup'
import Editor from './Editor'
import './Preview'
import { renderIn } from './testLang'

const api = {
  get: vi.fn(),
  create: vi.fn(),
  save: vi.fn(),
  submit: vi.fn(),
  withdraw: vi.fn(),
  remove: vi.fn(),
  tags: vi.fn(),
  me: vi.fn(),
  profile: vi.fn(),
}
const images = async () => ({ ok: false })
vi.mock('@/lib/admin-api', () => ({ createAdminApi: () => ({ ...api, images }) }))

const ID = '00000000-0000-4000-8000-000000000001'
const AT = '2026-12-27T13:30:00Z'
const PENDING = { state: 'pending', submittedAt: AT, reason: null } as const
const RETURNED = { state: 'returned', submittedAt: AT, reason: '请注明出处' } as const
const ONLINE = { publicSlug: 'my-post', publishedAt: '2026-12-20T00:00:00Z' }

function post(over: Partial<AdminPost> = {}): AdminPost {
  return {
    id: ID,
    title: '示例',
    summary: '一句话',
    slug: 'my-post',
    bodyMarkdown: '正文',
    tags: ['甲'],
    status: 'draft',
    language: 'zh',
    version: 1,
    hasUnpublishedChanges: false,
    publicSlug: null,
    publicUrl: null,
    readingMinutes: 1,
    createdAt: '2026-12-20T00:00:00Z',
    publishedAt: null,
    publicUpdatedAt: null,
    savedAt: AT,
    review: null,
    ...over,
  }
}

const found = (data: AdminPost) => ({ ok: true, data })
const failed = (failure: AdminFailure) => ({ ok: false, failure })
const account = (isOwner: boolean) => ({
  ok: true,
  data: { isOwner, backupScope: isOwner ? null : 'a' },
})

const WAITING = '正在等待审核，要修改请先撤回'
const INPUTS = ['标题', '摘要', '标签', '地址', '正文（Markdown）']
const field = (name: string) => screen.getByRole<HTMLInputElement>('textbox', { name })
const button = (name: string) => screen.getByRole('button', { name })
const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))
const type = (name: string, value: string) => fireEvent.change(field(name), { target: { value } })
async function agree(name: string) {
  fireEvent.click(button(name))
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name }))
  await pass(0)
}

async function open(from: AdminPost | null, lang: Lang = 'zh') {
  api.get.mockResolvedValue(from ? found(from) : failed({ kind: 'not_found' }))
  window.history.replaceState(null, '', from ? `/write/edit?id=${ID}` : '/write/edit')
  const view = renderIn(lang, <Editor authUrl="https://curryxu.com" />)
  await pass(0)
  return view
}

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-12-27T14:00:00Z') })
  vi.resetAllMocks()
  localStorage.clear()
  setBackupScope(null)
  api.me.mockResolvedValue(account(false))
  api.tags.mockResolvedValue({ ok: true, data: { items: ['乙'] } })
  api.profile.mockResolvedValue({ ok: true, data: { handle: 'linyi', name: '林一', bio: '' } })
  api.save.mockImplementation(async (_: string, version: number, fields: PostFields) =>
    found(post({ ...fields, version: version + 1 })),
  )
})

afterEach(() => vi.useRealTimers())

describe('按文章状态提供操作', () => {
  it.each([
    ['草稿', post()],
    ['新文章', null],
  ])('其他作者的草稿 / %s：有「提交审核」「预览」「保存草稿」，没有「发布」', async (_, from) => {
    await open(from)

    for (const name of ['提交审核', '保存草稿']) expect(button(name)).toBeEnabled()
    expect(screen.getAllByRole('button', { name: '预览' })[0]).toBeEnabled()
    expect(screen.queryByRole('button', { name: '发布' })).toBeNull()
  })

  it.each([
    ['接口说是站长', account(true)],
    ['旧接口没有这个地址', failed({ kind: 'not_found' })],
  ])('按文章状态提供操作 / %s：仍是「发布」', async (_, me) => {
    api.me.mockResolvedValue(me)
    await open(post())

    expect(button('发布')).toBeEnabled()
    expect(screen.queryByRole('button', { name: '提交审核' })).toBeNull()
  })

  it('等待审核时 / 写明要先撤回；输入框、标签、语言与图片都只读，预览可用', async () => {
    await open(post({ review: PENDING }))

    expect(screen.getByText(WAITING)).toBeInTheDocument()
    for (const name of INPUTS) expect(field(name)).toHaveAttribute('readonly')
    for (const radio of screen.getAllByRole('radio')) expect(radio).toBeDisabled()
    for (const name of ['插入图片', '添加', '删除标签 甲', '乙', '软件', '生活']) {
      expect(button(name)).toBeDisabled()
    }
    fireEvent.click(screen.getAllByRole('button', { name: '预览' })[0]!)
    await pass(0)
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('示例')
  })

  it('等待审核时 / 撤回并确认后可以修改', async () => {
    api.withdraw.mockResolvedValue(found(post()))
    await open(post({ review: PENDING }))
    await agree('撤回')

    expect(api.withdraw.mock.calls).toEqual([[ID, 1]])
    expect(screen.queryByText(WAITING)).toBeNull()
    expect(screen.getByText('已撤回，现在可以修改。')).toBeInTheDocument()
    for (const name of INPUTS) expect(field(name)).not.toHaveAttribute('readonly')
    for (const radio of screen.getAllByRole('radio')) expect(radio).toBeEnabled()
    expect(button('插入图片')).toBeEnabled()
    type('标题', '改过')
    await pass(3000)
    expect(api.save).toHaveBeenCalledTimes(1)
  })

  it('等待审核时保存 / 恢复了没保存的字：都看得见，预览不去保存，仍能撤回', async () => {
    writeBackup({
      id: ID,
      copy: 'other',
      data: {
        ...{ title: '没保存的', summary: '一句话', slug: 'my-post', bodyMarkdown: '正文' },
        tags: ['甲'],
        language: 'zh',
        baseVersion: 1,
        changedAt: '2026-12-27T13:40:00.000Z',
      },
    })
    setBackupScope('a')
    localStorage.setItem(
      `cx-write:backup-a:${ID}:other`,
      localStorage.getItem(`cx-write:backup:${ID}:other`)!,
    )
    localStorage.removeItem(`cx-write:backup:${ID}:other`)
    await open(post({ review: PENDING }))
    fireEvent.click(button('恢复'))
    expect(field('标题')).toHaveValue('没保存的')
    expect(field('标题')).toHaveAttribute('readonly')

    fireEvent.click(screen.getAllByRole('button', { name: '预览' })[0]!)
    await pass(60_000)

    expect(api.save).not.toHaveBeenCalled()
    fireEvent.click(button('编辑'))
    expect(field('标题')).toHaveValue('没保存的')
    expect(screen.getByText('撤回以后才能保存')).toBeInTheDocument()

    api.withdraw.mockResolvedValue(found(post()))
    await agree('撤回')
    expect(screen.queryByText('撤回以后才能保存')).toBeNull()
    expect(field('标题')).toHaveValue('没保存的')
  })

  it('被退回后 / 上方写「需要修改」与原因，可以修改并再次提交', async () => {
    await open(post({ review: RETURNED }))
    elsewhere(post({ review: RETURNED }))

    const title = screen.getByRole('heading', { level: 2, name: '需要修改' })
    const reason = screen.getByText('请注明出处')
    expect(title.compareDocumentPosition(field('标题'))).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
    expect(reason.compareDocumentPosition(field('标题'))).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
    type('标题', '改过')
    await agree('提交审核')

    expect(api.submit.mock.calls).toEqual([[ID, 2]])
    expect(screen.queryByText('请注明出处')).toBeNull()
    expect(screen.getByText(WAITING)).toBeInTheDocument()
    expect(screen.getByText('已提交，站长通过后才会公开。')).toBeInTheDocument()
  })

  it('被退回后 / 保存修改不去掉原因', async () => {
    api.save.mockImplementation(async (_: string, version: number, fields: PostFields) =>
      found(post({ ...fields, version: version + 1, review: RETURNED })),
    )
    await open(post({ review: RETURNED }))
    type('标题', '改过')
    await pass(3000)

    expect(api.save).toHaveBeenCalledTimes(1)
    expect(screen.getByText('请注明出处')).toBeInTheDocument()
  })
})

/** Another window, and the site owner, have brought the post to `latest`; the API goes by that. */
function elsewhere(latest: AdminPost) {
  let now = latest
  const { version, savedAt, status } = latest
  const conflict = failed({ kind: 'conflict', version, savedAt, status })
  api.get.mockImplementation(async () => found(now))
  api.save.mockImplementation(async (_: string, over: number, fields: PostFields) => {
    if (now.review?.state === 'pending') return failed({ kind: 'under_review' })
    if (over !== now.version) return conflict
    now = { ...now, ...fields, version: over + 1 }
    return found(now)
  })
  api.submit.mockImplementation(async (_: string, over: number) => {
    if (over !== now.version) return conflict
    now = { ...now, review: now.review?.state === 'pending' ? now.review : PENDING_AGAIN }
    return found(now)
  })
}
const PENDING_AGAIN = { ...PENDING, submittedAt: '2026-12-27T14:00:00Z' }
const RETURNED_AGAIN = {
  ...RETURNED,
  submittedAt: '2026-12-27T13:50:00Z',
  reason: '第二次：标题太长',
}

describe('再次提交前先看到退回原因', () => {
  const SUBMITTED = '已提交，站长通过后才会公开。'
  const ELSEWHERE = '内容已在别处改过，请确认后再操作。'
  const note = () => screen.getByRole('group', { name: '需要修改' })
  const FIRST = '请注明出处'
  const SECOND = '第二次：标题太长'
  const STOPPED = '刚才没有提交。看过原因后，再点一次「提交审核」。'
  const stopped = () => screen.queryByText(STOPPED)

  it('另一个窗口不知道被退回 / 没有提交，显示原因并把焦点移过去；再点一次就提交', async () => {
    await open(post())
    elsewhere(post({ review: RETURNED }))
    await agree('提交审核')

    expect(api.submit).not.toHaveBeenCalled()
    expect(screen.getByText('请注明出处')).toBeInTheDocument()
    expect(note()).toHaveFocus()
    expect(note()).toHaveAccessibleDescription(`${STOPPED} 请注明出处`)
    expect(screen.queryByText(SUBMITTED)).toBeNull()
    expect(screen.queryByText(ELSEWHERE)).toBeNull()

    await agree('提交审核')

    expect(api.submit.mock.calls).toEqual([[ID, 1]])
    expect(screen.getByText(WAITING)).toBeInTheDocument()
    expect(screen.getByText(SUBMITTED)).toBeInTheDocument()
    expect(stopped()).toBeNull()
  })

  it('没有停下 / 打开就看到原因的、提交失败的，都不写「刚才没有提交」', async () => {
    await open(post({ review: RETURNED }))
    expect(stopped()).toBeNull()
    api.get.mockResolvedValue(failed({ kind: 'network' }))
    await agree('提交审核')

    expect(screen.getByRole('alert')).toHaveTextContent('提交审核失败')
    expect(stopped()).toBeNull()
  })

  it('停下之后再点，这次没提交成 / 只写失败的原因', async () => {
    await open(post())
    elsewhere(post({ review: RETURNED }))
    await agree('提交审核')
    expect(stopped()).toBeInTheDocument()
    api.submit.mockResolvedValue(failed({ kind: 'submit_limit', limit: 10 }))
    await agree('提交审核')

    expect(api.submit).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('alert')).toHaveTextContent('提交审核失败')
    expect(stopped()).toBeNull()
  })

  it('另一个窗口不知道被退回 / 改了正文：先存上，原因随保存的回答到了也不算看过', async () => {
    await open(post())
    elsewhere(post({ review: RETURNED }))
    type('正文（Markdown）', '改过的正文')
    await agree('提交审核')

    expect(api.save).toHaveBeenCalledTimes(1)
    expect(api.submit).not.toHaveBeenCalled()
    expect(note()).toHaveFocus()
    expect(field('正文（Markdown）')).toHaveValue('改过的正文')

    await agree('提交审核')
    expect(api.submit.mock.calls).toEqual([[ID, 2]])
  })

  it('确认框开着时自动保存带回了原因 / 确认框后面的不算看过：不提交', async () => {
    await open(post())
    elsewhere(post({ review: RETURNED }))
    type('标题', '改过')
    fireEvent.click(button('提交审核'))
    await pass(3000)
    expect(api.save).toHaveBeenCalledTimes(1)
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '提交审核' }))
    await pass(0)

    expect(api.submit).not.toHaveBeenCalled()
    expect(note()).toHaveFocus()
  })

  it('又被退回一次 / 只看过第一次的原因：不提交，显示第二次的', async () => {
    await open(post({ review: RETURNED }))
    elsewhere(post({ review: RETURNED_AGAIN }))
    await agree('提交审核')

    expect(api.submit).not.toHaveBeenCalled()
    expect(screen.getByText('第二次：标题太长')).toBeInTheDocument()
    expect(screen.queryByText('请注明出处')).toBeNull()
    expect(note()).toHaveFocus()
  })

  it('停下之后继续写 / 自动保存照常，原因还在', async () => {
    await open(post())
    elsewhere(post({ review: RETURNED }))
    await agree('提交审核')
    type('标题', '照着原因改')
    await pass(3000)

    expect(api.save).toHaveBeenCalledTimes(1)
    expect(screen.getByText('请注明出处')).toBeInTheDocument()
    expect(stopped()).toBeInTheDocument()
    expect((await api.get()).data.review).toEqual(RETURNED)
  })

  it('在预览里收到的原因不算显示过 / 回到编辑才算', async () => {
    await open(post())
    elsewhere(post({ review: RETURNED }))
    type('标题', '改过')
    fireEvent.click(screen.getAllByRole('button', { name: '预览' })[0]!)
    await pass(3000)
    fireEvent.click(button('编辑'))
    await pass(0)

    expect(screen.getByText('请注明出处')).toBeVisible()
    await agree('提交审核')
    expect(api.submit).toHaveBeenCalledTimes(1)
  })

  it('读不到最新状态 / 没有提交，写提交失败的原因，内容都在', async () => {
    await open(post())
    api.get.mockResolvedValue(failed({ kind: 'network' }))
    await agree('提交审核')

    expect(api.submit).not.toHaveBeenCalled()
    expect(screen.getByRole('alert')).toHaveTextContent('提交审核失败：网络断开了。')
    expect(screen.queryByText(SUBMITTED)).toBeNull()
    expect(field('标题')).toHaveValue('示例')
  })

  it('停下之后文章在别处删掉了 / 不再写「刚才没有提交」', async () => {
    await open(post())
    elsewhere(post({ review: RETURNED }))
    await agree('提交审核')
    api.save.mockResolvedValue(failed({ kind: 'not_found' }))
    type('标题', '照着原因改')
    await pass(3000)

    expect(screen.getByText('这篇草稿已经删除。')).toBeInTheDocument()
    expect(stopped()).toBeNull()
  })

  it('提交没有回音，再读到的是别处改过又被退回的 / 显示原因，不说刚才没有提交', async () => {
    await open(post())
    api.get.mockResolvedValueOnce(found(post()))
    api.submit.mockResolvedValue(failed({ kind: 'network' }))
    api.get.mockResolvedValue(found(post({ version: 2, title: '别处写的', review: RETURNED })))
    await agree('提交审核')

    expect(api.submit).toHaveBeenCalledTimes(1)
    expect(note()).toHaveFocus()
    expect(note()).toHaveAccessibleDescription('请注明出处')
    expect(stopped()).toBeNull()
  })

  it('停下之后删除草稿没删成 / 焦点不再移到原因', async () => {
    api.remove.mockResolvedValue(failed({ kind: 'server', status: 500 }))
    await open(post())
    elsewhere(post({ review: RETURNED }))
    await agree('提交审核')
    expect(note()).toHaveFocus()
    button('删除草稿').focus()
    await agree('删除草稿')

    expect(api.remove).toHaveBeenCalledTimes(1)
    expect(note()).not.toHaveFocus()
    expect(stopped()).toBeNull()
  })

  describe('两处内容不一样，等作者选的时候', () => {
    const theirs = post({ version: 2, title: '别处写的', review: RETURNED_AGAIN })

    /** Both windows have shown the first reason; the save of this one finds the other's version. */
    async function foundBySaving() {
      await open(post({ review: RETURNED }))
      elsewhere(theirs)
      type('标题', '我写的')
      await agree('提交审核')
    }

    /** Typed only while the post is being read, so that the read finds it. */
    async function foundByReading() {
      await open(post({ review: RETURNED }))
      elsewhere(theirs)
      let arrive = () => {}
      api.get.mockImplementationOnce(
        () => new Promise((resolve) => (arrive = () => resolve(found(theirs)))),
      )
      await agree('提交审核')
      type('标题', '我写的')
      await act(async () => arrive())
      await pass(0)
    }

    describe.each([
      ['保存时发现', foundBySaving],
      ['读最新状态时发现', foundByReading],
    ])('%s', (_, clash) => {
      it('显示这一次的原因并把焦点移过去，没有提交，两边的字都在', async () => {
        await clash()

        expect(api.submit).not.toHaveBeenCalled()
        expect(note()).toHaveAccessibleDescription(`${STOPPED} ${SECOND}`)
        expect(note()).toHaveFocus()
        expect(screen.queryByText(FIRST)).toBeNull()
        expect(field('标题')).toHaveValue('我写的')
        expect(screen.getByText('别处写的')).toBeInTheDocument()
        // The choice comes right after the reason.
        const choice = button('用本机内容覆盖')
        expect(choice).toBeEnabled()
        expect(note().compareDocumentPosition(choice)).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
      })

      it.each([
        ['用本机内容覆盖', '我写的', 3],
        ['改用别处的版本', '别处写的', 2],
      ])('%s：原因还在，再点一次提交就提交一次', async (choice, title, version) => {
        await clash()
        fireEvent.click(button(choice))
        await pass(0)

        expect(screen.getByText(SECOND)).toBeInTheDocument()
        // Now the button can be used, so it is what to do next.
        expect(stopped()).toBeInTheDocument()
        expect(button('提交审核')).toBeEnabled()
        expect(field('标题')).toHaveValue(title)
        expect(api.submit).not.toHaveBeenCalled()

        await agree('提交审核')
        expect(api.submit.mock.calls).toEqual([[ID, version]])
        expect(screen.getByText(WAITING)).toBeInTheDocument()
        expect(stopped()).toBeNull()
      })
    })

    it.each([
      ['已经通过', { ...ONLINE, status: 'published', review: null }, null],
      ['没有审核记录', { review: null }, null],
      ['在等待审核', { review: PENDING_AGAIN }, WAITING],
    ] as const)('别处那一版%s：不再显示旧的原因', async (_, over, text) => {
      await open(post({ review: RETURNED }))
      const latest = post({ version: 2, title: '别处写的', ...over })
      elsewhere(latest)
      // Submitted only after the save was refused for its version, if it waits.
      const { version, savedAt, status } = latest
      api.save.mockResolvedValueOnce(failed({ kind: 'conflict', version, savedAt, status }))
      type('标题', '我写的')
      await agree('提交审核')

      expect(button('用本机内容覆盖')).toBeEnabled()
      expect(screen.queryByText(FIRST)).toBeNull()
      expect(screen.queryByText('需要修改')).toBeNull()
      expect(screen.queryByText(WAITING) !== null).toBe(text !== null)
      expect(stopped()).toBeNull()
      expect(api.submit).not.toHaveBeenCalled()
    })
  })

  describe('别处已经提交、通过、下线或放弃修改', () => {
    const changed = { ...ONLINE, status: 'published', hasUnpublishedChanges: true } as const
    const approved = post({ ...ONLINE, status: 'published', version: 2 })

    it('已经提交，内容相同：换成等待审核，不再提交，不说成这次提交的', async () => {
      await open(post())
      elsewhere(post({ review: PENDING }))
      await agree('提交审核')

      expect(api.submit).not.toHaveBeenCalled()
      expect(screen.getByText(WAITING)).toBeInTheDocument()
      expect(screen.queryByText(SUBMITTED)).toBeNull()
      expect(screen.queryByRole('alert')).toBeNull()
      // So that a screen reader says what the post has become.
      expect(screen.getByRole('group', { name: WAITING })).toHaveFocus()
    })

    it('已经提交，内容不同：换成别处那一版与等待审核，写明别处改过', async () => {
      await open(post())
      elsewhere(post({ version: 2, title: '别处写的', review: PENDING }))
      await agree('提交审核')

      expect(api.submit).not.toHaveBeenCalled()
      expect(field('标题')).toHaveValue('别处写的')
      expect(screen.getByText(WAITING)).toBeInTheDocument()
      expect(screen.getByText(ELSEWHERE)).toBeInTheDocument()
      expect(screen.queryByText(SUBMITTED)).toBeNull()
    })

    it('已经提交，内容不同，这里有没保存的字：都留着，写明在等待审核、别处改过', async () => {
      await open(post())
      elsewhere(post({ version: 2, title: '别处写的', review: PENDING }))
      type('标题', '我写的')
      await agree('提交审核')

      expect(api.submit).not.toHaveBeenCalled()
      expect(field('标题')).toHaveValue('我写的')
      expect(screen.getByText(WAITING)).toBeInTheDocument()
      expect(screen.getByText(ELSEWHERE)).toBeInTheDocument()
      expect(screen.queryByText(SUBMITTED)).toBeNull()
    })

    it.each([
      ['已经通过', post(), approved, '修改已发布的文章'],
      ['已下线', post(changed), post({ ...ONLINE, status: 'unpublished', version: 2 }), '编辑文章'],
      [
        '已放弃修改',
        post({ ...changed, title: '改过的' }),
        post({ ...ONLINE, status: 'published', version: 2, title: '线上的' }),
        '修改已发布的文章',
      ],
    ])('%s：换成现在的状态，写明别处改过，不说已提交', async (_, from, latest, heading) => {
      await open(from)
      elsewhere(latest)
      await agree('提交审核')

      expect(api.submit).not.toHaveBeenCalled()
      expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(heading)
      expect(screen.queryByText('已下线') !== null).toBe(latest.status === 'unpublished')
      expect(field('标题')).toHaveValue(latest.title)
      expect(screen.getByText(ELSEWHERE)).toBeInTheDocument()
      expect(screen.queryByText(SUBMITTED)).toBeNull()
    })

    it.each([
      ['已经通过', post(), approved],
      ['已下线', post(changed), post({ ...ONLINE, status: 'unpublished', version: 2 })],
      [
        '已放弃修改',
        post({ ...changed, title: '改过的' }),
        post({ ...ONLINE, status: 'published', version: 2, title: '线上的' }),
      ],
    ])('%s，这里有没保存的字：都留着，请作者选，没有提交', async (_, from, latest) => {
      await open(from)
      elsewhere(latest)
      type('标题', '我写的')
      await agree('提交审核')

      expect(api.submit).not.toHaveBeenCalled()
      expect(field('标题')).toHaveValue('我写的')
      expect(screen.getByText(/别处版本上次保存/)).toBeInTheDocument()
      expect(screen.queryByText(SUBMITTED)).toBeNull()
    })
  })
})

describe('编辑页说明署名：其他作者', () => {
  const NOTE =
    /^没提交的草稿，网站上只有你看得到，站长的后台里也没有；提交审核后站长能看到提交的那一版。/
  const SIGNED = '会写着你的笔名'
  const PUBLIC = '所有人都能在博客首页和 /posts/my-post/ 看到它，不用登录'
  const ask = () => fireEvent.click(button('提交审核'))
  const dialog = () => screen.getByRole('dialog')

  it('打开编辑页 / 写通过后署名与谁能看到；确认框写笔名，资料只读一次', async () => {
    await open(post())

    expect(screen.getByText('通过后署名「林一」')).toBeInTheDocument()
    expect(screen.getByText(NOTE)).toBeInTheDocument()
    ask()
    expect(dialog()).toHaveTextContent(`${SIGNED}「林一」`)
    expect(api.profile).toHaveBeenCalledTimes(1)
  })

  const proposed = (state: 'pending' | 'returned') => ({
    ok: true,
    data: {
      handle: 'linyi',
      name: '林一',
      bio: '',
      proposal: { name: '林二', bio: '', state, reason: state === 'returned' ? '换一个' : null },
      isPublic: true,
      awaitsFirstPost: false,
    },
  })

  it('编辑页说明署名 / 新笔名还没通过：底部与确认框都写新的', async () => {
    api.profile.mockResolvedValue(proposed('pending'))
    await open(post())

    expect(screen.getByText('通过后署名「林二」')).toBeInTheDocument()
    ask()
    expect(dialog()).toHaveTextContent(`${SIGNED}「林二」`)
  })

  it('编辑页说明署名 / 新笔名还没通过：英文界面', async () => {
    api.profile.mockResolvedValue(proposed('pending'))
    api.get.mockResolvedValue({ ok: true, data: post() })
    window.history.replaceState(null, '', `/write/edit?id=${ID}`)
    renderIn('en', <Editor authUrl="https://curryxu.com" />)
    await pass(0)

    expect(screen.getByText('Published under the name “林二” once approved')).toBeInTheDocument()
  })

  it('编辑页说明署名 / 新笔名被退回：还写公开的那个', async () => {
    api.profile.mockResolvedValue(proposed('returned'))
    await open(post())

    expect(screen.getByText('通过后署名「林一」')).toBeInTheDocument()
    ask()
    expect(dialog()).toHaveTextContent(`${SIGNED}「林一」`)
  })

  it('作者资料功能关着 / 没有署名说明，确认框不写笔名，也写公开的地方', async () => {
    api.profile.mockResolvedValue(failed({ kind: 'profiles_off' }))
    await open(post())

    expect(screen.queryByText(NOTE)).toBeNull()
    ask()
    expect(dialog()).not.toHaveTextContent(SIGNED)
    expect(dialog()).toHaveTextContent(PUBLIC)
  })

  it.each([
    ['还没有作者资料的人提交', { kind: 'profile_missing' }],
    ['笔名没读出来', { kind: 'network' }],
  ] as const)('%s / 底部不写笔名，确认框也不写会署名，其他几句照常', async (_, failure) => {
    api.profile.mockResolvedValue(failed(failure))
    await open(post())

    expect(screen.queryByText(/通过后署名/)).toBeNull()
    expect(screen.getByText(NOTE)).toBeInTheDocument()
    ask()
    expect(dialog()).not.toHaveTextContent(SIGNED)
    expect(dialog()).toHaveTextContent(PUBLIC)
  })

  it('打开确认框以后才读到笔名 / 读到了就写上', async () => {
    let read: (profile: object) => void = () => {}
    api.profile.mockReturnValue(new Promise((resolve) => (read = resolve)))
    await open(post())
    ask()
    expect(dialog()).not.toHaveTextContent(SIGNED)

    await act(async () => read({ ok: true, data: { handle: 'linyi', name: '林一', bio: '' } }))

    expect(dialog()).toHaveTextContent(`${SIGNED}「林一」`)
  })
})

describe('按文章状态提供操作：其他作者的确认框', () => {
  it('其他作者的确认框 / 修改被退回：提交写原因会删掉，放弃写原因一起删掉', async () => {
    await open(
      post({ ...ONLINE, status: 'published', hasUnpublishedChanges: true, review: RETURNED }),
    )
    const dialog = () => screen.getByRole('dialog')

    fireEvent.click(button('提交审核'))
    expect(dialog()).toHaveTextContent('再次提交后，上一次退回的原因会删掉')
    fireEvent.click(button('先不提交'))
    fireEvent.click(button('放弃修改'))
    expect(dialog()).toHaveTextContent('站长写的原因也会一起删掉')
  })

  it('删除被退回的草稿 / 确认框不变', async () => {
    await open(post({ review: RETURNED }))
    fireEvent.click(button('删除草稿'))

    expect(screen.getByRole('dialog')).toHaveTextContent(/“示例”删掉后找不回来。先不删删除草稿$/)
  })
})

describe('写给其他作者的话不提发布与更新', () => {
  const online = { ...ONLINE, status: 'published' as const, hasUnpublishedChanges: true }

  it('已发布文章保存后读者看不到 / 提示站长通过后才换', async () => {
    await open(post(online))

    expect(
      screen.getByText('读者现在看到的还是旧内容。站长通过后才会换成这里的内容。'),
    ).toBeInTheDocument()
  })

  it('改地址 / 写站长通过后才换成新地址', async () => {
    await open(post({ ...online, slug: 'moved' }))

    expect(field('地址')).toHaveAccessibleDescription(
      '现在的地址是 /posts/my-post/。站长通过后换成新地址，旧地址自动跳过来。',
    )
  })

  it('缺字段 / 输入框旁写提交审核前必须填写', async () => {
    api.submit.mockResolvedValue(
      failed({
        kind: 'validation',
        errors: [{ field: 'summary', code: 'required', message: '发布前必须填写' }],
      }),
    )
    await open(post({ summary: '' }))
    await agree('提交审核')

    expect(field('摘要')).toHaveAccessibleDescription('提交审核前必须填写')
  })

  it('预览 / 说明写公开后', async () => {
    await open(post())
    fireEvent.click(screen.getAllByRole('button', { name: '预览' })[0]!)
    await pass(0)

    expect(screen.getByText(/^这是预览，读者看不到。公开后，/)).toBeInTheDocument()
  })

  it('写作页面的英文界面 / 等待审核与被退回的编辑页', async () => {
    const view = await open(post({ ...online, slug: 'moved', review: RETURNED }), 'en')
    expect(screen.getByRole('heading', { name: 'Changes needed' })).toBeInTheDocument()

    const chrome = view.container.cloneNode(true) as HTMLElement
    chrome.querySelectorAll('[lang^="zh"]').forEach((node) => node.remove())
    const text = chrome.textContent!.replace('请注明出处', '').replace('林一', '')
    expect(text).not.toMatch(/[\u3000-\u303f\u4e00-\u9fff\uff00-\uffef]/)
    expect(text).not.toMatch(/“Update”|Publish\b/)
  })
})
