import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { cache } from 'react'
import { Article } from '@/features/post-reading'
import styles from '@/features/post-reading/post.module.css'
import { apiOptions } from '@/lib/api'
import { getPost } from '@/lib/api-client'
import { T } from '@/lib/i18n/T'
import { logReadFailure } from '@/lib/read-failure'

type Props = {
  params: Promise<{ slug: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

// Cached per request, so that the title and the page share one call to the API.
const load = cache((slug: string) =>
  getPost({ ...apiOptions(), path: { slug }, redirect: 'manual' }),
)

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { data } = await load((await params).slug)
  // Without an article the site title from the layout stays, and nothing is to be indexed: this
  // read can fail after the proxy's one succeeded, and then the status is already 200.
  return data ? { title: data.title } : { robots: { index: false } }
}

export default async function PostPage({ params, searchParams }: Props) {
  const { slug } = await params
  const { data, response, error } = await load(slug)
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

  return <Article post={data} />
}
