import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { renewSession } from '@/lib/login'
import { IsOwner } from './isOwner'
import Preview from './Preview'
import { renderIn } from './testLang'

vi.mock('@/lib/login', () => ({ renewSession: vi.fn(), renewalMark: () => 0 }))

const NOTE = '这是预览，只有你看得到。发布后，「复制」「目录」等按读者的语言显示。'
const FIELDS = {
  title: '示例',
  summary: '一句话',
  slug: 'my-post',
  bodyMarkdown: '正文',
  tags: [],
  language: 'zh' as const,
}
const SAVED = {
  fields: FIELDS,
  publishedAt: null,
  readingMinutes: 3,
  unsaved: false,
  authUrl: 'https://auth.example',
}

async function show(over: Partial<Parameters<typeof Preview>[0]> = {}) {
  const view = render(<Preview {...SAVED} {...over} />)
  await act(async () => {})
  return {
    ...view,
    async update(next: Partial<Parameters<typeof Preview>[0]>) {
      view.rerender(<Preview {...SAVED} {...next} />)
      await act(async () => {})
    },
  }
}

const withBody = (bodyMarkdown: string) => ({ fields: { ...FIELDS, bodyMarkdown } })
const postBody = (container: HTMLElement) => container.querySelector('[data-post-body]')

