import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AdminFailure } from '@/lib/admin-api'
import ProfileForm from './ProfileForm'
import { renderIn } from './testLang'

const api = { profile: vi.fn(), saveProfile: vi.fn() }
vi.mock('@/lib/admin-api', () => ({ createAdminApi: () => api }))

const PROFILE = { handle: 'linyi', name: '林一', bio: '写数据库。' }
const found = (data = PROFILE) => ({ ok: true, data })
const failed = (failure: AdminFailure) => ({ ok: false, failure })
const refused = (field: string, code: string) =>
  failed({ kind: 'validation', errors: [{ field, code, message: '' }] })

const field = (name: string) => screen.getByRole<HTMLInputElement>('textbox', { name })
const type = (name: string, value: string) => fireEvent.change(field(name), { target: { value } })
const status = () => screen.getByRole('status')
const settle = () => act(async () => {})
async function save() {
  fireEvent.click(screen.getByRole('button', { name: '保存' }))
  await settle()
}
async function show() {
  const view = render(<ProfileForm authUrl="https://curryxu.com" />)
  await settle()
  return view
}

beforeEach(() => {
  vi.resetAllMocks()
  api.profile.mockResolvedValue(found())
  api.saveProfile.mockImplementation(async (sent) => found({ ...PROFILE, ...sent }))
})

afterEach(() => vi.restoreAllMocks())

