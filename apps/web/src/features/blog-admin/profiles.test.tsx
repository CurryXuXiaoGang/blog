/**
 * Proves: blog-admin / 后台的栏目、在待审核里处理资料修改、资料审核的中英文
 */
import { act, cleanup, fireEvent, screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { renderIn } from '@/features/post-authoring/testLang'
import type { AdminFailure } from '@/lib/admin-api'
import type { PendingProfile, PendingReview } from '@/lib/api-client'
import type { Lang } from '@/lib/i18n/lang'
import Pending from './Pending'
import ProfileRow from './ProfileRow'

const api = {
  site: vi.fn(),
  reviews: vi.fn(),
  profileReviews: vi.fn(),
  approveProfile: vi.fn(),
  returnProfile: vi.fn(),
}
vi.mock('@/lib/admin-api', () => ({ createAdminApi: () => api }))

const AUTH = 'https://curryxu.com'
const ID = '00000000-0000-4000-8000-0000000000a1'
const GONE = '这份资料已经不在等待审核了：可能作者改过，也可能已经处理过。'
const MIXED = '这个笔名混用了两种以上字母，长得一样的字可能不是同一个。'

const profile = (over: Partial<PendingProfile> = {}): PendingProfile => ({
  profileId: ID,
  handle: 'jia',
  current: { name: '林一', bio: '写代码的人' },
  proposed: { name: '林二', bio: '写代码的人' },
  seen: 'seen-1',
  proposedAt: '2027-01-01T04:00:00Z',
  mixedScripts: false,
  uncommonLetters: false,
  ...over,
})
const post = (n: number, submittedAt: string, isUpdate = false): PendingReview => ({
  submissionId: `00000000-0000-4000-8000-00000000000${n}`,
  title: `示例 ${n}`,
  penName: '林一',
  submittedAt,
  isUpdate,
})
const ok = <T,>(data: T) => ({ ok: true, data })
const failed = (failure: AdminFailure) => ({ ok: false, failure })
const paged = <T,>(items: T[]) => ok({ items, total: items.length, page: 1, pageSize: 10 })

/** What the server has waiting; the reads answer from it. */
let posts: PendingReview[] = []
let profiles: PendingProfile[] = []

const settle = () => act(async () => {})
async function show(lang: Lang = 'zh') {
  const view = renderIn(lang, <Pending authUrl={AUTH} />)
  await settle()
  return view
}
const rows = () => within(screen.getByRole('list')).getAllByRole('listitem')
const click = async (name: string, within_: HTMLElement = document.body) => {
  await act(async () => fireEvent.click(within(within_).getByRole('button', { name })))
  await settle()
}
const dialog = () => screen.getByRole('dialog')
const typeReason = (text: string) =>
  fireEvent.change(within(dialog()).getByRole('textbox'), { target: { value: text } })
/** The page's count beside 待审核 is a status too; this is what was said of a decision. */
const said = () => document.querySelector('[data-said]')

/** The decision takes the item away, as the server would. */
const takes = () => {
  profiles = []
  return ok(undefined)
}

beforeEach(() => {
  cleanup()
  posts = []
  profiles = [profile()]
  Object.values(api).forEach((call) => call.mockReset())
  api.site.mockImplementation(async () =>
    ok({ pendingPosts: posts.length, pendingProfiles: profiles.length }),
  )
  api.reviews.mockImplementation(async () => paged(posts))
  api.profileReviews.mockImplementation(async () => paged(profiles))
  window.history.replaceState(null, '', '/write/admin')
})

describe('后台的栏目', () => {
  it('文章和资料一起排 / 三项按提交次序，数字是两者之和', async () => {
    posts = [post(1, '2027-01-01T03:00:00Z'), post(2, '2027-01-01T05:00:00Z', true)]
    await show()

    const [first, second, third] = rows()
    expect(first).toHaveTextContent('示例 1')
    expect(second).toHaveTextContent('改了资料')
    expect(second).toHaveTextContent('提交于 2027-01-01 12:00')
    expect(third).toHaveTextContent('示例 2')
    const nav = within(screen.getByRole('navigation', { name: '后台栏目' }))
    expect(within(nav.getByRole('link', { name: /待审核/ })).getByRole('status')).toHaveTextContent(
      '3',
    )
  })

  it('空与失败 / 资料读不出来就是读不出来', async () => {
    api.profileReviews.mockResolvedValue(failed({ kind: 'server', status: 500 }))
    await show()
    expect(screen.getByText('读不出来')).toBeInTheDocument()
    expect(screen.queryByText('没有待审核的内容')).toBeNull()
  })
})

describe('在待审核里处理资料修改', () => {
  it('通过资料 / 新旧对照，改过的写出现在公开的', async () => {
    await show()

    const row = rows()[0]!
    expect(row).toHaveTextContent('林二现在公开的是「林一」')
    expect(row).toHaveTextContent('写代码的人')
    // 简介没改：不写现在公开的是什么
    expect(row).not.toHaveTextContent('现在公开的是「写代码的人」')
  })

  it.each([
    ['简介原来是空的', { name: '林一', bio: '' }, { name: '林一', bio: '新' }, '现在公开的是空的'],
    ['简介清空', { name: '林一', bio: '旧' }, { name: '林一', bio: '' }, '没有填'],
  ])('通过资料 / %s', async (_, current, proposed, words) => {
    profiles = [profile({ current, proposed })]
    await show()
    expect(rows()[0]).toHaveTextContent(words)
  })

  it('通过资料 / 确认以后这一项消失，数字减一，焦点落到结果上', async () => {
    api.approveProfile.mockImplementation(async () => takes())
    await show()

    await click('通过', rows()[0])
    expect(dialog()).toHaveAccessibleName('通过这份资料？')
    expect(dialog()).toHaveTextContent('读者会看到新的笔名和简介。')
    expect(api.approveProfile).not.toHaveBeenCalled()
    await click('通过', dialog())

    expect(api.approveProfile).toHaveBeenCalledWith(ID, 'seen-1')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.getByText('没有待审核的内容')).toBeInTheDocument()
    expect(said()).toHaveTextContent('已通过。')
    expect(said()).toHaveFocus()
    const nav = within(screen.getByRole('navigation', { name: '后台栏目' }))
    expect(within(nav.getByRole('link', { name: /待审核/ })).getByRole('status')).toHaveTextContent(
      '0',
    )
  })

  it('通过资料 / 只改了简介时确认框只说简介', async () => {
    profiles = [profile({ proposed: { name: '林一', bio: '新的' } })]
    await show()

    await click('通过', rows()[0])
    expect(dialog()).toHaveTextContent('读者会看到新的简介。')
    expect(dialog()).not.toHaveTextContent('新的笔名')
  })

  it('通过资料 / 连点只发一次', async () => {
    api.approveProfile.mockImplementation(() => new Promise(() => {}))
    await show()
    await click('通过', rows()[0])

    const confirm = within(dialog()).getByRole('button', { name: '通过' })
    fireEvent.click(confirm)
    fireEvent.click(confirm)
    await settle()

    expect(api.approveProfile).toHaveBeenCalledTimes(1)
  })

  it('退回资料 / 不填原因先提示，填了才退回', async () => {
    api.returnProfile.mockImplementation(async () => takes())
    await show()

    await click('退回', rows()[0])
    expect(dialog()).toHaveAccessibleName('退回这份资料？')
    expect(dialog()).toHaveTextContent('作者会看到你写的原因，可以改好再提交。读者看到的内容不变。')
    await click('退回', dialog())
    expect(dialog()).toHaveTextContent('要写原因')
    expect(api.returnProfile).not.toHaveBeenCalled()

    typeReason('不能冒充别人')
    await click('退回', dialog())

    expect(api.returnProfile).toHaveBeenCalledWith(ID, 'seen-1', '不能冒充别人')
    expect(said()).toHaveTextContent('已退回。')
    expect(screen.getByText('没有待审核的内容')).toBeInTheDocument()
  })

  it('看的时候又改了 / 说不在等待，重读后显示新的一份，公开的仍是旧的', async () => {
    api.approveProfile.mockImplementation(async () => {
      profiles = [profile({ proposed: { name: '林三', bio: '写代码的人' }, seen: 'seen-2' })]
      return failed({ kind: 'review_gone' })
    })
    await show()

    await click('通过', rows()[0])
    await click('通过', dialog())

    expect(said()).toHaveTextContent(GONE)
    expect(said()).toHaveFocus()
    expect(rows()[0]).toHaveTextContent('林三现在公开的是「林一」')
    expect(document.body).not.toHaveTextContent('作者刚改了资料')
    // 新的一份要重新看，确认时交回的是新的
    await click('通过', rows()[0])
    await click('通过', dialog())
    expect(api.approveProfile).toHaveBeenLastCalledWith(ID, 'seen-2')
  })

  it.each(['通过', '退回'])(
    '别的窗口已经处理过 / 点%s只说不在等待，不说有没有做成',
    async (action) => {
      const gone = async () => {
        profiles = []
        return failed({ kind: 'review_gone' })
      }
      api.approveProfile.mockImplementation(gone)
      api.returnProfile.mockImplementation(gone)
      await show()

      await click(action, rows()[0])
      if (action === '退回') typeReason('原因')
      await click(action, dialog())

      expect(said()).toHaveTextContent(GONE)
      expect(screen.queryByRole('dialog')).toBeNull()
      expect(screen.getByText('没有待审核的内容')).toBeInTheDocument()
      expect(document.body).not.toHaveTextContent(/没有通过成功|没有退回成功|作者刚改了资料/)
    },
  )

  it.each([
    ['network', { kind: 'network' }],
    ['server', { kind: 'server', status: 502 }],
  ] as const)('决定没有回音 / 重读发现已经不在（%s）', async (_, failure) => {
    api.approveProfile.mockImplementation(async () => {
      profiles = []
      return failed(failure)
    })
    await show()

    await click('通过', rows()[0])
    await click('通过', dialog())

    expect(said()).toHaveTextContent(GONE)
    expect(document.body).not.toHaveTextContent('没有通过成功')
  })

  it('决定没有回音 / 重读后还在：通过说没有成功，还能再点', async () => {
    api.approveProfile.mockResolvedValue(failed({ kind: 'network' }))
    await show()

    await click('通过', rows()[0])
    await click('通过', dialog())

    expect(screen.queryByRole('dialog')).toBeNull()
    expect(within(rows()[0]!).getByRole('alert')).toHaveTextContent('没有通过成功，请重试。')
    await click('通过', rows()[0])
    await click('通过', dialog())
    expect(api.approveProfile).toHaveBeenCalledTimes(2)
  })

  it('决定没有回音 / 重读后还在：退回说没有成功，原因留着', async () => {
    api.returnProfile.mockResolvedValue(failed({ kind: 'network' }))
    await show()

    await click('退回', rows()[0])
    typeReason('不能冒充别人')
    await click('退回', dialog())

    expect(within(dialog()).getByRole('alert')).toHaveTextContent('没有退回成功，请重试。')
    expect(within(dialog()).getByRole('textbox')).toHaveValue('不能冒充别人')
  })

  it('决定没有回音 / 连重读也读不出来时，不说做没做成', async () => {
    api.approveProfile.mockImplementation(async () => {
      api.profileReviews.mockResolvedValue(failed({ kind: 'network' }))
      return failed({ kind: 'network' })
    })
    await show()

    await click('通过', rows()[0])
    await click('通过', dialog())

    expect(screen.getByText('读不出来')).toBeInTheDocument()
    expect(document.body).not.toHaveTextContent(/没有通过成功|已经不在等待|已通过/)
  })

  it.each<[string, AdminFailure, boolean]>([
    ['决定没有回音、查它的那次重读也失败', { kind: 'network' }, true],
    ['回说不在等待、重读到的还是同一份（改了又改回）', { kind: 'review_gone' }, false],
  ])('名单重读以后还在等的一定能点 / %s', async (_, failure, checkFails) => {
    api.approveProfile.mockImplementationOnce(async () => {
      if (checkFails) api.profileReviews.mockResolvedValueOnce(failed({ kind: 'network' }))
      return failed(failure)
    })
    api.approveProfile.mockImplementation(async () => takes())
    await show()
    await click('通过', rows()[0])
    await click('通过', dialog())
    // 重读本身不会再发一次决定
    expect(api.approveProfile).toHaveBeenCalledTimes(1)

    await click('通过', rows()[0])
    await click('通过', dialog())

    expect(api.approveProfile).toHaveBeenCalledTimes(2)
    expect(said()).toHaveTextContent('已通过。')
  })

  it('名单重读以后还在等的一定能点 / 自己的答复还没到时，重读到它也不能再发', async () => {
    api.approveProfile.mockImplementation(() => new Promise(() => {}))
    const row = () => (
      <ul>
        <ProfileRow
          profile={profile()}
          read={{}}
          api={api as never}
          authUrl={AUTH}
          onDecided={vi.fn()}
        />
      </ul>
    )
    const { rerender } = renderIn('zh', row())
    await click('通过')
    await click('通过', dialog())

    rerender(row())
    await settle()
    await click('通过', dialog())

    expect(api.approveProfile).toHaveBeenCalledTimes(1)
  })

  it('笔名已被占用 / 写明原因，这一项仍在', async () => {
    api.approveProfile.mockResolvedValue(
      failed({
        kind: 'validation',
        errors: [{ field: 'name', code: 'name_taken', message: '这个笔名已经有人用了' }],
      }),
    )
    await show()

    await click('通过', rows()[0])
    await click('通过', dialog())

    expect(within(rows()[0]!).getByRole('alert')).toHaveTextContent(
      '这个笔名已经被别人用了，没有发布。可以退回，请作者换一个。',
    )
  })

  it.each(['profile_busy', 'writer_leaving'] as const)(
    '暂时处理不了 / %s，这一项仍在',
    async (kind) => {
      api.approveProfile.mockResolvedValue(failed({ kind }))
      await show()

      await click('通过', rows()[0])
      await click('通过', dialog())

      expect(within(rows()[0]!).getByRole('alert')).toHaveTextContent(
        '有别的操作正在处理这份资料，请稍后再试',
      )
    },
  )

  it('通过资料 / 登录过期时给登录入口', async () => {
    api.approveProfile.mockResolvedValue(failed({ kind: 'login_required' }))
    await show()

    await click('通过', rows()[0])
    await click('通过', dialog())

    expect(screen.getByRole('link', { name: '去登录' })).toBeInTheDocument()
  })

  it('混用字母 / 提示，仍能通过', async () => {
    profiles = [profile({ mixedScripts: true, proposed: { name: '\u041caria', bio: '' } })]
    await show()

    expect(rows()[0]).toHaveTextContent(MIXED)
    expect(within(rows()[0]!).getByRole('button', { name: '通过' })).toBeEnabled()
  })

  const UNCOMMON = '这个笔名用了少见的文字，看起来可能像别的名字。'
  it.each([
    ['只用了少见的文字', false, UNCOMMON, MIXED],
    ['两样都是时只说混用', true, MIXED, UNCOMMON],
  ])('少见文字的笔名 / %s，仍能通过', async (_, mixedScripts, shown, left) => {
    profiles = [profile({ mixedScripts, uncommonLetters: true })]
    await show()

    expect(rows()[0]).toHaveTextContent(shown)
    expect(rows()[0]).not.toHaveTextContent(left)
    expect(within(rows()[0]!).getByRole('button', { name: '通过' })).toBeEnabled()
  })

  it('带标签的简介 / 原样显示为文字', async () => {
    const bio = '<script>alert(1)</script>'
    profiles = [profile({ proposed: { name: '<b>林二</b>', bio } })]
    const { container } = await show()

    expect(rows()[0]).toHaveTextContent(bio)
    expect(container.querySelector('script, b')).toBeNull()
  })

  it('审核陌生人的内容不伤到站长 / 笔名和简介与我们的句子隔开', async () => {
    const turn = (text: string) => `${text}\u202e`
    profiles = [
      profile({
        current: { name: turn('旧名'), bio: turn('旧简介') },
        proposed: { name: turn('新名'), bio: turn('新简介') },
      }),
    ]
    await show()

    const isolated = [...rows()[0]!.querySelectorAll('bdi')].map((element) => element.textContent)
    for (const words of ['旧名', '旧简介', '新名', '新简介']) {
      expect(isolated).toContain(turn(words))
    }
  })
})

