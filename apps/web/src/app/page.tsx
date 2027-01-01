import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { cache } from 'react'
import { WriteEntry } from '@/features/post-authoring/WriteEntry'
import { AuthorCard, Pagination, PostList } from '@/features/post-listing'
import styles from '@/features/post-listing/HomeLayout.module.css'
import SearchForm from '@/features/post-search/SearchForm'
import { apiOptions } from '@/lib/api'
import { listAuthors, listPosts } from '@/lib/api-client'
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

/** Who has published; null when that cannot be said, as with the feature off (404). */
async function readAuthors() {
  const { data, response, error } = await listAuthors(apiOptions())
  if (!data) logReadFailure('home', { response, error })
  return data?.items ?? null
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
  const [opened, authors] = await Promise.all([openHome(searchParams), readAuthors()])
  if (!opened) notFound()
  const { page, data, pages } = opened

  return (
    <div className={styles.home}>
      <DocumentTitle k="homeTitle" />
      <div className={styles.titleRow}>
        <h1 className={styles.title}>
          <T k="blog" />
        </h1>
        <WriteEntry className={styles.write} />
        <SearchForm />
      </div>
      <AuthorCard authors={authors} />
      <section className={`${styles.card} ${styles.list}`} aria-labelledby="latest-posts">
        <div className={styles.listHead}>
          <h2 id="latest-posts" className={styles.listTitle}>
            <T k="latestPosts" />
          </h2>
          <div className={styles.entries}>
            {/* Plain anchors: every visit asks the server. */}
            <a className={styles.entry} href="/tags">
              <T k="tags" />
            </a>
            <a className={styles.entry} href="/archive">
              <T k="archive" />
            </a>
          </div>
        </div>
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
      </section>
    </div>
  )
}
