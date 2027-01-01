import { cache } from 'react'
import type { PostDetail } from '@/lib/api-client'
import type { Lang } from '@/lib/i18n/lang'
import { defaultShareImage, siteUrl, type ShareImage } from '@/lib/page-metadata'
import { renderMarkdown } from './renderMarkdown'

/**
 * Cached per request: the metadata, the structured data and the body share one rendering. `guest`
 * is always a boolean, because `undefined` and `false` would be two renderings (design D8).
 */
export const renderArticle = cache((source: string, language: Lang, guest: boolean) =>
  renderMarkdown(source, { language, guest }),
)

/** The picture of an article's page: its own first suitable one, or the site's. */
export async function articleShareImage(post: PostDetail): Promise<ShareImage> {
  const { shareImage } = await renderArticle(
    post.bodyMarkdown,
    post.language ?? 'zh',
    post.guest ?? false,
  )
  if (!shareImage) return defaultShareImage()
  const { path, width, height, alt } = shareImage
  return { url: `${siteUrl()}${path}`, width, height, alt: alt || post.title }
}
