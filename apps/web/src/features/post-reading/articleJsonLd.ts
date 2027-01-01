import type { PostDetail } from '@/lib/api-client'
import { htmlLang } from '@/lib/i18n/lang'
import { siteUrl, type ShareImage } from '@/lib/page-metadata'

/** The pen name and author page; nobody for an unsigned post; the site's one name with the feature off. */
function authorData({ author, unsigned }: PostDetail) {
  if (author) {
    const url = `${siteUrl()}/authors/${author.handle}/`
    return { '@type': 'Person', name: author.name, url }
  }
  return unsigned ? undefined : { '@type': 'Person', name: 'curry' }
}

/** The BlogPosting data of an article, safe to put inside a <script> element (design D14). */
export function articleJsonLd(post: PostDetail, canonical: string, image: ShareImage): string {
  return JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'BlogPosting',
    headline: post.title,
    description: post.summary,
    image: image.url,
    datePublished: post.publishedAt,
    dateModified: post.updatedAt,
    inLanguage: htmlLang(post.language ?? 'zh'),
    author: authorData(post),
    mainEntityOfPage: canonical,
  }).replace(/</g, '\\u003c')
}
