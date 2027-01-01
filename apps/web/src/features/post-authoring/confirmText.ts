/** What the author is asked before readers see a change, or something is thrown away. */
import type { AdminPost, PostFields } from '@/lib/admin-api'
import { formatDate } from '@/lib/dates'
import { languageMismatch } from './languageMismatch'
import { isPending } from './saveController'
import type { Translate } from './useWriteText'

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

/** What the author may have overlooked; none of it keeps the post back. */
function reminders(fields: PostFields, t: Translate, languageUnknown?: boolean): string[] {
  const missing = missingAltCount(fields.bodyMarkdown)
  const alt =
    missing > 0 ? [t(missing === 1 ? 'missingAlt_one' : 'missingAlt_other', { n: missing })] : []
  const looks = languageMismatch(fields.bodyMarkdown, languageUnknown ? undefined : fields.language)
  const mismatch = looks ? [t(looks === 'en' ? 'looksEnglish' : 'looksChinese')] : []
  return [...alt, ...mismatch]
}

/** The reason why it was returned is still there, and goes with what is asked about. */
const isReturned = (post: AdminPost | null) => post?.review?.state === 'returned'

const movesAddress = (post: AdminPost | null, slug: string) =>
  Boolean(post?.publicSlug && slug && slug !== post.publicSlug)

export function publishConfirm(
  post: AdminPost | null,
  fields: PostFields,
  t: Translate,
  /** `fields.language` is then only a stand-in. */
  languageUnknown?: boolean,
): ConfirmText {
  const slug = fields.slug.trim()
  const noticed = reminders(fields, t, languageUnknown)
  const moved = movesAddress(post, slug) ? [t('addressChanges', { slug })] : []
  if (post?.status === 'published') {
    return {
      title: t('updateQuestion'),
      lines: [t('updateIntro'), t('updateReaders'), ...moved, t('updateDateKept'), ...noticed],
      confirm: t('update'),
      cancel: t('updateCancel'),
    }
  }
  return {
    title: t('publishQuestion'),
    lines: [
      t('publishIntro'),
      t('publishVisible', { slug: slug || t('yourAddress') }),
      t('publishOnHome'),
      ...moved,
      post?.publishedAt
        ? t('publishDateKept', { date: formatDate(post.publishedAt) })
        : t('publishDateNow'),
      ...noticed,
    ],
    confirm: t('publish'),
    cancel: t('publishCancel'),
  }
}

/** What a writer is asked before the site owner gets the post to decide on. */
export function submitConfirm(
  post: AdminPost | null,
  fields: PostFields,
  t: Translate,
  languageUnknown?: boolean,
  /** Left out where the post will show none, or it is not known which. */
  penName?: string,
): ConfirmText {
  const slug = fields.slug.trim()
  const isUpdate = post?.status === 'published'
  return {
    title: t('submitQuestion'),
    lines: [
      t('submitEffect'),
      ...(isUpdate ? [t('submitKeepsOld')] : []),
      t('submitVisible', { slug: slug || t('yourAddress') }),
      ...(penName === undefined ? [] : [t('submitSigned', { name: penName })]),
      ...(movesAddress(post, slug) ? [t('submitMoves', { slug })] : []),
      ...(isReturned(post) ? [t('submitDropsReason')] : []),
      ...reminders(fields, t, languageUnknown),
    ],
    confirm: t('submitForReview'),
    cancel: t('submitCancel'),
  }
}

export const withdrawConfirm = (t: Translate): ConfirmText => ({
  title: t('withdrawQuestion'),
  lines: [t('withdrawEffect'), t('withdrawCounts')],
  confirm: t('withdraw'),
  cancel: t('withdrawCancel'),
})

export const unpublishConfirm = (t: Translate, post?: AdminPost | null): ConfirmText => ({
  title: t('unpublishQuestion'),
  lines: [t('unpublishEffect'), ...(isPending(post ?? null) ? [t('withdrawnToo')] : [])],
  confirm: t('unpublish'),
  cancel: t('unpublishCancel'),
})

export const deleteConfirm = (title: string, t: Translate): ConfirmText => ({
  title: t('deleteQuestion'),
  lines: [t('deleteEffect', { title: title.trim() || t('untitled') })],
  confirm: t('deleteDraft'),
  cancel: t('deleteCancel'),
})

/** For content kept on this device that was never saved, unlike changes readers do not see yet. */
export const dropConfirm = (title: string, t: Translate): ConfirmText => ({
  title: t('dropQuestion'),
  lines: [t('dropEffect', { title: title.trim() || t('untitled') })],
  confirm: t('discard'),
  cancel: t('dropCancel'),
})

export const discardConfirm = (t: Translate, post?: AdminPost | null): ConfirmText => ({
  title: t('discardQuestion'),
  lines: [t('discardEffect'), ...(isReturned(post ?? null) ? [t('discardDropsReason')] : [])],
  confirm: t('discardChanges'),
  cancel: t('discardCancel'),
})
