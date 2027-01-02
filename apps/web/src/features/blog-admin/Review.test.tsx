/** Proves: blog-admin / 审核页、审核陌生人的内容不伤到站长 */
import { act, fireEvent, screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { renderIn } from '@/features/post-authoring/testLang'
import type { AdminFailure } from '@/lib/admin-api'
import type { ReviewDetail } from '@/lib/api-client'
import Review from './Review'

const api = {
  site: vi.fn(),
  review: vi.fn(),
  approve: vi.fn(),
  giveBack: vi.fn(),
  imageReadable: vi.fn(),
}
vi.mock('@/lib/admin-api', () => ({ createAdminApi: () => api }))

const ID = '00000000-0000-4000-8000-000000000001'
const IMAGE = '0123456789abcdef0123456789abcdef'
const UUID = '01234567-89ab-cdef-0123-456789abcdef'

const detail = (over: Partial<ReviewDetail> = {}): ReviewDetail => ({
  submissionId: ID,
  title: '示例：一篇投稿',
  penName: '林一',
  submittedAt: '2027-01-01T03:00:00Z',
  isUpdate: false,
  summary: '示例摘要',
  slug: 'sample',
  tags: ['示例'],
  language: 'zh',
  bodyMarkdown: '第一行\n第二行',
  readingMinutes: 1,
  images: [],
  publicUrl: null,
  changed: [],
  ...over,
})
const ok = <T,>(data: T) => ({ ok: true, data })
const failed = (failure: AdminFailure) => ({ ok: false, failure })

async function show(lang: 'zh' | 'en' = 'zh') {
  const view = renderIn(lang, <Review authUrl="https://curryxu.com" />)
  await act(async () => {})
  // The body is laid out after the submission is read.
  await act(() => new Promise((resolve) => setTimeout(resolve, 20)))
  return view
}
const button = (name: string) => screen.getByRole('button', { name })
const dialog = () => within(screen.getByRole('dialog'))
const click = (element: HTMLElement) => act(async () => fireEvent.click(element))
const body = (container: HTMLElement) => container.querySelector('[data-post-body]')!

beforeEach(() => {
  Object.values(api).forEach((call) => call.mockReset())
  api.site.mockResolvedValue(ok({ pendingPosts: 1 }))
  api.review.mockResolvedValue(ok(detail()))
  window.history.replaceState(null, '', `/write/admin/review?id=${ID}`)
})

describe('审核页', () => {
  it('审核页 / 先按公开后的样子显示，另列摘要、地址、语言与署名', async () => {
    await show()

    expect(api.review).toHaveBeenCalledWith(ID)
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('示例：一篇投稿')
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
    for (const text of ['示例摘要', '/posts/sample/', '中文', '示例']) {
      expect(screen.getAllByText(text, { exact: false }).length, text).toBeGreaterThan(0)
    }
    expect(document.body).toHaveTextContent('署名：林一')
    // 不带可点的作者与标签链接
    expect(screen.queryByRole('link', { name: '林一' })).toBeNull()
    expect(screen.queryByRole('link', { name: '示例' })).toBeNull()
    expect(screen.queryByText('和公开版本不一样', { exact: false })).toBeNull()
    expect(screen.queryByRole('link', { name: '看现在公开的版本' })).toBeNull()
  })

  it('审核页 / 改过的文章列出变化项，给出现在公开版本的链接', async () => {
    api.review.mockResolvedValue(
      ok(
        detail({
          isUpdate: true,
          changed: ['title', 'bodyMarkdown'],
          publicUrl: 'https://blog.curryxu.com/posts/sample/',
        }),
      ),
    )
    await show()

    expect(screen.getByText('和公开版本不一样的：标题、正文')).toBeInTheDocument()
    const live = screen.getByRole('link', { name: '看现在公开的版本' })
    expect(live).toHaveAttribute('href', 'https://blog.curryxu.com/posts/sample/')
    expect(live).toHaveAttribute('target', '_blank')
    expect(live).toHaveAttribute('rel', 'noopener noreferrer')
  })

  it('藏起来的内容 / 注释里的图片列在提到的图片里，原文里看得到注释并标出换行', async () => {
    const path = `/api/v1/admin/reviews/${ID}/images/${UUID}`
    const source = `开头\n<!-- /media/${IMAGE}-10x10.png -->\n结尾`
    api.review.mockResolvedValue(ok(detail({ bodyMarkdown: source, images: [{ id: UUID, path }] })))
    await show()

    expect(screen.getByRole('img', { name: '图片 1' })).toHaveAttribute('src', path)
    const raw = screen.getByText('正文原文').closest('details')!.querySelector('pre')!
    expect(raw.textContent).toBe(`开头↵\n<!-- /media/${IMAGE}-10x10.png -->↵\n结尾`)
    expect(raw.querySelectorAll('[aria-hidden="true"]')).toHaveLength(2)
  })

  it('审核陌生人的内容不伤到站长 / 正文消毒，外站图片只是链接，本站图片从审核接口读', async () => {
    api.review.mockResolvedValue(
      ok(
        detail({
          title: '<script>alert(1)</script>',
          tags: ['<img src=x>'],
          bodyMarkdown: [
            '<script>alert(1)</script>',
            '<img src="https://evil.example/a.png" alt="外面的图" onerror="alert(1)">',
            '![本站的图](/media/' + IMAGE + '-10x10.png)',
            '[坏链接](javascript:alert(1))',
            '[外站](https://evil.example/page)',
            '<iframe src="https://evil.example"></iframe>',
            '<form action="https://evil.example"><button>提交</button></form>',
          ].join('\n\n'),
        }),
      ),
    )
    const { container } = await show()

    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('<script>alert(1)</script>')
    const content = body(container)
    expect(content.querySelector('script, iframe, form, [onerror]')).toBeNull()
    expect([...content.querySelectorAll('img')].map((img) => img.getAttribute('src'))).toEqual([
      `/api/v1/admin/reviews/${ID}/images/${UUID}`,
    ])
    expect(content.querySelector('a[href^="javascript:"]')).toBeNull()
    for (const name of ['图片：外面的图', '外站']) {
      const link = within(content as HTMLElement).getByRole('link', { name })
      expect(link).toHaveAttribute('target', '_blank')
      expect(link.getAttribute('rel')?.split(' ')).toEqual(
        expect.arrayContaining(['noopener', 'noreferrer']),
      )
    }
  })

  it('通过 / 确认框写明文章、笔名、主页地址和简介会一起公开', async () => {
    api.approve.mockResolvedValue(ok({ publicUrl: 'https://blog.curryxu.com/posts/sample/' }))
    await show()
    await click(button('通过并发布'))

    expect(dialog().getByText('示例：一篇投稿', { exact: false })).toBeInTheDocument()
    expect(screen.getByRole('dialog')).toHaveTextContent('/posts/sample/')
    expect(screen.getByRole('dialog')).toHaveTextContent('笔名「林一」、主页地址和简介会一起公开。')
    expect(api.approve).not.toHaveBeenCalled()

    await click(dialog().getByRole('button', { name: '通过并发布' }))

    expect(api.approve).toHaveBeenCalledWith(ID)
    expect(screen.getByRole('link', { name: '查看文章' })).toHaveAttribute(
      'href',
      'https://blog.curryxu.com/posts/sample/',
    )
    expect(screen.getByRole('link', { name: '回到待审核' })).toHaveAttribute('href', '/write/admin')
    expect(screen.getByText('已通过并发布。')).toBeInTheDocument()
    // 待审核的数字重新读过
    expect(api.site).toHaveBeenCalledTimes(2)
  })

  it('通过 / 取消就什么也不做', async () => {
    await show()
    await click(button('通过并发布'))
    await click(dialog().getByRole('button', { name: '取消' }))

    expect(api.approve).not.toHaveBeenCalled()
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('退回 / 不填原因先提示，填了才发出去', async () => {
    api.giveBack.mockResolvedValue(ok(undefined))
    await show()
    await click(button('退回'))
    await click(dialog().getByRole('button', { name: '退回' }))

    const reason = dialog().getByRole('textbox', { name: '原因' })
    expect(reason).toHaveAccessibleDescription('要写原因')
    expect(reason).toHaveAttribute('aria-invalid', 'true')
    expect(api.giveBack).not.toHaveBeenCalled()

    fireEvent.change(reason, { target: { value: '  请注明出处  ' } })
    await click(dialog().getByRole('button', { name: '退回' }))

    expect(api.giveBack).toHaveBeenCalledWith(ID, '请注明出处')
    expect(screen.getByText('已退回。')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '通过并发布' })).toBeNull()
  })

  it('退回 / 超过 500 个字不发出去', async () => {
    await show()
    await click(button('退回'))
    fireEvent.change(dialog().getByRole('textbox'), { target: { value: '字'.repeat(501) } })
    await click(dialog().getByRole('button', { name: '退回' }))

    expect(dialog().getByRole('textbox')).toHaveAccessibleDescription('最多 500 个字符')
    expect(api.giveBack).not.toHaveBeenCalled()
  })

  it('退回 / 失败时原因还在', async () => {
    api.giveBack.mockResolvedValue(failed({ kind: 'review_busy' }))
    await show()
    await click(button('退回'))
    fireEvent.change(dialog().getByRole('textbox'), { target: { value: '请注明出处' } })
    await click(dialog().getByRole('button', { name: '退回' }))

    expect(dialog().getByText('有别的操作正在处理这篇文章，请稍后再试。')).toBeInTheDocument()
    expect(dialog().getByRole('textbox')).toHaveValue('请注明出处')
  })

  it('退回 / 登录续不上时，对话框里能去登录，原因还在', async () => {
    api.giveBack.mockResolvedValue(failed({ kind: 'login_required' }))
    await show()
    await click(button('退回'))
    fireEvent.change(dialog().getByRole('textbox'), { target: { value: '请注明出处' } })
    await click(dialog().getByRole('button', { name: '退回' }))

    expect(dialog().getByRole('link', { name: '去登录' })).toHaveAttribute('target', '_blank')
    expect(dialog().getByRole('textbox')).toHaveValue('请注明出处')
    expect(screen.getAllByText('需要登录')).toHaveLength(1)
  })

  it.each([
    [
      { kind: 'review_gone' },
      '这次提交已经不在等待审核了：可能作者撤回或改过，也可能已经处理过。请到「全部文章」里确认。',
    ],
  ] as const)('作者已经撤回 / %o', async (failure, said) => {
    api.approve.mockResolvedValue(failed(failure))
    await show()
    await click(button('通过并发布'))
    await click(dialog().getByRole('button', { name: '通过并发布' }))

    expect(screen.getByText(said)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: '回到待审核' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '通过并发布' })).toBeNull()
  })

  it.each<[string, AdminFailure, string, string]>([
    [
      '地址已被使用',
      { kind: 'validation', errors: [{ field: 'slug', code: 'slug_taken', message: '' }] },
      '这个地址已经被别的文章用了',
      'Another post already uses this address',
    ],
    [
      '图片没了',
      {
        kind: 'validation',
        errors: [{ field: 'bodyMarkdown', code: 'missing_image', message: '' }],
      },
      '正文里有没传上去或已删除的图片',
      'an image that didn’t upload',
    ],
    ['作者正在退出', { kind: 'writer_leaving' }, '这位作者正在退出或注销', 'leaving the blog'],
    ['有人在处理', { kind: 'review_busy' }, '有别的操作正在处理', 'Something else is being done'],
    ['服务器坏了', { kind: 'server', status: 500 }, '没有发布成功', 'It wasn’t published'],
  ])('通过失败有说明和下一步 / %s', async (_name, failure, zh, en) => {
    api.approve.mockResolvedValue(failed(failure))
    const view = await show()
    await click(button('通过并发布'))
    await click(dialog().getByRole('button', { name: '通过并发布' }))

    expect(screen.getByRole('alert')).toHaveTextContent(zh)
    view.switchTo('en')
    expect(screen.getByRole('alert')).toHaveTextContent(en)
    expect(button('Approve and publish')).toBeEnabled()
  })

  /** Both clicks arrive before the page has had a chance to disable the button. */
  const clickTwice = (element: HTMLElement) =>
    act(async () => {
      element.click()
      element.click()
    })

  it('通过 / 连点两次只发一次请求', async () => {
    api.approve.mockReturnValue(new Promise(() => {}))
    await show()
    await click(button('通过并发布'))
    await clickTwice(dialog().getByRole('button', { name: '通过并发布' }))

    expect(api.approve).toHaveBeenCalledTimes(1)
  })

  it('退回 / 连点两次只发一次请求', async () => {
    api.giveBack.mockReturnValue(new Promise(() => {}))
    await show()
    await click(button('退回'))
    fireEvent.change(dialog().getByRole('textbox'), { target: { value: '请注明出处' } })
    await clickTwice(dialog().getByRole('button', { name: '退回' }))

    expect(api.giveBack).toHaveBeenCalledTimes(1)
  })

  const LATER = [
    [
      'writer_leaving',
      '这位作者正在退出或注销，请稍后再试。',
      'This author is leaving the blog or deleting their account. Try again in a moment.',
    ],
    [
      'review_busy',
      '有别的操作正在处理这篇文章，请稍后再试。',
      'Something else is being done with this post. Try again in a moment.',
    ],
  ] as const

  it.each(LATER)('通过 / 要稍后再试（%s）：两种语言都照实说，能再点一次', async (kind, zh, en) => {
    api.approve.mockResolvedValue(failed({ kind }))
    const view = await show()
    await click(button('通过并发布'))
    await click(dialog().getByRole('button', { name: '通过并发布' }))

    expect(screen.getByRole('alert')).toHaveTextContent(zh)
    view.switchTo('en')
    expect(screen.getByRole('alert')).toHaveTextContent(en)
    await click(button('Approve and publish'))
    await click(dialog().getByRole('button', { name: 'Approve and publish' }))
    expect(api.approve).toHaveBeenCalledTimes(2)
  })

  it.each(LATER)('退回 / 要稍后再试（%s）：原因还在，能再点一次', async (kind, zh, en) => {
    api.giveBack.mockResolvedValue(failed({ kind }))
    const view = await show()
    await click(button('退回'))
    fireEvent.change(dialog().getByRole('textbox'), { target: { value: '请注明出处' } })
    await click(dialog().getByRole('button', { name: '退回' }))

    expect(dialog().getByRole('alert')).toHaveTextContent(zh)
    view.switchTo('en')
    expect(dialog().getByRole('alert')).toHaveTextContent(en)
    expect(dialog().getByRole('textbox')).toHaveValue('请注明出处')
    await click(dialog().getByRole('button', { name: 'Return' }))
    expect(api.giveBack).toHaveBeenCalledTimes(2)
    expect(api.giveBack).toHaveBeenLastCalledWith(ID, '请注明出处')
  })

  it.each([
    ['通过', 'approve', 'zh'],
    ['退回', 'giveBack', 'zh'],
    ['通过', 'approve', 'en'],
    ['退回', 'giveBack', 'en'],
  ] as const)('别的窗口已经通过 / 再点%s：不说有没有做成（%s，%s）', async (_name, call, lang) => {
    api[call].mockResolvedValue(failed({ kind: 'review_gone' }))
    await show(lang)
    const zh = lang === 'zh'
    const name =
      call === 'approve' ? (zh ? '通过并发布' : 'Approve and publish') : zh ? '退回' : 'Return'
    await click(button(name))
    if (call === 'giveBack') {
      fireEvent.change(dialog().getByRole('textbox'), { target: { value: '请注明出处' } })
    }
    await click(dialog().getByRole('button', { name }))

    const said = screen.getByText(
      zh
        ? '这次提交已经不在等待审核了：可能作者撤回或改过，也可能已经处理过。请到「全部文章」里确认。'
        : 'This submission is no longer waiting. The author may have withdrawn or changed it, or it may already have been handled. Check under “All posts”.',
    )
    const links = within(said.parentElement!).getAllByRole('link')
    expect(links.map((link) => link.getAttribute('href'))).toEqual(['/write/admin/posts'])
  })

  it('回音丢了 / 重读后已经不在等待，照实说', async () => {
    api.approve.mockResolvedValue(failed({ kind: 'network' }))
    api.review
      .mockResolvedValueOnce(ok(detail()))
      .mockResolvedValue(failed({ kind: 'review_gone' }))
    await show()
    await click(button('通过并发布'))
    await click(dialog().getByRole('button', { name: '通过并发布' }))

    expect(screen.getByText('也可能已经处理过', { exact: false })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '通过并发布' })).toBeNull()
  })

  it.each([
    ['打开时已经不在', `?id=${ID}`],
    ['地址里没有编号', ''],
  ])('审核页 / %s', async (_name, query) => {
    window.history.replaceState(null, '', `/write/admin/review${query}`)
    api.review.mockResolvedValue(failed({ kind: 'review_gone' }))
    await show()

    expect(screen.getByText('这次提交已经不在待审核里', { exact: false })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: '回到待审核' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '重试' })).toBeNull()
  })

  it('审核页 / 站长没过两步验证：没有任何文章内容', async () => {
    api.review.mockResolvedValue(failed({ kind: 'mfa_required' }))
    api.site.mockResolvedValue(failed({ kind: 'mfa_required' }))
    await show()

    expect(screen.getByText('需要两步验证')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '通过并发布' })).toBeNull()
  })

  it('审核页 / 英文界面', async () => {
    api.review.mockResolvedValue(ok(detail({ penName: null, isUpdate: true, changed: [] })))
    await show('en')

    for (const text of ['Byline: Unsigned', 'Same as the public version', 'Body source']) {
      expect(screen.getByText(text)).toBeInTheDocument()
    }
    await click(button('Approve and publish'))
    expect(screen.getByRole('dialog')).toHaveTextContent('without a byline')
  })
})
