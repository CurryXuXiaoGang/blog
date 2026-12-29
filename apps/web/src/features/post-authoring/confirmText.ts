/** What the author is asked before readers see a change, or something is thrown away. */
import type { PostFields } from '@/lib/admin-api'
import type { AdminPost } from '@/lib/api-client'
import { formatDate } from '@/lib/dates'

/** The first line introduces the others, or says it all. */
export type ConfirmText = { title: string; lines: string[]; confirm: string; cancel: string }

/**
 * Read left to right, so whichever starts first wins: an escaped character, a comment, a fenced
 * block, a code span, or backticks that open nothing.
 */
const NOT_MARKUP =
  /\\[!-/:-@[-`{-~]|<!--[\s\S]*?-->|^ {0,3}(`{3,}|~{3,})[\s\S]*?(?:^ {0,3}\1[`~]*[ \t]*$|(?![\s\S]))|(`+)(?!`)[\s\S]*?(?<!`)\2(?!`)|`+/gm

/** Images a screen reader could say nothing about; `alt=""` marks a decorative one on purpose. */
export function missingAltCount(markdown: string): number {
  // An escaped character is only text; code only shows an image being written.
  const text = markdown.replace(NOT_MARKUP, (found) => {
    if (found.startsWith('\\')) return '_'
    return /^`+$/.test(found) ? found : ''
  })
  const images = text.match(/!\[\s*\][([]/g) ?? []
  const tags = text.match(/<img\b(?:"[^"]*"|'[^']*'|[^<>"'])*>/gi) ?? []
  return images.length + tags.filter((tag) => !/[\s"']alt(?=[\s=/>])/i.test(tag)).length
}

export function publishConfirm(post: AdminPost | null, fields: PostFields): ConfirmText {
  const slug = fields.slug.trim()
  const missing = missingAltCount(fields.bodyMarkdown)
  const alt = missing > 0 ? [`有 ${missing} 张图片没写描述`] : []
  const moved =
    post?.publicSlug && slug && slug !== post.publicSlug
      ? [`地址换成 /posts/${slug}/，旧地址自动跳过来`]
      : []
  if (post?.status === 'published') {
    return {
      title: '更新给读者看？',
      lines: [
        '立即生效：',
        '读者看到修改后的标题、摘要和正文',
        ...moved,
        '发布时间不变，页面上显示更新日期',
        ...alt,
      ],
      confirm: '更新',
      cancel: '先不更新',
    }
  }
  return {
    title: '发布这篇文章？',
    lines: [
      '发布后立即生效：',
      `任何人都能在博客首页和 /posts/${slug || '你填的地址'}/ 看到它`,
      'curryxu.com 首页的最近文章里也会出现',
      ...moved,
      post?.publishedAt
        ? `发布时间仍是 ${formatDate(post.publishedAt)}`
        : '发布时间从现在算起，之后不能改',
      ...alt,
    ],
    confirm: '发布',
    cancel: '先不发布',
  }
}

export const unpublishConfirm = (): ConfirmText => ({
  title: '下线这篇文章？',
  lines: [
    '下线后立即生效，博客首页、curryxu.com 和文章地址都看不到它，地址打开是“页面不存在”。内容保留，可以再发布。',
  ],
  confirm: '下线',
  cancel: '先不下线',
})

export const deleteConfirm = (title: string): ConfirmText => ({
  title: '删除这篇草稿？',
  lines: [`“${title.trim() || '无标题'}”删掉后找不回来。`],
  confirm: '删除草稿',
  cancel: '先不删',
})

/** For content kept on this device that was never saved, unlike changes readers do not see yet. */
export const dropConfirm = (title: string): ConfirmText => ({
  title: '丢弃没保存的内容？',
  lines: [`“${title.trim() || '无标题'}”丢弃后找不回来。`],
  confirm: '丢弃',
  cancel: '先不丢弃',
})

export const discardConfirm = (): ConfirmText => ({
  title: '放弃修改？',
  lines: ['丢掉还没更新的修改，读者看到的内容不变。'],
  confirm: '放弃修改',
  cancel: '先不放弃',
})
