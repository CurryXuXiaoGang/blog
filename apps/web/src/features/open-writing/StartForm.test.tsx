/**
 * Proves: open-writing / 开始写作
 */
import { act, fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { renderIn } from '@/features/post-authoring/testLang'
import type { AdminFailure } from '@/lib/admin-api'
import type { Lang } from '@/lib/i18n/lang'
import StartForm from './StartForm'

const api = { me: vi.fn(), openWriting: vi.fn(), startWriting: vi.fn() }
vi.mock('@/lib/admin-api', () => ({ createAdminApi: () => api }))

const router = { replace: vi.fn() }
vi.mock('next/navigation', () => ({ useRouter: () => router }))

const ok = (data: unknown) => ({ ok: true, data })
const failed = (failure: AdminFailure) => ({ ok: false, failure })
const NOT_STARTED = failed({ kind: 'not_started' })

const settle = () => act(async () => {})

async function show(lang: Lang = 'zh') {
  const view = renderIn(lang, <StartForm authUrl="https://curryxu.com" version="2027-01-01" />)
  await settle()
  return view
}

const box = (name: string) => screen.getByRole<HTMLInputElement>('textbox', { name })
const agree = () => screen.getByRole<HTMLInputElement>('checkbox')
const submitButton = (name = '开始写作') => screen.getByRole('button', { name })
const type = (name: string, value: string) => fireEvent.change(box(name), { target: { value } })

function fill() {
  type('笔名', '林一')
  type('主页地址', 'linyi')
  type('简介（可不填）', '写点日常')
  fireEvent.click(agree())
}

async function submit() {
  fireEvent.click(submitButton())
  await settle()
}

const invalid = (...errors: [string, string][]) =>
  failed({
    kind: 'validation',
    errors: errors.map(([field, code]) => ({ field, code, message: '服务器的话' })),
  })

const kept = () => {
  expect(box('笔名')).toHaveValue('林一')
  expect(box('主页地址')).toHaveValue('linyi')
  expect(box('简介（可不填）')).toHaveValue('写点日常')
}

beforeEach(() => {
  vi.resetAllMocks()
  document.cookie = 'blog_lang=; Path=/; Max-Age=0'
  api.me.mockResolvedValue(NOT_STARTED)
  api.openWriting.mockResolvedValue(ok({ guidelinesVersion: '2027-02-02' }))
  api.startWriting.mockResolvedValue(ok({ name: '林一', handle: 'linyi', bio: '' }))
})

describe('开始写作', () => {
  it.each([
    {
      lang: 'zh' as const,
      title: '开始写作',
      note: '站长通过你的第一篇文章后，笔名、主页地址和简介会一起公开。',
      fields: ['笔名', '主页地址', '简介（可不填）'],
      hint: '例如 blog.curryxu.com/authors/linyi/。用 2 到 30 个小写字母、数字或连字符，定下以后不能改。',
      agreement: '我看过并同意作者守则、用户协议和隐私政策',
      links: ['作者守则', '用户协议', '隐私政策'],
    },
    {
      lang: 'en' as const,
      title: 'Start writing',
      note: 'Your pen name, page address and bio become public once the site owner approves your first post.',
      fields: ['Pen name', 'Page address', 'Bio (optional)'],
      hint: 'For example, blog.curryxu.com/authors/linyi/. Use 2 to 30 lowercase letters, digits or hyphens. You can’t change it later.',
      agreement:
        'I have read and agree to the author guidelines, the Terms of Service and the Privacy Policy',
      links: ['author guidelines', 'Terms of Service', 'Privacy Policy'],
    },
  ])('中英文界面（$lang）：标题、字段、说明、勾选、链接与浏览器标题', async (said) => {
    const { container } = await show(said.lang)

    expect(screen.getByRole('heading', { level: 1, name: said.title })).toBeInTheDocument()
    expect(document.title).toBe(said.title)
    expect(screen.getByText(said.note)).toBeInTheDocument()
    for (const name of said.fields) expect(box(name)).toHaveValue('')
    expect(box(said.fields[1]!)).toHaveAccessibleDescription(said.hint)
    expect(screen.getByRole('checkbox', { name: said.agreement })).not.toBeChecked()
    expect(screen.getByRole('button', { name: said.title })).toBeInTheDocument()
    expect(
      said.links.map((name) => screen.getByRole('link', { name }).getAttribute('href')),
    ).toEqual([
      '/write/guidelines',
      'https://curryxu.com/legal/terms',
      'https://curryxu.com/legal/privacy',
    ])
    // opened beside the form, so that what is typed stays
    for (const name of said.links) {
      expect(screen.getByRole('link', { name })).toHaveAttribute('target', '_blank')
    }
    expect(container.textContent).not.toMatch(said.lang === 'en' ? /[\u4e00-\u9fff]/ : /Pen name/)
  })

  it('脚本没加载好就提交：表单控件都没有 name', async () => {
    const { container } = await show()

    const controls = [...container.querySelectorAll('input, textarea, button')]
    expect(controls.length).toBeGreaterThanOrEqual(5)
    expect(controls.filter((control) => control.hasAttribute('name'))).toEqual([])
    expect(container.querySelector('form')).not.toHaveAttribute('action')
  })

  it('成功：五项都带上，去 /write', async () => {
    await show()
    fill()
    await submit()

    expect(api.startWriting).toHaveBeenCalledExactlyOnceWith({
      name: '林一',
      handle: 'linyi',
      bio: '写点日常',
      guidelinesVersion: '2027-01-01',
      agreed: true,
    })
    expect(router.replace).toHaveBeenCalledWith('/write')
  })

  it.each([
    ['zh', '开始写作', '要先同意才能开始'],
    ['en', 'Start writing', 'Please agree before you start'],
  ] as const)('不勾选（%s）：不发请求并说明原因，焦点到第一个错误', async (lang, button, why) => {
    await show(lang)
    const [name, handle] = screen.getAllByRole<HTMLInputElement>('textbox')
    fireEvent.change(name!, { target: { value: '林一' } })
    fireEvent.change(handle!, { target: { value: 'linyi' } })
    fireEvent.click(screen.getByRole('button', { name: button }))
    await settle()

    expect(api.startWriting).not.toHaveBeenCalled()
    expect(agree()).toHaveAccessibleDescription(why)
    expect(agree()).toHaveAttribute('aria-invalid', 'true')
    expect(document.activeElement).toBe(agree())
    expect(name).toHaveValue('林一')
  })

  it('不填就提交：三处错误都指到字段上', async () => {
    await show()
    await submit()

    expect(api.startWriting).not.toHaveBeenCalled()
    expect(box('笔名')).toHaveAccessibleDescription('笔名要 1 到 30 个字符')
    expect(box('主页地址').getAttribute('aria-describedby')).toContain('-error')
    expect(box('主页地址')).toHaveAccessibleDescription(/地址格式不对，请照下面的要求改/)
    expect(agree()).toHaveAccessibleDescription('要先同意才能开始')
    expect(document.activeElement).toBe(box('笔名'))
  })

  it.each([
    ['handle', 'handle_invalid', '主页地址', '地址格式不对，请照下面的要求改'],
    ['handle', 'handle_taken', '主页地址', '这个地址已被使用'],
    ['handle', 'handle_retired', '主页地址', '这个地址不能用'],
    ['name', 'name_taken', '笔名', '这个笔名已经有人用了'],
    ['name', 'name_reserved', '笔名', '这个笔名是保留名，不能使用'],
    ['name', 'name_invalid', '笔名', '含有不允许的字符'],
    ['bio', 'bio_length', '简介（可不填）', '最多 100 个字符'],
  ])('不合格（%s %s）：指出字段并保留输入', async (field, code, label, why) => {
    api.startWriting.mockResolvedValue(invalid([field, code]))
    await show()
    fill()
    await submit()

    expect(box(label)).toHaveAttribute('aria-invalid', 'true')
    expect(box(label)).toHaveAccessibleDescription(new RegExp(why))
    expect(document.activeElement).toBe(box(label))
    expect(screen.queryByText('服务器的话')).toBeNull()
    kept()
    expect(router.replace).not.toHaveBeenCalled()
  })

  it.each([
    [
      'zh',
      '开始写作',
      '主页地址',
      '地址格式不对，请照下面的要求改',
      '例如 blog.curryxu.com/authors/linyi/。用 2 到 30 个小写字母、数字或连字符，定下以后不能改。',
    ],
    [
      'en',
      'Start writing',
      'Page address',
      'That address doesn’t fit the rule below',
      'For example, blog.curryxu.com/authors/linyi/. Use 2 to 30 lowercase letters, digits or hyphens. You can’t change it later.',
    ],
  ] as const)('地址格式不对（%s）：要求显示在错误下面', async (lang, button, label, why, hint) => {
    await show(lang)
    fireEvent.click(screen.getByRole('button', { name: button }))
    await settle()

    const error = screen.getByText(why)
    expect(error.compareDocumentPosition(screen.getByText(hint))).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    )
    expect(box(label)).toHaveAccessibleDescription(`${why} ${hint}`)
  })

  it.each([
    [
      { kind: 'start_limit', seconds: 5 },
      'You can start writing up to 3 times in 24 hours. Try again in about 1 hour.',
    ],
    [
      { kind: 'start_limit', seconds: 3601 },
      'You can start writing up to 3 times in 24 hours. Try again in about 2 hours.',
    ],
    [{ kind: 'too_fast', seconds: 42 }, 'Too many tries. Please wait a moment and try again.'],
  ] as [AdminFailure, string][])('整张表的失败的英文（%o）', async (failure, said) => {
    api.startWriting.mockResolvedValue(failed(failure))
    await show('en')
    const [name, handle] = screen.getAllByRole<HTMLInputElement>('textbox')
    fireEvent.change(name!, { target: { value: 'Lin' } })
    fireEvent.change(handle!, { target: { value: 'linyi' } })
    fireEvent.click(agree())
    fireEvent.click(screen.getByRole('button', { name: 'Start writing' }))
    await settle()

    expect(screen.getByRole('alert').textContent).toBe(said)
  })

  it.each([
    ['handle_taken', 'This address is taken'],
    ['handle_retired', 'This address can’t be used'],
  ])('不合格的英文（%s）', async (code, why) => {
    api.startWriting.mockResolvedValue(invalid(['handle', code]))
    await show('en')
    const [name, handle] = screen.getAllByRole<HTMLInputElement>('textbox')
    fireEvent.change(name!, { target: { value: 'Lin' } })
    fireEvent.change(handle!, { target: { value: 'linyi' } })
    fireEvent.click(agree())
    fireEvent.click(screen.getByRole('button', { name: 'Start writing' }))
    await settle()

    expect(handle).toHaveAccessibleDescription(new RegExp(why))
  })

  it('守则刚更新：请重新看一遍，取消勾选，下一次带新版本', async () => {
    api.startWriting.mockResolvedValueOnce(failed({ kind: 'guidelines_changed' }))
    await show()
    fill()
    await submit()

    expect(screen.getByRole('alert')).toHaveTextContent('守则刚更新过，请重新看一遍，再勾选同意。')
    expect(agree()).not.toBeChecked()
    kept()

    fireEvent.click(agree())
    await submit()
    expect(api.startWriting.mock.calls[1]![0]).toMatchObject({ guidelinesVersion: '2027-02-02' })
  })

  it.each([
    [{ kind: 'writers_full' }, '名额已满。有人退出后才能开始。'],
    [{ kind: 'start_limit', seconds: 7201 }, '24 小时内最多开始 3 次，约 3 小时后再试。'],
    [{ kind: 'start_limit', seconds: 5 }, '24 小时内最多开始 3 次，约 1 小时后再试。'],
    [{ kind: 'too_fast', seconds: 42 }, '操作太快，42 秒后再试'],
    [{ kind: 'server', status: 503 }, '没有成功，请重试。填的内容都还在。'],
    [{ kind: 'network' }, '没有成功，请重试。填的内容都还在。'],
  ] as [AdminFailure, string][])(
    '整张表的失败（%o）：说明原因，输入都在',
    async (failure, said) => {
      api.startWriting.mockResolvedValue(failed(failure))
      await show()
      fill()
      await submit()

      expect(screen.getByRole('alert')).toHaveTextContent(said)
      expect(submitButton()).toBeInTheDocument()
      kept()
      expect(agree()).toBeChecked()
    },
  )

  it('报错指不到任何字段时：照其他失败说明', async () => {
    api.startWriting.mockResolvedValue(invalid(['guidelinesVersion', 'invalid']))
    await show()
    fill()
    await submit()

    expect(screen.getByRole('alert')).toHaveTextContent('没有成功，请重试。填的内容都还在。')
    kept()
  })

  it('登录过期：在旁边给登录链接，输入都在', async () => {
    api.startWriting.mockResolvedValue(failed({ kind: 'login_required' }))
    await show()
    fill()
    await submit()

    expect(screen.getByRole('link', { name: '去登录' })).toHaveAttribute('target', '_blank')
    kept()
  })

  it('重复提交：发送中再点不再发', async () => {
    api.startWriting.mockReturnValue(new Promise(() => {}))
    await show()
    fill()
    await submit()
    await submit()

    expect(api.startWriting).toHaveBeenCalledTimes(1)
    expect(submitButton()).toHaveAttribute('aria-disabled', 'true')
  })

  it('已开始过的人直接到 /write', async () => {
    api.me.mockResolvedValue(ok({ isOwner: false, backupScope: 'x' }))
    await show()

    expect(router.replace).toHaveBeenCalledWith('/write')
    expect(screen.queryByRole('checkbox')).toBeNull()
  })

  it.each([
    ['zh', '你是站长，不用填这张表。', '去写文章'],
    ['en', 'You own this site, so you don’t need this form.', 'Go to writing'],
  ] as const)('站长打开开始写作页（%s）', async (lang, said, link) => {
    api.me.mockResolvedValue(ok({ isOwner: true, backupScope: null }))
    await show(lang)

    expect(screen.getByText(said)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: link })).toHaveAttribute('href', '/write')
    expect(screen.queryByRole('checkbox')).toBeNull()
    expect(router.replace).not.toHaveBeenCalled()
  })

  it('站长打开开始写作页：提交得 owner_writes 也换成这句话', async () => {
    api.startWriting.mockResolvedValue(failed({ kind: 'owner_writes' }))
    await show()
    fill()
    await submit()

    expect(screen.getByText('你是站长，不用填这张表。')).toBeInTheDocument()
    expect(screen.queryByRole('checkbox')).toBeNull()
  })

  it.each([
    [{ kind: 'login_required' }, '需要登录'],
    [{ kind: 'mfa_required' }, '需要两步验证'],
    [
      { kind: 'writing_stopped', stoppedAt: 1799129002, canLeave: false },
      '站长在 2027-01-05 14:03:22（北京时间）停了你的写作',
    ],
  ] as [AdminFailure, string][])('打开时不能填（%o）：只显示原因', async (failure, title) => {
    api.me.mockResolvedValue(failed(failure))
    await show()

    expect(screen.getByText(title)).toBeInTheDocument()
    expect(screen.queryByRole('textbox')).toBeNull()
  })

  it('打开时读不出来：可重试', async () => {
    api.me.mockResolvedValueOnce(failed({ kind: 'network' }))
    await show()
    expect(screen.queryByRole('textbox')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: '重试' }))
    await settle()

    expect(box('笔名')).toBeInTheDocument()
  })

  it('打开时：脚本画出表单之前只有标题，什么都不发出去', () => {
    api.me.mockReturnValue(new Promise(() => {}))
    render(<StartForm authUrl="https://curryxu.com" version="2027-01-01" />)

    expect(screen.getByRole('heading', { level: 1, name: '开始写作' })).toBeInTheDocument()
    expect(screen.queryByRole('textbox')).toBeNull()
    expect(api.startWriting).not.toHaveBeenCalled()
  })
})
