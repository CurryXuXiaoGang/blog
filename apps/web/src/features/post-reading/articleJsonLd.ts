import type { PostDetail } from '@/lib/api-client'
import { htmlLang, type Lang } from '@/lib/i18n/lang'
import { translate } from '@/lib/i18n/messages'
import { siteUrl, type ShareImage } from '@/lib/page-metadata'

/**
 * Who wrote a post: whoever left and kept it, without a page; else the pen name and author page;
 * nobody for an unsigned post; the site's one name with the feature off. `lang` is the
 * interface's, for what the site itself says there.
 */
function authorData({ author, unsigned }: PostDetail, lang: Lang) {
  // first: such a post is also unsigned, and must not pass for the site's
  if (author?.departed) return { '@type': 'Person', name: translate(lang, 'formerAuthor') }
  if (author) {
    const url = `${siteUrl()}/authors/${author.handle}/`
    return { '@type': 'Person', name: author.name, url }
  }
  return unsigned ? undefined : { '@type': 'Person', name: 'curry' }
}

/** The BlogPosting data of an article, safe to put inside a <script> element (design D14). */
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
    author: authorData(post, lang),
    mainEntityOfPage: canonical,
  }).replace(/</g, '\\u003c')
}
