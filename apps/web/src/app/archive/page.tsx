import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { cache } from 'react'
import { Archive } from '@/features/post-browsing'
import { apiOptions } from '@/lib/api'
import { listMonths, listPosts } from '@/lib/api-client'
import { DocumentTitle } from '@/lib/i18n/DocumentTitle'
import { translate } from '@/lib/i18n/messages'
import { requestLang } from '@/lib/i18n/server'
import { pageDescription } from '@/lib/page-descriptions'
import { pageMetadata, siteUrl } from '@/lib/page-metadata'
import { pageNumber } from '@/lib/page-number'
import { logReadFailure } from '@/lib/read-failure'

type Props = {
  searchParams: Promise<{ month?: string | string[]; page?: string | string[] }>
}

// Why cache: the title and the page both need the answers; the API is asked once per request.
// No data means the API failed, or is one from before archives (404).
const readMonths = cache(async () => {
  const { data, response, error } = await listMonths(apiOptions())
  if (!data) logReadFailure('archive', { response, error })
  return data?.items
})

const readPosts = cache(async (month: string, page: number) => {
  const { data, response, error } = await listPosts({ ...apiOptions(), query: { month, page } })
  if (!data) logReadFailure('archive', { response, error })
  return data
})

/** What the address opens, or null when it names no page. */
async function openArchive(searchParams: Props['searchParams']) {
  const { month: asked, page: raw } = await searchParams
  const page = pageNumber(raw)
  if ((asked !== undefined && typeof asked !== 'string') || page === null) return null

  const query = new URLSearchParams()
  if (asked !== undefined) query.set('month', asked)
  if (raw !== undefined) query.set('page', String(page))
  const here = query.size ? `/archive?${query}` : '/archive'

  // The months come first: an API from before archives ignores `month` and would list every
  // article.
  const months = await readMonths()
  if (!months) return { here }
  if (asked !== undefined && !months.some(({ month }) => month === asked)) return null
  const month = asked ?? months[0]?.month
  if (month === undefined) return page === 1 ? { here, months } : null
  const posts = await readPosts(month, page)
  // No articles at all: the last one was taken down between the two reads.
  if (posts && (posts.total === 0 || page > Math.ceil(posts.total / posts.pageSize))) return null
  return { here, months, month, page, posts }
}

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  // No title of its own leaves the site's, as on every other page that is not found.
  const opened = await openArchive(searchParams)
  if (!opened) return {}
  const lang = await requestLang()
  const title = translate(lang, 'archiveTitle')
  const description = pageDescription(lang, 'archive')
  // What cannot be read names no address, and stays open to be indexed (design D9). With no
  // month there is no article to read.
  const read = opened.months && (opened.month === undefined || opened.posts)
  if (!read) return { title, description }
  return pageMetadata({
    title,
    ogTitle: translate(lang, 'archive'),
    description,
    // The address asked for, without `page=1`.
    url: `${siteUrl()}${opened.here.replace(/[?&]page=1$/, '')}`,
    lang,
  })
}

export default async function ArchivePage({ searchParams }: Props) {
  const opened = await openArchive(searchParams)
  if (!opened) notFound()

  return (
    <>
      <DocumentTitle k="archiveTitle" />
      <Archive {...opened} />
    </>
  )
}
