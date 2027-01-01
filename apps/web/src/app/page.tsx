import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { cache } from 'react'
import { WriteEntry } from '@/features/post-authoring/WriteEntry'
import { Pagination, PostList } from '@/features/post-listing'
import styles from '@/features/post-listing/HomeLayout.module.css'
import ListingLayout from '@/features/post-listing/ListingLayout'
import SearchForm from '@/features/post-search/SearchForm'
import { apiOptions } from '@/lib/api'
import { getOpenWriting, listPosts } from '@/lib/api-client'
import { DocumentTitle } from '@/lib/i18n/DocumentTitle'
import { translate } from '@/lib/i18n/messages'
import { requestLang } from '@/lib/i18n/server'
import { T } from '@/lib/i18n/T'
import { pageDescription } from '@/lib/page-descriptions'
import { pageMetadata, siteUrl } from '@/lib/page-metadata'
import { logReadFailure } from '@/lib/read-failure'

const PAGE_NUMBER = /^[1-9][0-9]*$/

type Props = { searchParams: Promise<{ page?: string | string[] }> }

// Why cache: the title and the page both need the answer; the API is asked once per request.
const readPage = cache(async (page: number) => {
  const { data, response, error } = await listPosts({ ...apiOptions(), query: { page } })
  if (!data) logReadFailure('home', { response, error })
  return data
})

/** Whether anybody signed in may write; the API answers 404 while not, and unread counts as not. */
async function writingIsOpen(): Promise<boolean> {
  const { data, response, error } = await getOpenWriting(apiOptions())
  if (!data) logReadFailure('home', { response, error })
  return data !== undefined
}

/** What the address opens, or null when it names no page of the list. */
async function openHome(searchParams: Props['searchParams']) {
  const { page: raw = '1' } = await searchParams
  if (typeof raw !== 'string' || !PAGE_NUMBER.test(raw)) return null
  const page = Number(raw)
  // Larger numbers would reach the API in exponent form and be rejected as invalid.
  if (!Number.isSafeInteger(page)) return null

  // No data means the API failed or timed out: the page still answers 200 (design D10).
  const data = await readPage(page)
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : null
  if (pages !== null && page > pages) return null
  return { page, data, pages }
}

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  // No title of its own leaves the site's, as on every other page that is not found.
  const opened = await openHome(searchParams)
  if (!opened) return {}
  const lang = await requestLang()
  const title = translate(lang, 'homeTitle')
  const description = pageDescription(lang, 'home')
  // A list that cannot be read names no address, and stays open to be indexed (design D9).
  if (!opened.data) return { title, description }
  const query = opened.page === 1 ? '' : `?page=${opened.page}`
  return pageMetadata({
    title,
    ogTitle: translate(lang, 'blog'),
    description,
    url: `${siteUrl()}/${query}`,
    lang,
  })
}

export default async function HomePage({ searchParams }: Props) {
  const [opened, writingOpen] = await Promise.all([openHome(searchParams), writingIsOpen()])
  if (!opened) notFound()
  const { page, data, pages } = opened

  return (
    <>
      <DocumentTitle k="homeTitle" />
      <ListingLayout
        current={null}
        action={<WriteEntry className={styles.write} {...(writingOpen && { open: true })} />}
        search={<SearchForm />}
        heading={<T k="latestPosts" />}
      >
        {!data ? (
          <div className={styles.notice}>
            <p className={styles.status}>
              <T k="readFailed" />
            </p>
            <Link className={styles.retry} href="/">
              <T k="retry" />
            </Link>
          </div>
        ) : data.total === 0 ? (
          <div className={styles.notice}>
            <p className={`${styles.status} ${styles.empty}`}>
              <T k="noPosts" />
            </p>
          </div>
        ) : (
          <>
            <PostList posts={data.items} />
            <Pagination page={page} pages={pages!} />
          </>
        )}
      </ListingLayout>
    </>
  )
}
