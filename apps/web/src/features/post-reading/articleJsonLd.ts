import type { PostDetail } from '@/lib/api-client'
import { htmlLang } from '@/lib/i18n/lang'
import type { ShareImage } from '@/lib/page-metadata'

/** Who wrote a post: curry (design D5), unless its writer left and it was kept anonymously. */
export function authorName(post: PostDetail): string {
  return post.author?.departed ? post.author.name : 'curry'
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
    author: { '@type': 'Person', name: authorName(post) },
    mainEntityOfPage: canonical,
  }).replace(/</g, '\\u003c')
}