describe('维护自己的资料', () => {
  it('维护自己的资料 / 载入笔名与简介，主页地址只读', async () => {
    await show()

    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('我的主页')
    expect(field('笔名')).toHaveValue('林一')
    expect(field('简介')).toHaveValue('写数据库。')
    expect(screen.queryByRole('textbox', { name: '主页地址' })).toBeNull()
    expect(screen.getByRole('link', { name: 'blog.curryxu.com/authors/linyi/' })).toHaveAttribute(
      'href',
      '/authors/linyi/',
    )
    expect(screen.getByText('公开显示的是笔名，不是账号昵称。')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: '回到文章列表' })).toHaveAttribute('href', '/write')
    expect(status()).toHaveTextContent('已保存')
  })

  it('维护自己的资料 / 改笔名：未保存、保存中、已保存，填回接口存下的值', async () => {
    await show()
    let answer!: (value: unknown) => void
    api.saveProfile.mockReturnValue(new Promise((resolve) => (answer = resolve)))

    type('笔名', '  林二 ')
    expect(status()).toHaveTextContent('尚未保存')
    await save()
    expect(status()).toHaveTextContent('保存中')
    expect(screen.getByRole('button', { name: '保存' })).toHaveAttribute('aria-disabled', 'true')
    await save()
    await act(async () => answer(found({ ...PROFILE, name: '林二' })))

    expect(api.saveProfile).toHaveBeenCalledTimes(1)
    expect(api.saveProfile).toHaveBeenCalledWith({ name: '  林二 ', bio: '写数据库。' })
    expect(field('笔名')).toHaveValue('林二')
    expect(status()).toHaveTextContent('已保存')
  })

  it('维护自己的资料 / 保存途中又改的内容保留，算未保存', async () => {
    await show()
    let answer!: (value: unknown) => void
    api.saveProfile.mockReturnValue(new Promise((resolve) => (answer = resolve)))

    type('笔名', '林二')
    await save()
    type('笔名', '林三')
    await act(async () => answer(found({ ...PROFILE, name: '林二' })))

    expect(field('笔名')).toHaveValue('林三')
    expect(status()).toHaveTextContent('尚未保存')
  })

  it.each([
    ['name', 'name_length', '笔名', '笔名要 1 到 30 个字符'],
    ['name', 'name_taken', '笔名', '这个笔名已经有人用了'],
    ['name', 'name_reserved', '笔名', '这个笔名是保留名，不能使用'],
    ['name', 'name_invalid', '笔名', '含有不允许的字符'],
    ['bio', 'bio_length', '简介', '最多 100 个字符'],
    ['bio', 'bio_invalid', '简介', '含有不允许的字符'],
  ])('维护自己的资料 / 重名与保留名等：%s %s', async (name, code, label, reason) => {
    api.saveProfile.mockResolvedValue(refused(name, code))
    await show()

    type(label, 'CURRY')
    await save()

    expect(field(label)).toHaveValue('CURRY')
    expect(field(label)).toHaveAttribute('aria-invalid', 'true')
    expect(field(label)).toHaveAccessibleDescription(expect.stringContaining(reason))
    expect(screen.getByRole('alert')).toHaveTextContent('保存失败')
    expect(screen.getByRole('alert')).toHaveTextContent(`${label}：${reason}`)
    expect(status()).not.toHaveTextContent('已保存')
  })

  it.each<['zh' | 'en', string, string, string]>([
    ['zh', '笔名', '保存', '保存失败：有内容不符合要求，改好后再点“保存”。'],
    [
      'en',
      'Pen name',
      'Save',
      'Couldn’t save: Some fields need fixing. Fix them, then select “Save” again.',
    ],
  ])('维护自己的资料 / 被拒后要再点保存（%s）', async (lang, label, button, words) => {
    api.saveProfile.mockResolvedValue(refused('name', 'name_taken'))
    renderIn(lang, <ProfileForm authUrl="https://curryxu.com" />)
    await settle()

    type(label, 'curry')
    fireEvent.click(screen.getByRole('button', { name: button }))
    await settle()

    expect(screen.getByRole('alert')).toHaveTextContent(words)
  })

  it('维护自己的资料 / 被拒后一改就算未保存，旧的原因消失', async () => {
    api.saveProfile.mockResolvedValue(refused('name', 'name_taken'))
    await show()
    type('笔名', 'curry')
    await save()

    type('笔名', 'curry2')

    expect(screen.queryByRole('alert')).toBeNull()
    expect(field('笔名')).not.toHaveAttribute('aria-invalid')
    expect(status()).toHaveTextContent('尚未保存')
  })

  it('维护自己的资料 / 断网时内容保留，可再保存', async () => {
    api.saveProfile.mockResolvedValueOnce(failed({ kind: 'network' }))
    await show()

    type('简介', '新的简介')
    await save()
    expect(screen.getByRole('alert')).toHaveTextContent('网络断开了')
    expect(field('简介')).toHaveValue('新的简介')
    await save()

    expect(screen.queryByRole('alert')).toBeNull()
    expect(status()).toHaveTextContent('已保存')
  })

  it('写请求的频率上限 / 改资料太快：不自动再保存，写明几秒后再试', async () => {
    api.saveProfile.mockResolvedValue(failed({ kind: 'too_fast', seconds: 40 }))
    await show()

    type('简介', '新的简介')
    await save()

    expect(screen.getByRole('alert')).toHaveTextContent('保存失败：操作太快，40 秒后再试')
    expect(field('简介')).toHaveValue('新的简介')
  })

  it('维护自己的资料 / 保存时要重新登录：链接在新标签页打开，输入保留', async () => {
    api.saveProfile.mockResolvedValue(failed({ kind: 'login_required' }))
    await show()

    type('笔名', '林二')
    await save()

    expect(screen.getByRole('link', { name: '去登录' })).toHaveAttribute('target', '_blank')
    expect(field('笔名')).toHaveValue('林二')
  })

  it('维护自己的资料 / 有未保存内容时离开要确认', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
    await show()
    const leave = () => fireEvent.click(screen.getByRole('link', { name: '回到文章列表' }))

    type('笔名', '林二')
    expect(leave()).toBe(false)
    expect(confirm).toHaveBeenCalledWith('有还没保存的内容，确定离开？')
  })

  it.each<[AdminFailure['kind'], string]>([
    ['login_required', '需要登录'],
    ['mfa_required', '需要两步验证'],
    ['not_author', '这个账号没有写作权限'],
  ])('维护自己的资料 / 读取时身份不够（%s）', async (kind, words) => {
    api.profile.mockResolvedValue(failed({ kind } as AdminFailure))

    await show()

    expect(screen.getByText(words)).toBeInTheDocument()
    expect(screen.queryByRole('textbox')).toBeNull()
  })

  it.each<[AdminFailure['kind'], string]>([
    ['profiles_off', '页面不存在'],
    ['profile_missing', '还没有作者资料'],
  ])('维护自己的资料 / 读不到可改的资料（%s）', async (kind, words) => {
    api.profile.mockResolvedValue(failed({ kind } as AdminFailure))

    await show()

    expect(screen.getByText(words)).toBeInTheDocument()
    expect(screen.queryByRole('textbox')).toBeNull()
    expect(screen.getByRole('link', { name: '回到文章列表' })).toHaveAttribute('href', '/write')
  })

  it('维护自己的资料 / 读取失败后重试', async () => {
    api.profile.mockResolvedValueOnce(failed({ kind: 'network' }))
    await show()

    expect(screen.getByText('资料读不出来')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '重试' }))
    await settle()

    expect(field('笔名')).toHaveValue('林一')
  })

  it('维护自己的资料 / 英文界面', async () => {
    renderIn('en', <ProfileForm authUrl="https://curryxu.com" />)
    await settle()

    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('My page')
    expect(field('Pen name')).toHaveValue('林一')
    expect(field('Bio')).toHaveValue('写数据库。')
  })
})