describe('预览', () => {
  it('预览 / 标题、阅读时长、目录与正文，写明只有作者看得到', async () => {
    const { container } = await show(withBody('# 一\n\n## 二\n\n## 三\n\n正文'))

    expect(screen.getByText(NOTE)).toBeInTheDocument()
    expect(screen.getAllByRole('heading', { level: 1 }).map((h) => h.textContent)).toEqual(['示例'])
    expect(container.querySelector('header > div')).toHaveTextContent(/^约 3 分钟读完$/)
    const toc = screen.getByRole('navigation', { name: '目录' })
    expect(within(toc).getAllByRole('link')).toHaveLength(3)
    expect(postBody(container)).toHaveTextContent(/^一 二 三 正文$/)
    expect(screen.queryByText('尚未保存')).toBeNull()
  })

  it('内容保持原文并标明语言 / 预览的标题与正文按传入的文章语言', async () => {
    const { container } = await show({ ...withBody('| a |\n| - |\n| 1 |'), language: 'en' })

    expect(screen.getByRole('heading', { level: 1 })).toHaveAttribute('lang', 'en')
    expect(postBody(container)).toHaveAttribute('lang', 'en')
    expect(container.querySelector('table')).toHaveAttribute('lang', 'en')
  })

  it('预览 / 已发布的文章：有发布日期，没有更新日期与上一篇下一篇', async () => {
    const { container } = await show({ publishedAt: '2026-12-20T04:00:00Z' })

    expect(container.querySelector('header > div')).toHaveTextContent(
      /^发布 2026-12-20约 3 分钟读完$/,
    )
    expect(screen.queryByRole('navigation')).toBeNull()
  })

  it('预览时保存失败 / 没有阅读时长时不显示时长，显示「尚未保存」', async () => {
    const { container } = await show({ readingMinutes: null, unsaved: true })

    expect(screen.getByRole('status')).toHaveTextContent('尚未保存')
    expect(container).not.toHaveTextContent('分钟读完')
    expect(postBody(container)).toHaveTextContent('正文')
  })

  it('文章页的标签 / 预览：编辑中的标签按序显示，是文字不是链接', async () => {
    const { container } = await show({ fields: { ...FIELDS, tags: ['示例', '机器学习'] } })

    const list = within(container.querySelector('header')!).getByRole('list')
    expect(
      within(list)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual(['示例', '机器学习'])
    expect(within(list).queryByRole('link')).toBeNull()
    expect(list.closest('[lang]')).toHaveAttribute('lang', 'zh-CN')
  })

  it('预览 / 内容变了就跟着变', async () => {
    const { container, update } = await show()
    await update(withBody('改过的'))

    expect(postBody(container)).toHaveTextContent(/^改过的$/)
  })

  it('预览 / 链接在新标签页打开，页内锚点照常', async () => {
    await show(withBody('## 甲\n\n[外](https://example.com/) [内](/posts/a/) [锚](#甲)'))

    for (const name of ['外', '内']) {
      expect(screen.getByRole('link', { name })).toHaveAttribute('target', '_blank')
      expect(screen.getByRole('link', { name })).toHaveAttribute('rel', 'noopener')
    }
    expect(screen.getByRole('link', { name: '锚' })).not.toHaveAttribute('target')
  })

  it('预览 / 改过正文后链接仍按新内容处理', async () => {
    const { update } = await show(withBody('[链](https://example.com/)'))
    await update(withBody('## 甲\n\n[链](#甲)'))
    expect(screen.getByRole('link', { name: '链' })).not.toHaveAttribute('target')

    await update(withBody('[链](https://example.org/)'))
    expect(screen.getByRole('link', { name: '链' })).toHaveAttribute('target', '_blank')
  })
})

describe('预览用作者的界面语言', () => {
  it('预览用作者的界面语言 / 预览中切换：说明与「尚未保存」跟着语言，正文节点不变', async () => {
    const { container, switchTo } = renderIn('en', <Preview {...SAVED} unsaved />)
    await act(async () => {})
    const body = postBody(container)

    const note =
      'This is a preview only you can see. Once published, controls like “Copy” and “Contents” follow each reader’s language.'
    expect(screen.getByText(note)).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('Not saved yet')

    switchTo('zh')
    expect(screen.getByText(NOTE)).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('尚未保存')
    expect(postBody(container)).toBe(body)
    expect(body).toHaveTextContent(/^正文$/)
  })
})

describe('预览里的图片', () => {
  const HEX = '0123456789abcdef0123456789abcdef'
  const AUTHOR = '/api/v1/admin/media/01234567-89ab-cdef-0123-456789abcdef/content'
  const read = vi.fn<(url: string) => Promise<Response>>()
  /** Every time an address is put on an image: that is what makes the browser load it again. */
  let loads: string[]

  beforeEach(() => {
    loads = []
    read.mockReset()
    vi.mocked(renewSession).mockReset().mockResolvedValue('renewed')
    vi.stubGlobal('fetch', read)
    vi.spyOn(HTMLImageElement.prototype, 'src', 'set').mockImplementation((src) => {
      loads.push(src)
    })
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  const answer = (status: number) => read.mockResolvedValue(new Response(null, { status }))
  /** Renders, and forgets the loading that rendering itself asks for. */
  async function opened() {
    await show(body)
    loads.length = 0
  }
  const fail = async (name = '图') => {
    fireEvent.error(screen.getByRole('img', { name }))
    await act(async () => {})
  }
  const body = withBody(`![图](/media/${HEX}-10x20.png)\n\n![外](https://example.com/a.png)`)

  it('本站图片改读作者接口，外部图片不变', async () => {
    await show(body)
    const image = screen.getByRole('img', { name: '图' })
    expect(image).toHaveAttribute('src', AUTHOR)
    expect([image.getAttribute('width'), image.getAttribute('height')]).toEqual(['10', '20'])
    expect(screen.getByRole('img', { name: '外' })).toHaveAttribute(
      'src',
      'https://example.com/a.png',
    )
  })

  it('已删的图在预览里仍按已删除处理：不带 deleted，404 后不续期、不重新载入', async () => {
    answer(404)
    await opened()

    await fail()

    expect(screen.getByRole('img', { name: '图' }).getAttribute('src')).toBe(AUTHOR)
    expect(read.mock.calls.map(([url]) => url)).toEqual([AUTHOR])
    expect(renewSession).not.toHaveBeenCalled()
    expect(loads).toEqual([])
  })

  it('续期后仍是 401：不重新载入', async () => {
    answer(401)
    await opened()
    await fail()

    expect(renewSession).toHaveBeenCalledOnce()
    expect(loads).toEqual([])
  })

  it('401 时续期一次后重新载入；再失败不再试', async () => {
    answer(200)
    read.mockResolvedValueOnce(new Response(null, { status: 401 }))
    await opened()
    await fail()

    expect(read.mock.calls[0]?.[0]).toBe(AUTHOR)
    expect(renewSession).toHaveBeenCalledExactlyOnceWith('https://auth.example', 0)
    expect(loads).toEqual([AUTHOR])

    await fail()
    expect(renewSession).toHaveBeenCalledOnce()
    expect(loads).toHaveLength(1)
    expect(screen.getByRole('img', { name: '图' })).toHaveAttribute('alt', '图')
  })

  it('续期不成就不重新载入', async () => {
    answer(401)
    vi.mocked(renewSession).mockResolvedValue('login_required')
    await opened()
    await fail()

    expect(loads).toEqual([])
  })

  it('问的时候图片换了地址：不把旧地址放回去', async () => {
    let respond!: (response: Response) => void
    read.mockReturnValue(new Promise((resolve) => (respond = resolve)))
    await opened()
    await fail()
    const image = screen.getByRole('img', { name: '图' })
    image.setAttribute('src', 'https://example.com/b.png')
    await act(async () => respond(new Response(null, { status: 200 })))

    expect(loads).toEqual([])
  })

  it('别的图片已经续过期：直接重新载入', async () => {
    answer(200)
    await opened()
    await fail()

    expect(renewSession).not.toHaveBeenCalled()
    expect(loads).toEqual([AUTHOR])
  })

  it('图片已删除或读不到：不续期，不重新载入', async () => {
    answer(404)
    await opened()
    await fail()
    expect(renewSession).not.toHaveBeenCalled()
    expect(loads).toEqual([])
  })

  it('外部图片打不开：什么也不做', async () => {
    await opened()
    await fail('外')

    expect(read).not.toHaveBeenCalled()
  })
})

describe('预览', () => {
  const body = '![外面的图](https://elsewhere.example/a.png)\n\n[外站](https://elsewhere.example/)'

  it.each([
    ['其他作者', false, 0],
    ['站长', true, 1],
  ])('其他作者的外站图片 / %s', async (_who, isOwner, images) => {
    const { container } = render(
      <IsOwner value={isOwner}>
        <Preview {...SAVED} {...withBody(body)} />
      </IsOwner>,
    )
    await act(async () => {})

    const content = postBody(container)!
    expect(content.querySelectorAll('img')).toHaveLength(images)
    const link = within(content as HTMLElement).getByRole('link', { name: '外站' })
    expect(link).toHaveAttribute('target', '_blank')
    const rel = link.getAttribute('rel')!.split(' ')
    expect(rel).toContain('noopener')
    // 公开后别人的外站链接不带来源，预览一样
    expect(rel.includes('noreferrer')).toBe(!isOwner)
    if (!isOwner) {
      expect(
        within(content as HTMLElement).getByRole('link', { name: '图片：外面的图' }),
      ).toHaveAttribute('href', 'https://elsewhere.example/a.png')
    }
  })
})
