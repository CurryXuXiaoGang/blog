import type { Metadata, Viewport } from 'next'
import { notFound } from 'next/navigation'
import { cache } from 'react'
// Not through an index: whoever imports one downloads everything in it.
import FollowButton from '@/features/author-follows/FollowButton'
import PostTag from '@/features/post-listing/PostTag'
import { Article, articleJsonLd, articleShareImage } from '@/features/post-reading'
import styles from '@/features/post-reading/post.module.css'
import ActionRail from '@/features/post-reactions/ActionRail'
import { RelatedPosts } from '@/features/post-search'
import { ViewCount } from '@/features/post-views'
import { apiOptions } from '@/lib/api'
import { getPost, relatedPosts } from '@/lib/api-client'
import { requestLang } from '@/lib/i18n/server'
import { T } from '@/lib/i18n/T'
import { pageMetadata, unindexed } from '@/lib/page-metadata'
import { logReadFailure } from '@/lib/read-failure'

type Props = {
  params: Promise<{ slug: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

// Only here: the bar at the bottom of a phone has to reach the edges of the screen (design D21).
export const viewport: Viewport = { viewportFit: 'cover' }

// Cached per request, so that the title and the page share one call to the API.
const load = cache((slug: string) =>
  getPost({ ...apiOptions(), path: { slug }, redirect: 'manual' }),
)

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { data } = await load((await params).slug)
  // Without an article the site title from the layout stays, and nothing is to be indexed: this
  // read can fail after the proxy's one succeeded, and then the status is already 200.
  if (!data) return unindexed()
  const { title, summary: description, url, publishedAt, updatedAt } = data
  return pageMetadata({
    title,
    ogTitle: title,
    description,
    url,
    // An article that names no language is Chinese.
    lang: data.language ?? 'zh',
    image: await articleShareImage(data),
    article: { publishedTime: publishedAt, modifiedTime: updatedAt },
  })
}

export default async function PostPage({ params, searchParams }: Props) {
  const { slug } = await params
  const [{ data, response, error }, related] = await Promise.all([
    load(slug),
    // Extra to the article, so it waits less for these than for the article itself.
    relatedPosts({ ...apiOptions(), path: { slug }, signal: AbortSignal.timeout(1000) }),
  ])
  if (response?.status === 404) notFound()

  if (!data) {
    logReadFailure('article', { response, error }, slug)
    const query = new URLSearchParams(
      Object.entries(await searchParams).flatMap(([name, value]) =>
        [value ?? []].flat().map((item) => [name, item]),
      ),
    ).toString()
    return (
      <>
        <p>
          <T k="readFailed" />
        </p>
        {/* A plain link: the retry has to go back through the server for a fresh status. */}
        <a className={styles.retry} href={`/posts/${slug}/${query && `?${query}`}`}>
          <T k="retry" />
        </a>
      </>
    )
  }

  if (!related.data) logReadFailure('related', related, slug)
  // An API from before the counts sends none, during a release or after a rollback.
  const views = data.views ?? null
  const jsonLd = articleJsonLd(data, data.url, await articleShareImage(data), await requestLang())
  return (
    <>
      <script
        type="application/ld+json"
        // eslint-disable-next-line react/no-danger -- JSON.stringify 的结果且 < 已转义（design D14）
        dangerouslySetInnerHTML={{ __html: jsonLd }}
      />
      <Article
        post={data}
        Tag={PostTag}
        follow={(handle) => <FollowButton handle={handle} />}
        stats={views !== null && <ViewCount key={slug} slug={slug} views={views} />}
        rail={
          <ActionRail
            key={slug}
            slug={slug}
            likes={data.likes ?? null}
            url={data.url}
            title={data.title}
          />
        }
        related={<RelatedPosts posts={related.data?.items ?? []} />}
      />
    </>
  )
}
