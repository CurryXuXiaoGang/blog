import type { Metadata } from 'next'
import type { Lang } from '@/lib/i18n/lang'

/** Where the site is reached; read per request, and the same name the backend uses (design D8). */
export function siteUrl(): string {
  return process.env['PUBLIC_SITE_URL'] ?? 'https://blog.curryxu.com'
}

/** The link by which feed readers find the feed. */
export function feedAlternates(): { 'application/atom+xml': string } {
  return { 'application/atom+xml': `${siteUrl()}/feed.xml` }
}

/** A picture for a share card; `url` is absolute. */
export type ShareImage = { url: string; width: number; height: number; alt: string }

/** The picture of a page that has none of its own: `public/og-default.png` (design D13). */
export function defaultShareImage(): ShareImage {
  return { url: `${siteUrl()}/og-default.png`, width: 1200, height: 630, alt: 'curryxu' }
}

/**
 * The metadata of a page that may be indexed; `url` is its canonical address. Next merges metadata
 * shallowly, so the feed link has to be given again wherever `alternates` is set (design D10).
 */
export function pageMetadata(o: {
  title: string
  /** The title on a share card, without the site's name. */
  ogTitle: string
  description: string
  url: string
  /** The article's language on its own page, the interface's elsewhere. */
  lang: Lang
  image?: ShareImage
  /** Given for an article only. */
  article?: { publishedTime: string; modifiedTime: string }
}): Metadata {
  const card = {
    title: o.ogTitle,
    description: o.description,
    url: o.url,
    siteName: 'curryxu',
    // As htmlLang: anything but 'en' is Chinese.
    locale: o.lang === 'en' ? 'en_US' : 'zh_CN',
    images: [o.image ?? defaultShareImage()],
  }
  return {
    title: o.title,
    description: o.description,
    alternates: { canonical: o.url, types: feedAlternates() },
    openGraph: o.article
      ? { ...card, type: 'article', ...o.article }
      : { ...card, type: 'website' },
    // Next fills the rest of the Twitter card from the Open Graph fields.
    twitter: { card: 'summary_large_image' },
  }
}

/** The metadata of a page that is not to be indexed; it names no canonical address. */
export function unindexed(title?: string): Metadata {
  return { ...(title !== undefined && { title }), robots: { index: false } }
}
