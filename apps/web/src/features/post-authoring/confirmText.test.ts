import { describe, expect, it } from 'vitest'
import type { PostFields } from '@/lib/admin-api'
import type { AdminPost } from '@/lib/api-client'
import {
  deleteConfirm,
  discardConfirm,
  missingAltCount,
  publishConfirm,
  dropConfirm,
  submitConfirm,
  unpublishConfirm,
  withdrawConfirm,
} from './confirmText'
import { write } from './messages'
import type { Translate } from './useWriteText'

const zh: Translate = (key, values) => write('zh', key, values)
const en: Translate = (key, values) => write('en', key, values)

const FIELDS: PostFields = {
  title: '示例',
  summary: '一句话',
  slug: ' my-post ',
  bodyMarkdown: '正文',
  tags: [],
  language: 'zh',
}

function post(over: Partial<AdminPost> = {}): AdminPost {
  return {
    id: '00000000-0000-4000-8000-000000000001',
    ...FIELDS,
    slug: 'my-post',
    status: 'published',
    language: 'zh',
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
    review: null,
    ...over,
  }
}

const text = ({ lines }: { lines: string[] }) => lines.join('\n')

describe('发布与更新的确认', () => {
  it.each([
    ['还没建过', null],
    ['草稿', post({ status: 'draft', publicSlug: null, publishedAt: null })],
  ])('首次发布 / %s：写明地址、对外变化与发布时间', (_, from) => {
    const confirm = publishConfirm(from, FIELDS, zh)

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
    const confirm = publishConfirm(post({ status: 'unpublished' }), FIELDS, zh)

    expect(confirm.title).toBe('发布这篇文章？')
    expect(text(confirm)).toContain('发布时间仍是 2026-12-20')
    expect(text(confirm)).not.toContain('从现在算起')
    expect(text(confirm)).not.toContain('旧地址')
  })

  it('再次发布 / 地址改过时写明跳转', () => {
    const confirm = publishConfirm(post({ status: 'unpublished' }), { ...FIELDS, slug: 'b' }, zh)

    expect(confirm.lines).toContain('地址换成 /posts/b/，旧地址自动跳过来')
  })

  it('更新并改地址 / 写明新地址、跳转与发布时间不变', () => {
    expect(publishConfirm(post(), { ...FIELDS, slug: 'b' }, zh)).toEqual({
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
    expect(text(publishConfirm(post(), FIELDS, zh))).not.toContain('旧地址')
  })

  it('发布与更新的确认 / 缺替代文字的图片只提示数量', () => {
    const bodyMarkdown = '![](a.png)\n\n<img src=b>'

    expect(publishConfirm(null, { ...FIELDS, bodyMarkdown }, zh).lines.at(-1)).toBe(
      '有 2 张图片没写描述',
    )
    expect(text(publishConfirm(null, FIELDS, zh))).not.toContain('没写描述')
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
    const confirm = unpublishConfirm(zh)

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
    const confirm = discardConfirm(zh)

    expect(confirm.confirm).toBe('放弃修改')
    expect(text(confirm)).toContain('丢掉还没更新的修改')
    expect(text(confirm)).toContain('读者看到的内容不变')
  })
})

describe('删除草稿的入口与确认', () => {
  it('确认删除 / 写明标题与找不回来', () => {
    expect(deleteConfirm('示例', zh)).toEqual({
      title: '删除这篇草稿？',
      lines: ['“示例”删掉后找不回来。'],
      confirm: '删除草稿',
      cancel: '先不删',
    })
  })

  it('确认删除 / 没有标题的草稿写「无标题」', () => {
    expect(deleteConfirm(' ', zh).lines).toEqual(['“无标题”删掉后找不回来。'])
  })
})

describe('未保存内容的本机备份', () => {
  it('丢弃前确认 / 写明标题与找不回来，没有标题写「无标题」', () => {
    expect(dropConfirm('示例', zh)).toEqual({
      title: '丢弃没保存的内容？',
      lines: ['“示例”丢弃后找不回来。'],
      confirm: '丢弃',
      cancel: '先不丢弃',
    })
    expect(dropConfirm(' ', zh).lines).toEqual(['“无标题”丢弃后找不回来。'])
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

describe('写作页面的英文界面：确认框', () => {
  const draft = post({ status: 'draft', publicSlug: null, publishedAt: null })
  const images = (n: number) => ({ ...FIELDS, bodyMarkdown: '![](a.png)\n'.repeat(n) })

  it('写作页面的英文界面 / 发布确认框：首次发布，1 张图片没写描述', () => {
    expect(publishConfirm(draft, images(1), en)).toEqual({
      title: 'Publish this post?',
      lines: [
        'As soon as you publish:',
        'Anyone can see it on the blog home and at /posts/my-post/',
        'It also appears under recent posts on the curryxu.com home page',
        'The publish date is set now and can’t be changed later',
        '1 image has no description',
      ],
      confirm: 'Publish',
      cancel: 'Cancel',
    })
  })

  it('写作页面的英文界面 / 发布确认框：2 张图片没写描述用复数', () => {
    expect(publishConfirm(draft, images(2), en).lines.at(-1)).toBe('2 images have no description')
  })

  it('写作页面的英文界面 / 发布确认框：没填地址；再次发布写原来的日期与新地址', () => {
    expect(publishConfirm(null, { ...FIELDS, slug: '' }, en).lines[1]).toBe(
      'Anyone can see it on the blog home and at /posts/your-address/',
    )
    const again = publishConfirm(post({ status: 'unpublished' }), { ...FIELDS, slug: 'b' }, en)

    expect(again.lines).toContain(
      'The address changes to /posts/b/, and the old one redirects to it',
    )
    expect(again.lines).toContain('The publish date is still 2026-12-20')
  })

  it('写作页面的英文界面 / 发布确认框：更新', () => {
    expect(publishConfirm(post(), FIELDS, en)).toEqual({
      title: 'Update what readers see?',
      lines: [
        'As soon as you update:',
        'Readers see the new title, summary and body',
        'The publish date stays the same, and the page shows when it was updated',
      ],
      confirm: 'Update',
      cancel: 'Cancel',
    })
  })

  it('写作页面的英文界面 / 下线与放弃修改的确认框', () => {
    expect(unpublishConfirm(en)).toEqual({
      title: 'Unpublish this post?',
      lines: [
        'It disappears right away from the blog home, curryxu.com and its own address, which will show “Page not found”. The content is kept and can be published again.',
      ],
      confirm: 'Unpublish',
      cancel: 'Cancel',
    })
    expect(discardConfirm(en)).toEqual({
      title: 'Discard changes?',
      lines: [
        'This removes the changes you haven’t published yet. What readers see stays the same.',
      ],
      confirm: 'Discard changes',
      cancel: 'Cancel',
    })
  })

  it('写作页面的英文界面 / 删除与丢弃的确认框：标题原样，没有标题写 Untitled', () => {
    expect(deleteConfirm('{slug}$&', en)).toEqual({
      title: 'Delete this draft?',
      lines: ['“{slug}$&” can’t be recovered after it’s deleted.'],
      confirm: 'Delete draft',
      cancel: 'Cancel',
    })
    expect(dropConfirm('{slug}$&', en)).toEqual({
      title: 'Discard unsaved work?',
      lines: ['“{slug}$&” can’t be recovered after it’s discarded.'],
      confirm: 'Discard',
      cancel: 'Cancel',
    })
    expect(deleteConfirm(' ', en).lines).toEqual([
      '“Untitled” can’t be recovered after it’s deleted.',
    ])
    expect(dropConfirm(' ', en).lines).toEqual([
      '“Untitled” can’t be recovered after it’s discarded.',
    ])
  })
})

describe('语言与正文明显不符时提醒', () => {
  const english = { ...FIELDS, bodyMarkdown: `![](a.png) ${'word '.repeat(50)}` }
  const chinese = { ...FIELDS, language: 'en' as const, bodyMarkdown: '字'.repeat(300) }

  it.each([
    ['发布', null],
    ['更新', post()],
  ])('语言与正文明显不符时提醒 / %s确认框多一行，排在最后', (_, from) => {
    expect(publishConfirm(from, english, zh).lines.slice(-2)).toEqual([
      '有 1 张图片没写描述',
      '正文看起来是英文，文章语言选的是中文',
    ])
    expect(publishConfirm(from, chinese, zh).lines.at(-1)).toBe(
      '正文看起来是中文，文章语言选的是 English',
    )
  })

  it('语言与正文明显不符时提醒 / 英文界面的文案', () => {
    expect(publishConfirm(null, english, en).lines.at(-1)).toBe(
      'The body looks like English, but the post language is Chinese',
    )
    expect(publishConfirm(null, chinese, en).lines.at(-1)).toBe(
      'The body looks like Chinese, but the post language is English',
    )
  })

  it('语言与正文明显不符时提醒 / 语言未知时不提醒', () => {
    expect(text(publishConfirm(null, english, zh, true))).not.toContain('正文看起来')
  })
})

describe('按文章状态提供操作：提交审核的确认', () => {
  const asWriter: Translate = (key, values) => write('zh', key, values, false)
  const asEnglishWriter: Translate = (key, values) => write('en', key, values, false)
  const EFFECT = '提交后要等站长通过才公开，等待期间不能改。'
  const draft = post({ status: 'draft', publicSlug: null, publishedAt: null })

  const PUBLIC = '通过后，所有人都能在博客首页和 /posts/my-post/ 看到它，不用登录'
  const SIGNED = '会写着你的笔名「林一」'
  const returned = {
    state: 'returned',
    submittedAt: '2026-12-27T13:30:00Z',
    reason: '请注明出处',
  } as const

  it('提交新文章 / 写明要等站长通过、等待期间不能改，通过后在哪里能看到、会写笔名', () => {
    expect(submitConfirm(draft, FIELDS, asWriter, false, '林一')).toEqual({
      title: '提交审核？',
      lines: [EFFECT, PUBLIC, SIGNED],
      confirm: '提交审核',
      cancel: '先不提交',
    })
  })

  it('提交修改并改地址 / 写明通过之前读者看旧内容、通过后才换地址', () => {
    const fields = { ...FIELDS, slug: 'moved', bodyMarkdown: '![](/media/a.png)' }

    expect(submitConfirm(post(), fields, asWriter, false, '林一').lines).toEqual([
      EFFECT,
      '通过之前，读者看到的还是旧内容',
      '通过后，所有人都能在博客首页和 /posts/moved/ 看到它，不用登录',
      SIGNED,
      '通过后地址换成 /posts/moved/，旧地址自动跳过来',
      '有 1 张图片没写描述',
    ])
  })

  it('语言与正文明显不符时提醒 / 提交时也提醒', () => {
    const body = 'This body is clearly written in English, with plenty of words in every line. '
    const fields = { ...FIELDS, bodyMarkdown: body.repeat(5) }

    expect(text(submitConfirm(draft, fields, asWriter))).toContain('正文看起来是英文')
    expect(text(submitConfirm(draft, fields, asWriter, true))).not.toContain('正文看起来是英文')
  })

  it('撤回 / 写明可以修改、公开要重新提交', () => {
    expect(withdrawConfirm(asWriter)).toEqual({
      title: '撤回这次提交？',
      lines: ['撤回后可以修改，想公开要重新提交审核。', '撤回不会退还提交次数'],
      confirm: '撤回',
      cancel: '先不撤回',
    })
  })

  it('等待审核时下线 / 只有修改在等待审核时才写一起撤回', () => {
    const review = { state: 'pending', submittedAt: '2026-12-27T13:30:00Z', reason: null } as const

    expect(unpublishConfirm(asWriter, post({ review })).lines).toHaveLength(2)
    expect(unpublishConfirm(asWriter, post()).lines).toHaveLength(1)
  })

  it('其他作者的确认框 / 没有笔名可写时不写署名，其余照写', () => {
    expect(submitConfirm(draft, FIELDS, asWriter).lines).toEqual([EFFECT, PUBLIC])
  })

  it.each([
    ['草稿', draft],
    ['已发布', post()],
    ['已下线', post({ status: 'unpublished' })],
  ])('其他作者的确认框 / 再次提交（%s）：被退回的才写上一次的原因会删掉', (_, from) => {
    const line = '再次提交后，上一次退回的原因会删掉'
    const pending = { ...returned, state: 'pending', reason: null } as const

    expect(submitConfirm({ ...from, review: returned }, FIELDS, asWriter).lines).toContain(line)
    for (const review of [null, pending]) {
      expect(submitConfirm({ ...from, review }, FIELDS, asWriter).lines).not.toContain(line)
    }
  })

  it.each([
    ['已发布', post()],
    ['已下线', post({ status: 'unpublished' })],
  ])('其他作者的确认框 / 放弃修改（%s）：被退回的才写原因一起删掉', (_, from) => {
    const effect = '丢掉还没公开的修改，读者看到的内容不变。'

    expect(discardConfirm(asWriter, { ...from, review: returned }).lines).toEqual([
      effect,
      '站长写的原因也会一起删掉',
    ])
    expect(discardConfirm(asWriter, from).lines).toEqual([effect])
  })

  it('其他作者的确认框 / 下线：除了不提 curryxu.com，与原来的意思一样', () => {
    expect(unpublishConfirm(asWriter).lines).toEqual([
      '下线后立即生效，博客首页和文章地址都看不到它，地址打开是“页面不存在”。内容保留，再公开要重新提交审核。',
    ])
    expect(unpublishConfirm(asEnglishWriter).lines).toEqual([
      'It disappears right away from the blog home and its own address, which will show “Page not found”. The content is kept; to make it public again, submit it for review.',
    ])
  })

  it.each([
    ['中文', asWriter],
    ['英文', asEnglishWriter],
  ])('其他作者的确认框 / 四个都不提 curryxu.com（%s）', (_, t) => {
    const from = post({ review: returned })
    for (const confirm of [
      submitConfirm(from, FIELDS, t),
      discardConfirm(t, from),
      unpublishConfirm(t, from),
      withdrawConfirm(t),
    ]) {
      expect(text(confirm)).not.toContain('curryxu.com')
    }
  })

  it('写作页面的英文界面 / 其他作者的确认框逐字', () => {
    const from = post({ review: returned })

    expect(submitConfirm(from, FIELDS, asEnglishWriter, false, '林一').lines).toEqual([
      'It becomes public only after the site owner approves it. You can’t edit it while it waits.',
      'Until then, readers still see the old version',
      'Once approved, anyone can see it on the blog home and at /posts/my-post/, without signing in',
      'It shows your pen name “林一”',
      'Once you submit again, the reason for the last return is deleted',
    ])
    expect(discardConfirm(asEnglishWriter, from).lines.at(-1)).toBe(
      'The reason the site owner wrote is deleted too',
    )
    expect(withdrawConfirm(asEnglishWriter).lines.at(-1)).toBe(
      'Withdrawing doesn’t give back a submission',
    )
  })

  it('写作页面的英文界面 / 提交与撤回的确认', () => {
    const fields = { ...FIELDS, slug: 'moved' }
    for (const { title, lines, confirm, cancel } of [
      submitConfirm(post(), fields, asEnglishWriter),
      submitConfirm(draft, fields, asEnglishWriter),
      withdrawConfirm(asEnglishWriter),
    ]) {
      expect([title, ...lines, confirm, cancel].join(' ')).not.toMatch(
        /[\u3000-\u303f\u4e00-\u9fff\uff00-\uffef{}]/,
      )
    }
  })
})