// What the API says of another writer's profile; `PROFILE` above is what an API from before says.
const PUBLIC = { ...PROFILE, proposal: null, isPublic: true, awaitsFirstPost: false }
const waits = (over: object = {}) => ({
  ...PUBLIC,
  proposal: { name: '林二', bio: '写缓存。', state: 'pending', reason: null },
  ...over,
})
const returned = {
  ...PUBLIC,
  proposal: { name: '林二', bio: '写缓存。', state: 'returned', reason: '不能冒充别人' },
}
const LABELS = {
  zh: { name: '笔名', bio: '简介', save: '保存' },
  en: { name: 'Pen name', bio: 'Bio', save: 'Save' },
}
const FIRST = {
  zh: '站长通过你的第一篇文章后，笔名、主页地址和简介会一起公开。',
  en: 'Your pen name, page address and bio become public once the site owner approves your first post.',
}
const NAME_WAITS = {
  zh: '等待站长通过，读者现在看到的是「林一」。',
  en: 'Waiting for the site owner’s approval. Readers still see “林一”.',
}

async function showIn(lang: 'zh' | 'en', data: object) {
  api.profile.mockResolvedValue(found(data as typeof PROFILE))
  const view = renderIn(lang, <ProfileForm authUrl="https://curryxu.com" />)
  await settle()
  return view
}
/** What stands at the top of the form, and is read out when it changes. */
const standing = (view: { container: HTMLElement }) =>
  view.container.querySelector('[aria-live="polite"]')
const addressLink = () => screen.queryByRole('link', { name: /curryxu\.com\/authors/ })

describe.each(['zh', 'en'] as const)('资料页写明公开了没有（%s）', (lang) => {
  const labels = LABELS[lang]

  it('资料页写明公开了没有 / 等待通过：写读者看到的笔名，输入框是自己填的', async () => {
    const view = await showIn(lang, waits())

    expect(standing(view)?.textContent).toBe(NAME_WAITS[lang])
    expect(field(labels.name)).toHaveValue('林二')
    expect(field(labels.bio)).toHaveValue('写缓存。')
    expect(addressLink()).toHaveAttribute('href', '/authors/linyi/')
  })

  it('资料页写明公开了没有 / 只改了简介', async () => {
    const proposal = { name: '林一', bio: '写缓存。', state: 'pending', reason: null }
    const view = await showIn(lang, waits({ proposal }))

    expect(standing(view)?.textContent).toBe(
      lang === 'zh'
        ? '新简介等待站长通过，读者现在看到的还是旧的。'
        : 'Your new bio is waiting for the site owner’s approval. Readers still see the old one.',
    )
    expect(field(labels.bio)).toHaveValue('写缓存。')
  })

  it('资料页写明公开了没有 / 等待通过但文章全下线了：只写在等，地址不是链接', async () => {
    const view = await showIn(lang, waits({ isPublic: false }))

    expect(standing(view)?.textContent).toBe(
      lang === 'zh' ? '等待站长通过。' : 'Waiting for the site owner’s approval.',
    )
    expect(addressLink()).toBeNull()
    expect(screen.getByText('blog.curryxu.com/authors/linyi/')).toBeInTheDocument()
  })

  it('资料页写明公开了没有 / 还没有文章公开过：地址不是链接', async () => {
    const view = await showIn(lang, { ...PUBLIC, isPublic: false, awaitsFirstPost: true })

    expect(standing(view)?.textContent).toBe(FIRST[lang])
    expect(field(labels.name)).toHaveValue('林一')
    expect(addressLink()).toBeNull()
    expect(screen.getByText('blog.curryxu.com/authors/linyi/')).toBeInTheDocument()
  })

  it('资料页写明公开了没有 / 被退回：带原因，输入框是自己填的', async () => {
    const view = await showIn(lang, returned)

    const title = lang === 'zh' ? '需要修改' : 'Changes needed'
    expect(screen.getByRole('heading', { level: 2, name: title })).toBeInTheDocument()
    expect(standing(view)?.textContent).toBe(`${title}不能冒充别人`)
    expect(field(labels.name)).toHaveValue('林二')
    expect(field(labels.bio)).toHaveValue('写缓存。')
  })

  it('资料修改的次数 / 第 11 次：写几点以后能再改，输入仍在', async () => {
    api.saveProfile.mockResolvedValue(
      failed({ kind: 'profile_limit', limit: 10, until: Date.UTC(2026, 11, 28, 1, 2, 30) }),
    )
    await showIn(lang, PUBLIC)

    type(labels.name, '林三')
    fireEvent.click(screen.getByRole('button', { name: labels.save }))
    await settle()

    // up to the whole minute, in Asia/Shanghai
    expect(screen.getByRole('alert')).toHaveTextContent(
      lang === 'zh'
        ? '24 小时内最多改 10 次资料，2026-12-28 09:03 以后可以再改'
        : 'You can change your profile up to 10 times in 24 hours. You can change it again after 2026-12-28 09:03.',
    )
    expect(field(labels.name)).toHaveValue('林三')
  })
})

