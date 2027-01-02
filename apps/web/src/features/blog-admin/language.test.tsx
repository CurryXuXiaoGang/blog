/**
 * Proves: blog-admin / 后台的中英文界面（中文界面、英文界面）
 *
 * Every state of the admin pages in both languages: what is on the page is held against the
 * table, and the last test holds that no sentence of the table went unseen.
 */
import { act, cleanup, fireEvent, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { renderIn } from '@/features/post-authoring/testLang'
import type { AdminFailure } from '@/lib/admin-api'
import type {
  PendingProfile,
  PendingReview,
  ReviewDetail,
  ReviewedProfile,
  SitePost,
  SiteWriter,
} from '@/lib/api-client'
import type { Lang } from '@/lib/i18n/lang'
import AdminEntry from './AdminEntry'
import AllPosts from './AllPosts'
import Writers from './Writers'
import { adminText, zh, type AdminKey } from './messages'
import Pending from './Pending'
import Review from './Review'

const api = {
  site: vi.fn(),
  reviews: vi.fn(),
  profileReviews: vi.fn(),
  review: vi.fn(),
  approve: vi.fn(),
  giveBack: vi.fn(),
  approveProfile: vi.fn(),
  returnProfile: vi.fn(),
  imageReadable: vi.fn(),
  sitePosts: vi.fn(),
  takeDown: vi.fn(),
  restore: vi.fn(),
  writers: vi.fn(),
  stopWriter: vi.fn(),
  resumeWriter: vi.fn(),
}
vi.mock('@/lib/admin-api', () => ({ createAdminApi: () => api }))

/** How laying out the body goes: as it does, never ending, or failing. */
const layout = vi.hoisted(() => ({ as: 'real' as 'real' | 'slow' | 'broken' }))
vi.mock('@/features/post-reading', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/features/post-reading')>()
  return {
    ...real,
    renderMarkdown: (...args: Parameters<typeof real.renderMarkdown>) =>
      layout.as === 'slow'
        ? new Promise<never>(() => {})
        : layout.as === 'broken'
          ? Promise.reject(new Error('no layout'))
          : real.renderMarkdown(...args),
  }
})

const AUTH = 'https://curryxu.com'
const ID = '00000000-0000-4000-8000-000000000001'
const LANGS = ['zh', 'en'] as const
/** What writers wrote: it stays as it is in both languages. */
const AUTHORS = ['示例标题', '示例摘要', '示例标签', '示例正文', '示例简介', '林一', '林二']

const ok = <T,>(data: T) => ({ ok: true, data })
const failed = (failure: AdminFailure) => ({ ok: false, failure })
const invalid = (field: string, code: string): AdminFailure => ({
  kind: 'validation',
  errors: [{ field, code, message: '' }],
})
const paged = <T,>(items: T[]) => ok({ items, total: items.length, page: 1, pageSize: 10 })

const waiting = (over: Partial<PendingReview> = {}): PendingReview => ({
  submissionId: ID,
  title: '示例标题',
  penName: '林一',
  submittedAt: '2027-01-01T03:00:00Z',
  isUpdate: false,
  ...over,
})
const profile = (over: Partial<ReviewedProfile> = {}): ReviewedProfile => ({
  handle: 'sample-writer',
  name: '林一',
  bio: '示例简介',
  current: null,
  seen: 'seen',
  changed: true,
  first: true,
  mixedScripts: false,
  uncommonLetters: false,
  ...over,
})
const detail = (over: Partial<ReviewDetail> = {}): ReviewDetail => ({
  ...waiting(),
  summary: '示例摘要',
  slug: 'sample',
  tags: ['示例标签'],
  language: 'zh',
  bodyMarkdown: '示例正文',
  readingMinutes: 1,
  images: [],
  publicUrl: null,
  changed: [],
  profile: profile(),
  ...over,
})
const post = (over: Partial<SitePost> = {}): SitePost => ({
  id: ID,
  title: '示例标题',
  penName: '林一',
  author: 'writer',
  status: 'published',
  publishedAt: '2026-12-31T20:00:00Z',
  publicUrl: 'https://blog.curryxu.com/posts/sample/',
  ...over,
})

