import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { cache } from 'react'
import { Pagination } from '@/features/post-listing'
import styles from '@/features/post-listing/HomeLayout.module.css'
import ListingLayout from '@/features/post-listing/ListingLayout'
import { ListingTitle } from '@/features/post-listing/ListingTitle'
import RankingList from '@/features/post-listing/RankingList'
import { RANKING_TEXT } from '@/features/post-listing/rankingText'
import { RankingWords } from '@/features/post-listing/RankingWords'
import SearchForm from '@/features/post-search/SearchForm'
import { apiOptions } from '@/lib/api'
import { listPosts } from '@/lib/api-client'
import { requestLang } from '@/lib/i18n/server'
import { T } from '@/lib/i18n/T'
import { sortsOf } from '@/lib/list-sort'
import { pageDescription } from '@/lib/page-descriptions'
import { pageMetadata, siteUrl } from '@/lib/page-metadata'
import { pageNumber } from '@/lib/page-number'
import { logReadFailure } from '@/lib/read-failure'
import { writingIsOpen } from '@/lib/writing-open'

type Props = { searchParams: Promise<{ page?: string | string[] }> }

// Why cache: the title and the page both need the answer; the API is asked once per request.
const readPage = cache(async (page: number) => {
  const query = { page, sort: 'views' as const }
  const { data, response, error } = await listPosts({ ...apiOptions(), query })
  if (!data) logReadFailure('ranking', { response, error })
  return { data, status: response?.status }
})

/** What the address opens, or null when it names no page of the ranking. */
async function openRanking(searchParams: Props['searchParams']) {
  const page = pageNumber((await searchParams).page)
  if (page === null) return null
  const { data, status } = await readPage(page)
  // Views switched off, or an API from before the orders: it would answer with the latest list.
  if (status === 404 || (data && !sortsOf(data).includes('views'))) return null
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : null
  if (pages !== null && page > pages) return null
  return { page, data, pages }
}

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  // No title of its own leaves the site's, as on every other page that is not found.
  const opened = await openRanking(searchParams)
  if (!opened) return {}
  const lang = await requestLang()
  const { title, heading } = RANKING_TEXT[lang]
  const description = pageDescription(lang, 'home')
  // A list that cannot be read names no address, and stays open to be indexed.
  if (!opened.data) return { title, description }
  const query = opened.page === 1 ? '' : `?page=${opened.page}`
  const url = `${siteUrl()}/ranking${query}`
  return pageMetadata({ title, ogTitle: heading, description, url, lang })
}

export default async function RankingPage({ searchParams }: Props) {
  const [opened, writingOpen] = await Promise.all([
    openRanking(searchParams),
    writingIsOpen('ranking'),
  ])
  if (!opened) notFound()
  const { page, data, pages } = opened

  return (
    <>
      <ListingTitle titles={{ zh: RANKING_TEXT.zh.title, en: RANKING_TEXT.en.title }} />
      <ListingLayout
        current="ranking"
        ranking={sortsOf(data).includes('views')}
        writingOpen={writingOpen}
        search={<SearchForm />}
        heading={<RankingWords k="heading" />}
      >
        {!data ? (
          <div className={styles.notice}>
            <p className={styles.status}>
              <T k="readFailed" />
            </p>
            <Link className={styles.retry} href={page > 1 ? `/ranking?page=${page}` : '/ranking'}>
              <T k="retry" />
            </Link>
          </div>
        ) : data.total === 0 ? (
          <div className={styles.notice}>
            <p className={`${styles.status} ${styles.empty}`}>
              <RankingWords k="empty" />
            </p>
          </div>
        ) : (
          <>
            <RankingList posts={data.items} first={(page - 1) * data.pageSize + 1} />
            <Pagination page={page} pages={pages!} base="/ranking" />
          </>
        )}
      </ListingLayout>
    </>
  )
}