describe('读屏分得清是谁的资料', () => {
  it.each([
    ['改了笔名', { name: '林二', bio: '写代码的人' }, '改了资料 现在公开的是「林一」'],
    ['只改了简介', { name: '林一', bio: '新的' }, '改了资料 林一'],
  ])('%s：两个按钮都说出现在公开的笔名', async (_, proposed, description) => {
    profiles = [
      profile({ proposed }),
      profile({ profileId: 'b', current: { name: '王五', bio: '' }, seen: 'seen-b' }),
    ]
    await show()

    for (const name of ['退回', '通过']) {
      const button = within(rows()[0]!).getByRole('button', { name })
      expect(button).toHaveAccessibleDescription(description)
    }
  })
})

describe('资料审核的中英文', () => {
  const words = async (lang: Lang) => {
    profiles = [profile({ mixedScripts: true, proposed: { name: '林二', bio: '中文简介' } })]
    api.approveProfile.mockResolvedValue(failed({ kind: 'profile_busy' }))
    await show(lang)
    const t =
      lang === 'zh' ? { approve: '通过', back: '退回' } : { approve: 'Approve', back: 'Return' }
    const seen: string[] = []
    await click(t.back, rows()[0])
    seen.push(dialog().textContent!)
    await click(lang === 'zh' ? '取消' : 'Cancel', dialog())
    await click(t.approve, rows()[0])
    seen.push(dialog().textContent!)
    await click(t.approve, dialog())
    seen.push(rows()[0]!.textContent!)
    return seen.join('\n')
  }

  it('中文界面的资料审核', async () => {
    const text = await words('zh')
    for (const part of ['改了资料', MIXED, '退回这份资料？', '通过这份资料？', '笔名', '简介']) {
      expect(text).toContain(part)
    }
    expect(text).toContain('有别的操作正在处理这份资料，请稍后再试')
    expect(text).not.toMatch(/Approve|Return|Pen name/)
  })

  it('英文界面的资料审核 / 界面是英文，作者写的不翻译', async () => {
    const text = await words('en')
    for (const part of [
      'Profile changes',
      'Pen name',
      'Bio',
      'Readers now see “林一”',
      'This pen name mixes letters from more than one alphabet. Some letters may look the same but be different characters.',
      'Return this profile?',
      'The author sees your reason and can change it and try again. What readers see stays as it is.',
      'Approve this profile?',
      'Readers will see the new pen name and bio.',
      'Something else is being done with this profile. Please try again shortly.',
    ]) {
      expect(text).toContain(part)
    }
    for (const written of ['林一', '林二', '中文简介']) expect(text).toContain(written)
    expect(text).not.toMatch(/改了资料|通过|退回|现在公开/)
  })
})