const writer = (over: Partial<SiteWriter> = {}): SiteWriter => ({
  profileId: ID,
  name: '林一',
  handle: 'linyi',
  since: '2026-12-31T20:00:00Z',
  posts: 2,
  stoppedAt: null,
  ...over,
})
const STOPPED_AT = '2027-01-05T06:03:22Z'
const writers = (items: SiteWriter[], left: string[] = []) =>
  ok({
    items: [
      ...items,
      ...left.map((stoppedAt) => ({
        profileId: null,
        name: null,
        handle: null,
        since: null,
        posts: null,
        stoppedAt,
      })),
    ],
    total: items.length + left.length,
    listed: items.length,
    limit: 200,
    page: 1,
    pageSize: 10,
  })

const seen: Record<Lang, Set<AdminKey>> = { zh: new Set(), en: new Set() }
let lang: Lang = 'zh'
const t = (key: AdminKey, values?: Record<string, string | number>) => adminText(lang, key, values)

/** Everything said on the page, to the eye and to a screen reader. */
function onPage(): string {
  const named = [...document.body.querySelectorAll('[aria-label], [alt]')].map(
    (el) => el.getAttribute('aria-label') ?? el.getAttribute('alt'),
  )
  return [document.body.textContent, ...named].join('\n')
}

function says(key: AdminKey, values?: Record<string, string | number>) {
  expect(onPage(), `${lang} ${key}`).toContain(t(key, values))
  seen[lang].add(key)
}
const saysAll = (...keys: AdminKey[]) => keys.forEach((key) => says(key))

/** The English pages hold no Chinese but what writers wrote. */
function noOtherLanguage() {
  if (lang !== 'en') return
  const own = AUTHORS.reduce((text, words) => text.replaceAll(words, ''), onPage())
  // The source block marks line breaks with a sign, and the language button names the other one.
  expect(own.match(/[\u3000-\u303f\u4e00-\u9fff\uff00-\uffef]+/g)).toBeNull()
}

async function show(page: 'pending' | 'review' | 'posts' | 'authors') {
  cleanup()
  const Page = { pending: Pending, review: Review, posts: AllPosts, authors: Writers }[page]
  renderIn(lang, <Page authUrl={AUTH} />)
  await act(async () => {})
  await act(() => new Promise((resolve) => setTimeout(resolve, 20)))
}
const click = (element: HTMLElement) => act(async () => fireEvent.click(element))
const press = (key: AdminKey) => click(screen.getByRole('button', { name: t(key) }))
const answer = (key: AdminKey) =>
  click(within(screen.getByRole('dialog')).getByRole('button', { name: t(key) }))
const typeReason = (value: string) =>
  fireEvent.change(within(screen.getByRole('dialog')).getByRole('textbox'), { target: { value } })

beforeEach(() => {
  Object.values(api).forEach((call) => call.mockReset())
  api.profileReviews.mockResolvedValue(paged([]))
  api.site.mockResolvedValue(ok({ pendingPosts: 2 }))
  api.reviews.mockResolvedValue(paged([]))
  api.review.mockResolvedValue(ok(detail()))
  api.sitePosts.mockResolvedValue(paged([]))
  api.writers.mockResolvedValue(writers([]))
  layout.as = 'real'
  window.history.replaceState(null, '', `/write/admin/review?id=${ID}`)
})
afterEach(cleanup)

