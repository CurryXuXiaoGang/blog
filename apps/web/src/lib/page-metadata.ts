import type { Metadata } from 'next'

/** Where the site is reached; read per request, and the same name the backend uses (design D8). */
export function siteUrl(): string {
  return process.env['PUBLIC_SITE_URL'] ?? 'https://blog.curryxu.com'
}

/** The link by which feed readers find the feed. */
export function feedAlternates(): { 'application/atom+xml': string } {
  return { 'application/atom+xml': `${siteUrl()}/feed.xml` }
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
}): Metadata {
  return {
    title: o.title,
    description: o.description,
    alternates: { canonical: o.url, types: feedAlternates() },
  }
}

/** The metadata of a page that is not to be indexed; it names no canonical address. */
export function unindexed(title?: string): Metadata {
  return { ...(title !== undefined && { title }), robots: { index: false } }
}
