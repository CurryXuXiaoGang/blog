import { describe, expect, it } from 'vitest'
import type { PostFields } from '@/lib/admin-api'
import type { AdminPost } from '@/lib/api-client'
import {
  deleteConfirm,
  discardConfirm,
  missingAltCount,
  publishConfirm,
  dropConfirm,
  unpublishConfirm,
} from './confirmText'

const FIELDS: PostFields = {
  title: '示例',
  summary: '一句话',
  slug: ' my-post ',
  bodyMarkdown: '正文',
}

function post(over: Partial<AdminPost> = {}): AdminPost {
  return {
    id: '00000000-0000-4000-8000-000000000001',
    ...FIELDS,
    slug: 'my-post',
    status: 'published',
    version: 2,
    hasUnpublishedChanges: true,
    publicSlug: 'my-post',
    publicUrl: null,
    readingMinutes: 1,
    createdAt: '2026-12-19T00:00:00Z',
    // Already the 20th in Shanghai.
    publishedAt: '2026-12-19T17:00:00Z',
    publicUpdatedAt: null,
    savedAt: '2026-12-27T13:30:00Z',
    ...over,
  }
}

const text = ({ lines }: { lines: string[] }) => lines.join('\n')

describe('发布与更新的确认', () => {
  it.each([
    ['还没建过', null],
    ['草稿', post({ status: 'draft', publicSlug: null, publishedAt: null })],
  ])('首次发布 / %s：写明地址、对外变化与发布时间', (_, from) => {
    const confirm = publishConfirm(from, FIELDS)

    expect(confirm).toMatchObject({
      title: '发布这篇文章？',
      confirm: '发布',
      cancel: '先不发布',
    })
    expect(confirm.lines).toEqual([
      '发布后立即生效：',
      '任何人都能在博客首页和 /posts/my-post/ 看到它',
      'curryxu.com 首页的最近文章里也会出现',
      '发布时间从现在算起，之后不能改',
    ])
  })

  it('再次发布 / 写原来的发布日期（上海时间），不写从现在算起', () => {
    const confirm = publishConfirm(post({ status: 'unpublished' }), FIELDS)

    expect(confirm.title).toBe('发布这篇文章？')
    expect(text(confirm)).toContain('发布时间仍是 2026-12-20')
    expect(text(confirm)).not.toContain('从现在算起')
    expect(text(confirm)).not.toContain('旧地址')
  })

  it('再次发布 / 地址改过时写明跳转', () => {
    const confirm = publishConfirm(post({ status: 'unpublished' }), { ...FIELDS, slug: 'b' })

    expect(confirm.lines).toContain('地址换成 /posts/b/，旧地址自动跳过来')
  })

  it('更新并改地址 / 写明新地址、跳转与发布时间不变', () => {
    expect(publishConfirm(post(), { ...FIELDS, slug: 'b' })).toEqual({
      title: '更新给读者看？',
      lines: [
        '立即生效：',
        '读者看到修改后的标题、摘要和正文',
        '地址换成 /posts/b/，旧地址自动跳过来',
        '发布时间不变，页面上显示更新日期',
      ],
      confirm: '更新',
      cancel: '先不更新',
    })
  })

  it('发布与更新的确认 / 地址只差首尾空白不算改', () => {
    expect(text(publishConfirm(post(), FIELDS))).not.toContain('旧地址')
  })

  it('发布与更新的确认 / 缺替代文字的图片只提示数量', () => {
    const bodyMarkdown = '![](a.png)\n\n<img src=b>'

    expect(publishConfirm(null, { ...FIELDS, bodyMarkdown }).lines.at(-1)).toBe(
      '有 2 张图片没写描述',
    )
    expect(text(publishConfirm(null, FIELDS))).not.toContain('没写描述')
  })

  it.each([
    ['![](a.png) 与 <img src=b>', 2],
    ['![ ](a.png)', 1],
    ['![][图]\n\n[图]: a.png', 1],
    ['![说明](a.png) <img src="b" alt="说明">', 0],
    ['<img alt="" src=b>', 0],
    ['<img\n  src="a>b"\n  data-alt="x">', 1],
    ['```md\n![](a.png)\n```\n\n~~~\n<img src=b>\n~~~', 0],
    ['行内的 `![](a.png)` 与 ``<img src=b>``', 0],
    ['\\![](a.png) <!-- ![](b.png) -->', 0],
  ])('发布与更新的确认 / %j 缺 %i 个替代文字', (markdown, count) => {
    expect(missingAltCount(markdown)).toBe(count)
  })
})

describe('下线与放弃修改的确认', () => {
  it('下线 / 立即生效、哪里看不到、内容保留', () => {
    const confirm = unpublishConfirm()

    expect(confirm.confirm).toBe('下线')
    for (const part of [
      '立即生效',
      '博客首页、curryxu.com 和文章地址都看不到它',
      '内容保留，可以再发布',
    ]) {
      expect(text(confirm)).toContain(part)
    }
  })

  it('放弃修改 / 丢掉什么、读者看到的不变', () => {
    const confirm = discardConfirm()

    expect(confirm.confirm).toBe('放弃修改')
    expect(text(confirm)).toContain('丢掉还没更新的修改')
    expect(text(confirm)).toContain('读者看到的内容不变')
  })
})

describe('删除草稿的入口与确认', () => {
  it('确认删除 / 写明标题与找不回来', () => {
    expect(deleteConfirm('示例')).toEqual({
      title: '删除这篇草稿？',
      lines: ['“示例”删掉后找不回来。'],
      confirm: '删除草稿',
      cancel: '先不删',
    })
  })

  it('确认删除 / 没有标题的草稿写「无标题」', () => {
    expect(deleteConfirm(' ').lines).toEqual(['“无标题”删掉后找不回来。'])
  })
})

describe('未保存内容的本机备份', () => {
  it('丢弃前确认 / 写明标题与找不回来，没有标题写「无标题」', () => {
    expect(dropConfirm('示例')).toEqual({
      title: '丢弃没保存的内容？',
      lines: ['“示例”丢弃后找不回来。'],
      confirm: '丢弃',
      cancel: '先不丢弃',
    })
    expect(dropConfirm(' ').lines).toEqual(['“无标题”丢弃后找不回来。'])
  })
})

describe('缺描述张数：转义的字符不算记号', () => {
  it.each([
    ['![a\\`](/a.jpg) ![](/b.jpg) `', 1],
    ['![\\<img src=x>](/a.jpg)', 0],
    ['![\\<!-- x](/a.jpg) ![](/b.jpg) -->', 1],
    ['\\\\<img src=x>', 1],
    ['`a\\` ![](/b.jpg)', 1],
    ['\\``![](/b.jpg)`', 0],
  ])('%j 缺 %i 个', (markdown, count) => {
    expect(missingAltCount(markdown)).toBe(count)
  })
})
