import type { PostDetail } from '@/lib/api-client'
import { htmlLang, type Lang } from '@/lib/i18n/lang'
import { translate } from '@/lib/i18n/messages'
import type { ShareImage } from '@/lib/page-metadata'

/** Who wrote a post: curry (design D5), unless its writer left and it was kept anonymously. */
export function authorName(post: PostDetail, lang: Lang = 'zh'): string {
  return post.author?.departed ? translate(lang, 'formerAuthor') : 'curry'
}

/**
 * The BlogPosting data of an article, safe to put inside a <script> element (design D14). `lang`
 * is the interface's, for what the site itself says there.
 */
export function articleJsonLd(
  post: PostDetail,
  canonical: string,
  image: ShareImage,
  lang: Lang = 'zh',
): string {
  return JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'BlogPosting',
    headline: post.title,
    description: post.summary,
    image: image.url,
    datePublished: post.publishedAt,
    dateModified: post.updatedAt,
    inLanguage: htmlLang(post.language ?? 'zh'),
    author: { '@type': 'Person', name: authorName(post, lang) },
    mainEntityOfPage: canonical,
  }).replace(/</g, '\\u003c')
}
