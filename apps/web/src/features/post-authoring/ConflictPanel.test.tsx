import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { AdminPost } from '@/lib/admin-api'
import ConflictPanel from './ConflictPanel'
import { renderIn } from './testLang'

const mine = {
  title: '同一个标题',
  summary: '本机摘要',
  slug: 'my-post',
  bodyMarkdown: '乙\n\n第二段',
  tags: [] as string[],
  language: 'zh' as const,
}

const theirs: AdminPost = {
  id: '00000000-0000-4000-8000-000000000001',
  title: '同一个标题',
  summary: '别处摘要',
  slug: 'my-post',
  bodyMarkdown: '甲',
  status: 'draft',
  language: 'zh',
  version: 2,
  hasUnpublishedChanges: false,
  publicSlug: null,
  publicUrl: null,
  readingMinutes: 1,
  createdAt: '2026-12-20T00:00:00Z',
  publishedAt: null,
  publicUpdatedAt: null,
  savedAt: '2026-12-27T14:05:00Z',
}

describe('两处修改的冲突处理', () => {
  it('手机与电脑先后保存 / 说明原因与别处版本的保存时间', () => {
    render(<ConflictPanel mine={mine} theirs={theirs} onMine={vi.fn()} onTheirs={vi.fn()} />)

    expect(screen.getByRole('alert')).toHaveTextContent(
      '内容已在别处改过。别处版本上次保存 2026-12-27 22:05。',
    )
  })

  it('手机与电脑先后保存 / 只列不同的字段，别处版本在上，本机内容在下', () => {
    render(<ConflictPanel mine={mine} theirs={theirs} onMine={vi.fn()} onTheirs={vi.fn()} />)

    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual([
      '摘要',
      '正文',
    ])
    expect(screen.getAllByRole('term').map((term) => term.textContent)).toEqual([
      '别处版本',
      '本机内容',
      '别处版本',
      '本机内容',
    ])
    expect(
      screen
        .getAllByRole('definition')
        .slice(0, 2)
        .map((text) => text.textContent),
    ).toEqual(['别处摘要', '本机摘要'])
    expect(screen.getAllByRole('textbox')).toEqual([
      screen.getByRole('textbox', { name: '正文 别处版本' }),
      screen.getByRole('textbox', { name: '正文 本机内容' }),
    ])
    expect(screen.getByRole('textbox', { name: '正文 别处版本' })).toHaveValue('甲')
    expect(screen.getByRole('textbox', { name: '正文 本机内容' })).toHaveValue('乙\n\n第二段')
    for (const text of screen.getAllByRole('textbox')) expect(text).toHaveAttribute('readonly')
  })

  it('两处修改的冲突处理 / 空的一边写「（空）」，正文也一样', () => {
    render(
      <ConflictPanel
        mine={{ ...mine, summary: '', bodyMarkdown: '' }}
        theirs={theirs}
        onMine={vi.fn()}
        onTheirs={vi.fn()}
      />,
    )

    const texts = screen.getAllByRole('definition').map((text) => text.textContent)
    expect([texts[0], texts[1], texts[3]]).toEqual(['别处摘要', '（空）', '（空）'])
    expect(screen.getAllByRole('textbox')).toHaveLength(1)
  })

  it('选择用本机内容 / 两个按钮各做各的', () => {
    const onMine = vi.fn()
    const onTheirs = vi.fn()
    render(<ConflictPanel mine={mine} theirs={theirs} onMine={onMine} onTheirs={onTheirs} />)

    fireEvent.click(screen.getByRole('button', { name: '用本机内容覆盖' }))
    expect([onMine.mock.calls.length, onTheirs.mock.calls.length]).toEqual([1, 0])
    fireEvent.click(screen.getByRole('button', { name: '改用别处的版本' }))
    expect([onMine.mock.calls.length, onTheirs.mock.calls.length]).toEqual([1, 1])
  })
})

describe('写作页面的英文界面', () => {
  it('写作页面的英文界面 / 冲突面板是英文，两份内容标中文', () => {
    renderIn(
      'en',
      <ConflictPanel
        mine={{ ...mine, summary: '' }}
        theirs={theirs}
        onMine={vi.fn()}
        onTheirs={vi.fn()}
      />,
    )

    expect(screen.getByRole('alert')).toHaveTextContent(
      'This post was changed elsewhere. The other version was last saved 2026-12-27 22:05.',
    )
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual([
      'Summary',
      'Body',
    ])
    expect(screen.getAllByRole('term').map((term) => term.textContent)).toEqual([
      'Other version',
      'Mine',
      'Other version',
      'Mine',
    ])
    const [theirSummary, mySummary] = screen.getAllByRole('definition')
    expect(theirSummary).toHaveAttribute('lang', 'zh-CN')
    expect(mySummary).toHaveTextContent('(empty)')
    expect(mySummary).not.toHaveAttribute('lang')
    for (const text of screen.getAllByRole('textbox')) expect(text).toHaveAttribute('lang', 'zh-CN')
    expect(screen.getByRole('button', { name: 'Use the other version' })).toBeInTheDocument()
  })
})

