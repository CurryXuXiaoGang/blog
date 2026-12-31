/** What the author is asked before readers see a change, or something is thrown away. */
import type { AdminPost, PostFields } from '@/lib/admin-api'
import { formatDate } from '@/lib/dates'
import { languageMismatch } from './languageMismatch'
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

export function publishConfirm(
  post: AdminPost | null,
  fields: PostFields,
  t: Translate,
  /** `fields.language` is then only a stand-in. */
  languageUnknown?: boolean,
): ConfirmText {
  const slug = fields.slug.trim()
  const missing = missingAltCount(fields.bodyMarkdown)
  const alt =
    missing > 0 ? [t(missing === 1 ? 'missingAlt_one' : 'missingAlt_other', { n: missing })] : []
  const looks = languageMismatch(fields.bodyMarkdown, languageUnknown ? undefined : fields.language)
  const mismatch = looks ? [t(looks === 'en' ? 'looksEnglish' : 'looksChinese')] : []
  const moved =
    post?.publicSlug && slug && slug !== post.publicSlug ? [t('addressChanges', { slug })] : []
  if (post?.status === 'published') {
    return {
      title: t('updateQuestion'),
      lines: [
        t('updateIntro'),
        t('updateReaders'),
        ...moved,
        t('updateDateKept'),
        ...alt,
        ...mismatch,
      ],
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
      ...alt,
      ...mismatch,
    ],
    confirm: t('publish'),
    cancel: t('publishCancel'),
  }
}

export const unpublishConfirm = (t: Translate): ConfirmText => ({
  title: t('unpublishQuestion'),
  lines: [t('unpublishEffect')],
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

export const discardConfirm = (t: Translate): ConfirmText => ({
  title: t('discardQuestion'),
  lines: [t('discardEffect')],
  confirm: t('discardChanges'),
  cancel: t('discardCancel'),
})
