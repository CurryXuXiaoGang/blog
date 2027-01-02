import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { cache } from 'react'
// Not through an index: whoever imports one downloads everything in it.
import FollowButton from '@/features/author-follows/FollowButton'
import { AuthorPage } from '@/features/author-profile'
import { apiOptions } from '@/lib/api'
import { getAuthor, listPosts } from '@/lib/api-client'
import { DocumentTitle } from '@/lib/i18n/DocumentTitle'
import { translate } from '@/lib/i18n/messages'
import { requestLang } from '@/lib/i18n/server'
import { pageMetadata, siteUrl } from '@/lib/page-metadata'
import { pageNumber } from '@/lib/page-number'
import { HANDLE, logReadFailure } from '@/lib/read-failure'

type Props = {
  params: Promise<{ handle: string }>
  searchParams: Promise<{ page?: string | string[] }>
}

// Why cache: the title and the page both need the answers; the API is asked once per request.
// Null is no such author (or the feature off); undefined is a read that failed.
const readAuthor = cache(async (handle: string) => {
  const { data, response, error } = await getAuthor({ ...apiOptions(), path: { handle } })
  if (!data) logReadFailure('author', { response, error }, handle)
  return response?.status === 404 ? null : data
})

const readPosts = cache(async (author: string, page: number) => {
  const query = { author, page }
  const { data, response, error } = await listPosts({ ...apiOptions(), query })
  if (!data) logReadFailure('author', { response, error }, author)
  return data
})

/** What the address opens, or null when it names no page. */
async function openAuthor({ params, searchParams }: Props) {
  const [{ handle }, { page: raw }] = await Promise.all([params, searchParams])
  const page = pageNumber(raw)
  if (page === null || !HANDLE.test(handle)) return null
  const author = await readAuthor(handle)
  if (author === null) return null

  const base = `/authors/${handle}/`
  const here = raw === undefined ? base : `${base}?page=${page}`
  const posts = author ? await readPosts(handle, page) : undefined
  if (posts && page > Math.max(1, Math.ceil(posts.total / posts.pageSize))) return null
  return { author, posts, page, base, here }
}

export async function generateMetadata(props: Props): Promise<Metadata> {
  const opened = await openAuthor(props)
  // No title of its own leaves the site's, as on every other page that is not found.
  if (!opened) return {}
  const lang = await requestLang()
  const { author, posts, page, base } = opened
  if (!author) return { title: translate(lang, 'authorsTitle') }
  const { name } = author
  const title = translate(lang, 'authorTitle', { name })
  const description = author.bio || translate(lang, 'authorDescription', { name })
  // What cannot be read names no address, and stays open to be indexed.
  if (!posts) return { title, description }
  const query = page === 1 ? '' : `?page=${page}`
  return pageMetadata({
    title,
    ogTitle: name,
    description,
    url: `${siteUrl()}${base}${query}`,
    lang,
  })
}

export default async function AuthorRoute(props: Props) {
  const opened = await openAuthor(props)
  if (!opened) notFound()
  return (
    <>
      {opened.author ? (
        <DocumentTitle k="authorTitle" v={{ name: opened.author.name }} />
      ) : (
        <DocumentTitle k="authorsTitle" />
      )}
      <AuthorPage
        {...opened}
        // Absent from an older API, which means it cannot.
        follow={
          opened.author?.followable ? <FollowButton handle={opened.author.handle} /> : undefined
        }
      />
    </>
  )
}