describe('两台设备改标签', () => {
  const same = { ...mine, summary: '别处摘要', bodyMarkdown: '甲' }
  const texts = () => screen.getAllByRole('definition').map((text) => text.textContent)
  const names = () => screen.queryAllByRole('heading', { level: 2 }).map((h) => h.textContent)
  const panel = (mineTags: string[], theirTags?: string[]) => (
    <ConflictPanel
      mine={{ ...same, tags: mineTags }}
      theirs={theirTags ? { ...theirs, tags: theirTags } : theirs}
      onMine={vi.fn()}
      onTheirs={vi.fn()}
    />
  )

  it('两台设备改标签 / 列出两组标签，用「、」连接', () => {
    render(panel(['乙', '丙'], ['甲', 'FastAPI']))

    expect(names()).toEqual(['标签'])
    expect(texts()).toEqual(['甲、FastAPI', '乙、丙'])
  })

  it('两台设备改标签 / 空的一边写「（空）」', () => {
    render(panel(['乙']))

    expect(texts()).toEqual(['（空）', '乙'])
  })

  it('两台设备改标签 / 英文界面用逗号连接', () => {
    renderIn('en', panel(['乙', '丙'], []))

    expect(names()).toEqual(['Tags'])
    expect(texts()).toEqual(['(empty)', '乙, 丙'])
  })

  it('两台设备改标签 / 回应没有 tags 与没有标签相同，不列出', () => {
    render(panel([]))

    expect(names()).toEqual([])
  })
})

describe('两处修改的冲突处理：文章语言', () => {
  const panel = (mineLanguage?: 'zh' | 'en', theirLanguage?: 'zh' | 'en') => {
    // Undefined as the editor passes it for mine, and as an answer without the field has it.
    const others: AdminPost = { ...theirs }
    delete others.language
    render(
      <ConflictPanel
        mine={{ ...mine, language: mineLanguage }}
        theirs={{ ...others, ...(theirLanguage && { language: theirLanguage }) }}
        onMine={vi.fn()}
        onTheirs={vi.fn()}
      />,
    )
    return screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)
  }
  const values = () =>
    screen
      .getAllByRole('definition')
      .slice(0, 2)
      .map((value) => [value.textContent, value.getAttribute('lang')])

  it('语言参与自动保存与冲突处理 / 两处改语言：列在最前，各用所选语言的名字', () => {
    expect(panel('zh', 'en')).toEqual(['文章语言', '摘要', '正文'])
    expect(values()).toEqual([
      ['English', 'en'],
      ['中文', 'zh-CN'],
    ])
  })

  it('上线期间新旧版本混用仍能写作 / 回应里没有语言：别处版本不当作中文', () => {
    expect(panel('en')).toEqual(['文章语言', '摘要', '正文'])
    expect(values()).toEqual([
      ['（空）', null],
      ['English', 'en'],
    ])
  })

  it('上线期间新旧版本混用仍能写作 / 回应里没有语言：两边都不知道就不列', () => {
    expect(panel()).toEqual(['摘要', '正文'])
  })
})

describe('两处修改的冲突处理：内容按各自的语言标注', () => {
  const values = () =>
    screen
      .getAllByRole('definition')
      .filter((each) => !['中文', 'English', '（空）'].includes(each.textContent ?? ''))
      .map((each) => each.getAttribute('lang'))
  const body = (name: string) => screen.getByRole('textbox', { name })

  it('作者写的内容不翻译 / 冲突两侧各按自己的语言，标签仍标 zh-CN', () => {
    render(
      <ConflictPanel
        mine={{ ...mine, language: 'en', tags: ['乙'] }}
        theirs={{ ...theirs, language: 'zh', tags: ['甲'] }}
        onMine={vi.fn()}
        onTheirs={vi.fn()}
      />,
    )

    // Language names apart: summary, tags, body; theirs before mine.
    expect(values()).toEqual(['zh-CN', 'en', 'zh-CN', 'zh-CN', 'zh-CN', 'en'])
    expect(body('正文 别处版本')).toHaveAttribute('lang', 'zh-CN')
    expect(body('正文 本机内容')).toHaveAttribute('lang', 'en')
  })

  it('作者写的内容不翻译 / 冲突里语言未知的一边标 zh-CN', () => {
    const unreported: AdminPost = { ...theirs }
    delete unreported.language
    render(
      <ConflictPanel
        mine={{ ...mine, language: 'en' }}
        theirs={unreported}
        onMine={vi.fn()}
        onTheirs={vi.fn()}
      />,
    )

    expect(body('正文 别处版本')).toHaveAttribute('lang', 'zh-CN')
    expect(body('正文 本机内容')).toHaveAttribute('lang', 'en')
  })
})
