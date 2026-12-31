import type { Metadata } from 'next'
import { MOST_RESULTS, SearchResults } from '@/features/post-search'
import SearchForm from '@/features/post-search/SearchForm'
import styles from '@/features/post-search/search.module.css'
import { apiOptions } from '@/lib/api'
import { searchPosts, type SearchPage as Found } from '@/lib/api-client'
import { DocumentTitle } from '@/lib/i18n/DocumentTitle'
import { translate, type MessageKey } from '@/lib/i18n/messages'
import { requestLang } from '@/lib/i18n/server'
import { T } from '@/lib/i18n/T'
import { logReadFailure } from '@/lib/read-failure'

const NOTICE_ID = 'search-notice'

type Props = { searchParams: Promise<{ q?: string | string[] }> }

/** What was found, or what to say instead; neither when there was nothing to search for. */
type Answer = { found?: Found; notice?: MessageKey }

async function search(q: string): Promise<Answer> {
  if (!q.trim()) return {}
  const { data, response, error } = await searchPosts({
    ...apiOptions(),
    query: { q, page_size: MOST_RESULTS },
  })
  if (data) return { found: data }
  if (response?.status === 429) return { notice: 'searchBusy' }
  if (response?.status === 400) {
    if (error.code === 'query_blank') return {}
    if (error.code === 'query_no_text') return { notice: 'searchNoText' }
    if (error.code === 'query_too_long') return { notice: 'searchTooLong' }
  }
  logReadFailure('search', { response, error })
  return { notice: 'searchFailed' }
}

/** The title never holds the words searched for (site-search / 搜索页不被收录). */
export async function generateMetadata(): Promise<Metadata> {
  return {
    title: translate(await requestLang(), 'searchTitle'),
    robots: { index: false, follow: false },
  }
}

export default async function SearchPage({ searchParams }: Props) {
  const { q: sent = '' } = await searchParams
  const q = [sent].flat()[0] ?? ''
  const { found, notice } = await search(q)
  const rejected = notice === 'searchNoText' || notice === 'searchTooLong'

  return (
    <div className={styles.page}>
      <DocumentTitle k="searchTitle" />
      <h1 className={styles.pageTitle}>
        <T k="search" />
      </h1>
      <SearchForm defaultValue={q} problemId={rejected ? NOTICE_ID : undefined} />
      {notice && (
        <div className={styles.notice}>
          <p id={NOTICE_ID} className={styles.status}>
            <T k={notice} />
          </p>
          {notice === 'searchFailed' && (
            // A plain link: it loads the page again even though the address stays the same.
            <a className={styles.retry} href={`/search?q=${encodeURIComponent(q)}`}>
              <T k="retry" />
            </a>
          )}
        </div>
      )}
      {found && <SearchResults page={found} />}
    </div>
  )
}
