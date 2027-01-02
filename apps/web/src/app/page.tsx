import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { cache } from 'react'
import { WriteEntry } from '@/features/post-authoring/WriteEntry'
import { Pagination, PostList } from '@/features/post-listing'
import styles from '@/features/post-listing/HomeLayout.module.css'
import ListingLayout from '@/features/post-listing/ListingLayout'
import { ListingTitle } from '@/features/post-listing/ListingTitle'
import { HotHeading, SortTabs } from '@/features/post-listing/SortTabs'
import { SORT_TEXT } from '@/features/post-listing/sortText'
import SearchForm from '@/features/post-search/SearchForm'
import { apiOptions } from '@/lib/api'
import { getOpenWriting, listPosts } from '@/lib/api-client'
import { DocumentTitle } from '@/lib/i18n/DocumentTitle'
import { translate } from '@/lib/i18n/messages'
import { requestLang } from '@/lib/i18n/server'
import { T } from '@/lib/i18n/T'
import { followingOf, hotRequested, sortsOf } from '@/lib/list-sort'
import { pageDescription } from '@/lib/page-descriptions'
import { pageMetadata, siteUrl } from '@/lib/page-metadata'
import { logReadFailure } from '@/lib/read-failure'

const PAGE_NUMBER = /^[1-9][0-9]*$/

type Props = { searchParams: Promise<{ page?: string | string[]; sort?: string | string[] }> }

// Why cache: the title and the page both need the answer; the API is asked once per request.
const readPage = cache(async (page: number, hot: boolean) => {
  const query = hot ? { page, sort: 'likes' as const } : { page }
  const { data, response, error } = await listPosts({ ...apiOptions(), query })
  if (!data) logReadFailure('home', { response, error })
  return { data, status: response?.status }
})

/** Whether anybody signed in may write; the API answers 404 while not, and unread counts as not. */
async function writingIsOpen(): Promise<boolean> {
  const { data, response, error } = await getOpenWriting(apiOptions())
  if (!data) logReadFailure('home', { response, error })
  return data !== undefined
}

/** What the address opens, or null when it names no page of the list. */
async function openHome(searchParams: Props['searchParams']) {
  const { page: raw = '1', sort } = await searchParams
  const hot = hotRequested(sort)
  if (hot === null) return null
  if (typeof raw !== 'string' || !PAGE_NUMBER.test(raw)) return null
  const page = Number(raw)
  // Larger numbers would reach the API in exponent form and be rejected as invalid.
  if (!Number.isSafeInteger(page)) return null

  // No data means the API failed or timed out: the page still answers 200 (design D10).
  const { data, status } = await readPage(page, hot)
  // Likes switched off, or an API from before the orders: the latest list is not the hot one.
  if (hot && (status === 404 || (data && !sortsOf(data).includes('likes')))) return null
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : null
  if (pages !== null && page > pages) return null
  return { page, hot, base: hot ? '/?sort=hot' : '/', data, pages }
}

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  // No title of its own leaves the site's, as on every other page that is not found.
  const opened = await openHome(searchParams)
  if (!opened) return {}
  const lang = await requestLang()
  const { page, hot, base } = opened
  const title = hot ? SORT_TEXT[lang].hotTitle : translate(lang, 'homeTitle')
  const description = pageDescription(lang, 'home')
  // A list that cannot be read names no address, and stays open to be indexed (design D9).
  if (!opened.data) return { title, description }
  const query = page === 1 ? '' : `${hot ? '&' : '?'}page=${page}`
  return pageMetadata({
    title,
    ogTitle: hot ? SORT_TEXT[lang].hot : translate(lang, 'blog'),
    description,
    url: `${siteUrl()}${base}${query}`,
    lang,
  })
}

export default async function HomePage({ searchParams }: Props) {
  const [opened, writingOpen] = await Promise.all([openHome(searchParams), writingIsOpen()])
  if (!opened) notFound()
  const { page, hot, base, data, pages } = opened
  // "Latest" alone is no choice, so there are tabs only with something beside it.
  const liked = sortsOf(data).includes('likes')
  const following = followingOf(data)
  const tabs =
    liked || following ? (
      <SortTabs base="/" current={hot ? 'hot' : 'latest'} hot={liked} following={following} />
    ) : undefined

  return (
    <>
      {hot ? (
        <ListingTitle titles={{ zh: SORT_TEXT.zh.hotTitle, en: SORT_TEXT.en.hotTitle }} />
      ) : (
        <DocumentTitle k="homeTitle" />
      )}
      <ListingLayout
        current={null}
        ranking={sortsOf(data).includes('views')}
        action={<WriteEntry className={styles.write} {...(writingOpen && { open: true })} />}
        search={<SearchForm />}
        heading={hot ? <HotHeading /> : <T k="latestPosts" />}
        tabs={tabs}
        quietHeading={hot || tabs !== undefined}
      >
        {!data ? (
          <div className={styles.notice}>
            <p className={styles.status}>
              <T k="readFailed" />
            </p>
            <Link className={styles.retry} href={hot && page > 1 ? `${base}&page=${page}` : base}>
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
            <Pagination page={page} pages={pages!} base={base} />
          </>
        )}
      </ListingLayout>
    </>
  )
}