describe.each(LANGS)('后台的中英文界面（%s）', (language) => {
  beforeEach(() => {
    lang = language
  })

  it('写作页的入口', async () => {
    renderIn(lang, <AdminEntry authUrl={AUTH} />)
    await act(async () => {})
    says('admin')
    says('waitingCount', { n: 2 })
    noOtherLanguage()
  })

  it('待审核：有内容、空、读着、失败', async () => {
    api.reviews.mockResolvedValue(
      paged([waiting(), waiting({ submissionId: 'b', isUpdate: true, penName: null })]),
    )
    await show('pending')
    expect(document.title).toBe(t('pending'))
    saysAll('admin', 'backToWriting', 'sections', 'pending', 'allPosts', 'newPost', 'update')
    saysAll('unsigned', 'review')
    says('submittedAt', { time: '2027-01-01 11:00' })
    noOtherLanguage()

    api.reviews.mockResolvedValue(paged([]))
    await show('pending')
    says('nothingPending')

    api.reviews.mockResolvedValue(failed({ kind: 'network' }))
    await show('pending')
    saysAll('failed', 'retry')
    noOtherLanguage()

    api.reviews.mockReturnValue(new Promise(() => {}))
    await show('pending')
    await act(() => new Promise((resolve) => setTimeout(resolve, 1100)))
    says('loading')
    noOtherLanguage()
  })

  const waitingProfile = (over: Partial<PendingProfile> = {}): PendingProfile => ({
    profileId: ID,
    handle: 'jia',
    current: { name: '林一', bio: '' },
    proposed: { name: '林二', bio: '' },
    seen: 'seen',
    proposedAt: '2027-01-01T03:00:00Z',
    mixedScripts: true,
    uncommonLetters: false,
    ...over,
  })

  it('待审核：资料修改与它的两个确认框', async () => {
    api.profileReviews.mockResolvedValue(
      paged([
        waitingProfile({ current: { name: '林一', bio: '示例简介' } }),
        waitingProfile({ profileId: 'b', proposed: { name: '林二', bio: '示例简介' } }),
      ]),
    )
    await show('pending')
    saysAll('profileChanges', 'penName', 'bio', 'notFilledIn', 'publicNowEmpty', 'mixedScripts')
    says('publicNow', { text: '林一' })
    noOtherLanguage()

    const first = (key: AdminKey) => click(screen.getAllByRole('button', { name: t(key) })[0]!)
    await first('approveOnly')
    saysAll('approveProfileTitle', 'approveNameAndBio', 'approveOnly')
    noOtherLanguage()
    await answer('cancel')
    await first('giveBack')
    saysAll('returnProfileTitle', 'returnProfileExplained')
    noOtherLanguage()

    api.profileReviews.mockResolvedValue(
      paged([waitingProfile({ proposed: { name: '林一', bio: '示例简介' } })]),
    )
    await show('pending')
    await first('approveOnly')
    says('approveBio')
    noOtherLanguage()
  })

  it.each<[AdminKey, AdminFailure | null]>([
    ['profileApproved', null],
    ['profileGone', { kind: 'review_gone' }],
    ['profileBusy', { kind: 'profile_busy' }],
    ['nameTaken', invalid('name', 'name_taken')],
    ['approveProfileFailed', { kind: 'server', status: 500 }],
  ])('待审核：通过资料得到 %s', async (said, failure) => {
    api.profileReviews.mockResolvedValue(paged([waitingProfile()]))
    api.approveProfile.mockResolvedValue(failure ? failed(failure) : ok(undefined))
    await show('pending')
    await press('approveOnly')
    await answer('approveOnly')
    await act(async () => {})
    says(said)
    noOtherLanguage()
  })

  it('审核页：各样的提交', async () => {
    api.review.mockResolvedValue(
      ok(
        detail({
          isUpdate: true,
          changed: ['title', 'summary', 'slug', 'tags', 'language', 'bodyMarkdown'],
          publicUrl: 'https://blog.curryxu.com/posts/sample/',
          images: [{ id: 'i', path: '/api/v1/admin/reviews/x/images/i' }],
        }),
      ),
    )
    await show('review')
    expect(document.title).toBe(t('reviewTitle'))
    seen[lang].add('reviewTitle')
    const fields: AdminKey[] = [
      'fieldTitle',
      'fieldSummary',
      'fieldSlug',
      'fieldTags',
      'fieldLanguage',
      'fieldBody',
    ]
    says('changes', { fields: fields.map((key) => t(key)).join(t('listSeparator')) })
    saysAll(...fields, 'listSeparator', 'backToPending', 'update', 'summary', 'address', 'language')
    saysAll('languageZh', 'livePost', 'mentionedImages', 'source', 'preview', 'giveBack', 'approve')
    says('byline', { name: '林一' })
    says('imageNumber', { n: 1 })
    noOtherLanguage()

    await press('approve')
    says('approveTitle')
    says('approveUpdate', { title: '示例标题', path: '/posts/sample/' })
    says('cancel')
    noOtherLanguage()

    api.review.mockResolvedValue(ok(detail({ isUpdate: true, language: 'en' })))
    await show('review')
    saysAll('noChanges', 'languageEn')

    api.review.mockResolvedValue(ok(detail()))
    await show('review')
    await press('approve')
    says('approveNew', { title: '示例标题', path: '/posts/sample/' })
    says('approveProfile', { name: '林一' })
  })

  it('审核页：会一起公开的资料', async () => {
    api.review.mockResolvedValue(ok(detail({ profile: profile({ bio: '', mixedScripts: true }) })))
    await show('review')
    saysAll('profileTitle', 'penName', 'pageAddress', 'bio', 'notFilledIn', 'mixedScripts')
    noOtherLanguage()

    const current = { name: '示例标题', bio: '' }
    api.review.mockResolvedValue(ok(detail({ profile: profile({ first: false, current }) })))
    await show('review')
    says('publicNow', { text: '示例标题' })
    says('publicNowEmpty')
    noOtherLanguage()

    api.review.mockResolvedValue(ok(detail({ penName: null, profile: null })))
    await show('review')
    says('profileMissing')
    noOtherLanguage()

    api.review.mockResolvedValue(ok(detail({ profile: profile({ uncommonLetters: true }) })))
    await show('review')
    says('uncommonLetters')
    noOtherLanguage()

    api.review.mockResolvedValue(ok({ ...detail(), profile: undefined }))
    await show('review')
    says('siteUpdating')
    noOtherLanguage()
  })

  it('审核页：没读到、排版中、排版失败', async () => {
    api.review.mockResolvedValue(failed({ kind: 'review_gone' }))
    await show('review')
    says('gone')
    noOtherLanguage()

    api.review.mockResolvedValue(ok(detail()))
    layout.as = 'slow'
    await show('review')
    says('previewLoading')
    // 没看到正文之前，不能通过
    const approve = () => screen.getByRole('button', { name: t('approve') })
    expect(approve()).toBeDisabled()
    layout.as = 'broken'
    await show('review')
    says('previewFailed')
    expect(approve()).toBeDisabled()
    layout.as = 'real'
    await show('review')
    expect(approve()).toBeEnabled()
    noOtherLanguage()
  })

  it('审核页：通过与退回成功', async () => {
    api.approve.mockResolvedValue(ok({ publicUrl: 'https://blog.curryxu.com/posts/sample/' }))
    await show('review')
    await press('approve')
    await answer('approve')
    saysAll('approved', 'viewPost')
    noOtherLanguage()

    api.giveBack.mockResolvedValue(ok(undefined))
    await show('review')
    await press('giveBack')
    saysAll('giveBackTitle', 'giveBackExplained', 'reason')
    await answer('giveBack')
    says('reasonRequired')
    typeReason('x'.repeat(501))
    await answer('giveBack')
    says('reasonTooLong')
    noOtherLanguage()
    typeReason('x')
    await answer('giveBack')
    says('returned')
    noOtherLanguage()
  })

  it.each<['approve' | 'giveBack', AdminKey, AdminFailure]>([
    ['approve', 'noLongerWaiting', { kind: 'review_gone' }],
    ['giveBack', 'noLongerWaiting', { kind: 'review_gone' }],
    ['approve', 'slugTaken', invalid('slug', 'slug_taken')],
    ['approve', 'missingImage', invalid('bodyMarkdown', 'missing_image')],
    ['approve', 'nameTaken', invalid('name', 'name_taken')],
    ['approve', 'profileChanged', { kind: 'profile_changed' }],
    ['approve', 'writerLeaving', { kind: 'writer_leaving' }],
    ['approve', 'reviewBusy', { kind: 'review_busy' }],
    ['approve', 'approveFailed', { kind: 'server', status: 500 }],
    ['giveBack', 'returnFailed', { kind: 'server', status: 500 }],
    ['giveBack', 'reasonForbidden', invalid('reason', 'invalid_format')],
  ])('审核页：%s 得到 %s', async (action, said, failure) => {
    api[action].mockResolvedValue(failed(failure))
    await show('review')
    await press(action)
    if (action === 'giveBack') typeReason('x')
    await answer(action)
    says(said)
    noOtherLanguage()
  })

  it.each<['approve' | 'giveBack', AdminKey]>([
    ['approve', 'noLongerWaiting'],
    ['giveBack', 'noLongerWaiting'],
  ])('审核页：%s 没有回音、已不在等待', async (action, said) => {
    api[action].mockResolvedValue(failed({ kind: 'network' }))
    api.review
      .mockResolvedValueOnce(ok(detail()))
      .mockResolvedValue(failed({ kind: 'review_gone' }))
    await show('review')
    await press(action)
    if (action === 'giveBack') typeReason('x')
    await answer(action)
    says(said)
    noOtherLanguage()
  })

  it('全部文章：列表与空', async () => {
    await show('posts')
    expect(document.title).toBe(t('allPosts'))
    says('noPosts')
    noOtherLanguage()

    api.sitePosts.mockResolvedValue(
      paged([post(), post({ id: 'b', author: 'anonymous', penName: null, status: 'unpublished' })]),
    )
    await show('posts')
    saysAll('isPublished', 'isUnpublished', 'formerAuthor', 'view', 'takeDown', 'restore')
    says('firstPublished', { date: '2027-01-01' })
    noOtherLanguage()
  })

  it.each<[SitePost['author'], AdminKey[]]>([
    ['writer', ['takeDownWriter', 'takeDownPending', 'reason']],
    ['owner', ['takeDownOwner']],
    ['anonymous', ['takeDownAnonymous']],
  ])('全部文章：下线 %s 的', async (author, lines) => {
    api.sitePosts.mockResolvedValue(paged([post({ author })]))
    api.takeDown.mockResolvedValue(ok(undefined))
    await show('posts')
    await press('takeDown')
    saysAll('takeDownTitle', 'cancel', ...lines)
    says('takeDownNow', { title: '示例标题' })
    noOtherLanguage()
    if (author === 'writer') typeReason('x')
    await answer('takeDown')
    says('takenDown', { title: '示例标题' })
    noOtherLanguage()
  })

  const departed = post({ author: 'anonymous', status: 'unpublished', publicUrl: null })

  it('全部文章：恢复', async () => {
    api.sitePosts.mockResolvedValue(paged([departed]))
    api.restore.mockResolvedValue(ok(undefined))
    await show('posts')
    await press('restore')
    says('restoreTitle')
    says('restoreNow', { title: '示例标题' })
    noOtherLanguage()
    await answer('restore')
    says('restored', { title: '示例标题' })
    noOtherLanguage()
  })

  it.each<['takeDown' | 'restore', AdminKey, AdminFailure]>([
    ['takeDown', 'alreadyDown', { kind: 'not_published' }],
    ['takeDown', 'postGone', { kind: 'not_found' }],
    ['takeDown', 'takeDownFailed', { kind: 'server', status: 500 }],
    ['restore', 'notRestorable', { kind: 'not_restorable' }],
    ['restore', 'restoreFailed', { kind: 'server', status: 500 }],
  ])('全部文章：%s 得到 %s', async (action, said, failure) => {
    api.sitePosts.mockResolvedValue(
      paged([action === 'restore' ? departed : post({ author: 'owner' })]),
    )
    api[action].mockResolvedValue(failed(failure))
    await show('posts')
    await press(action)
    await answer(action)
    says(said)
    noOtherLanguage()
  })

  const stopped = writer({ profileId: 'b', name: null, handle: null, stoppedAt: STOPPED_AT })

  it('作者：列表、已退出、空', async () => {
    await show('authors')
    expect(document.title).toBe(t('authors'))
    says('writerCount', { count: 0, limit: 200 })
    says('noWriters')
    noOtherLanguage()

    api.writers.mockResolvedValue(writers([writer(), stopped], [STOPPED_AT]))
    await show('authors')
    saysAll('authors', 'writing', 'isStopped', 'stop', 'resume', 'departed', 'unsigned')
    says('startedOn', { date: '2027-01-01' })
    says('publicPosts', { n: 2 })
    says('stoppedAt', { time: '2027-01-05 14:03:22' })
    noOtherLanguage()
  })

  it('作者：停写与恢复的确认框和结果', async () => {
    api.writers.mockResolvedValue(writers([writer()], [STOPPED_AT]))
    api.stopWriter.mockResolvedValue(ok({ stoppedAt: STOPPED_AT }))
    api.resumeWriter.mockResolvedValue(ok(undefined))
    await show('authors')
    await press('stop')
    saysAll('stopTitle', 'stopCannot', 'stopKeeps', 'stopSubmitted', 'cancel')
    says('stopNow', { name: '林一' })
    noOtherLanguage()
    await answer('stop')
    says('writerStopped', { name: '林一' })
    noOtherLanguage()

    await press('resume')
    saysAll('resumeTitle', 'resumeDeparted')
    noOtherLanguage()
    await answer('resume')
    says('departedResumed')
    noOtherLanguage()

    api.writers.mockResolvedValue(writers([writer({ stoppedAt: STOPPED_AT })]))
    await show('authors')
    await press('resume')
    says('resumeNow', { name: '林一' })
    await answer('resume')
    says('writerResumed', { name: '林一' })
    noOtherLanguage()
  })

  it.each<['stop' | 'resume', AdminKey, AdminFailure]>([
    ['stop', 'writerGone', { kind: 'not_found' }],
    ['stop', 'writerLeaving', { kind: 'writer_leaving' }],
    ['stop', 'writerBusy', { kind: 'writer_busy' }],
    ['stop', 'stopFailed', { kind: 'server', status: 500 }],
    ['resume', 'alreadyResumed', { kind: 'not_found' }],
    ['resume', 'resumeFailed', { kind: 'server', status: 500 }],
  ])('作者：%s 得到 %s', async (action, said, failure) => {
    api.writers.mockResolvedValue(
      writers([writer(action === 'resume' ? { stoppedAt: STOPPED_AT } : {})]),
    )
    api[action === 'stop' ? 'stopWriter' : 'resumeWriter'].mockResolvedValue(failed(failure))
    await show('authors')
    await press(action)
    await answer(action)
    says(said)
    noOtherLanguage()
  })
})

describe('字表', () => {
  it('英文里写文章的人一律叫 author', () => {
    const said = Object.keys(zh).map((key) => adminText('en', key as AdminKey))
    expect(said.filter((text) => /\bwriters?\b/i.test(text))).toEqual([])
  })

  it.each(LANGS)('每一句都在页面上见过（%s）', (language) => {
    expect(Object.keys(zh).filter((key) => !seen[language].has(key as AdminKey))).toEqual([])
  })
})