describe('资料页写明公开了没有', () => {
  it('资料页写明公开了没有 / 存完以后最上面的说明变了，读屏读得到', async () => {
    api.saveProfile.mockResolvedValue(found(waits() as typeof PROFILE))
    const view = await showIn('zh', PUBLIC)
    const region = standing(view)
    // there before it has anything to say, or the change would not be read out
    expect(region).toBeEmptyDOMElement()
    expect(region?.compareDocumentPosition(field('笔名'))).toBe(Node.DOCUMENT_POSITION_FOLLOWING)

    type('笔名', '林二')
    await save()

    expect(standing(view)).toBe(region)
    expect(region?.textContent).toBe(NAME_WAITS.zh)
    expect(field('笔名')).toHaveValue('林二')
    expect(status()).toHaveTextContent('已保存')
  })

  it('资料页写明公开了没有 / 改过没有是和自己最后填的比', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
    await showIn('zh', waits())

    expect(status()).toHaveTextContent('已保存')
    type('笔名', '林一')
    expect(status()).toHaveTextContent('尚未保存')
    type('笔名', '林二')
    expect(status()).toHaveTextContent('已保存')
    fireEvent.click(screen.getByRole('link', { name: '回到文章列表' }))
    expect(confirm).not.toHaveBeenCalled()
  })

  it('资料页写明公开了没有 / 退回后原样再保存：照样发出去，重新等待', async () => {
    api.saveProfile.mockResolvedValue(found(waits() as typeof PROFILE))
    const view = await showIn('zh', returned)

    await save()

    expect(api.saveProfile).toHaveBeenCalledWith({ name: '林二', bio: '写缓存。' })
    expect(standing(view)?.textContent).toBe(NAME_WAITS.zh)
    expect(screen.queryByText('不能冒充别人')).toBeNull()
  })

  it('资料页写明公开了没有 / 站长的资料页：没有这些文字，地址是链接', async () => {
    const owners = { ...PUBLIC, handle: 'curry', name: 'curry', bio: '' }
    api.saveProfile.mockImplementation(async (sent) => found({ ...owners, ...sent }))
    const view = await showIn('zh', owners)

    type('简介', '新的简介')
    await save()

    expect(standing(view)).toBeEmptyDOMElement()
    expect(addressLink()).toHaveAttribute('href', '/authors/curry/')
    expect(status()).toHaveTextContent('已保存')
  })

  it('资料页写明公开了没有 / 旧版接口不带新字段：页面和原来一样', async () => {
    const view = await show()

    expect(standing(view)).toBeNull()
    expect(addressLink()).toHaveAttribute('href', '/authors/linyi/')
  })
})
