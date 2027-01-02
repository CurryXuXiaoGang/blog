import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { cache } from 'react'
import FollowingList from '@/features/author-follows/FollowingList'
import { WriteEntry } from '@/features/post-authoring/WriteEntry'
import styles from '@/features/post-listing/HomeLayout.module.css'
import ListingLayout from '@/features/post-listing/ListingLayout'
import { ListingTitle } from '@/features/post-listing/ListingTitle'
import { FollowingHeading, SortTabs } from '@/features/post-listing/SortTabs'
import { SORT_TEXT } from '@/features/post-listing/sortText'
import SearchForm from '@/features/post-search/SearchForm'
import { apiOptions } from '@/lib/api'
import { listPosts } from '@/lib/api-client'
import type { Lang } from '@/lib/i18n/lang'
import { requestLang } from '@/lib/i18n/server'
import { followingOf, sortsOf } from '@/lib/list-sort'
import { unindexed } from '@/lib/page-metadata'
import { pageNumber } from '@/lib/page-number'
import { logReadFailure } from '@/lib/read-failure'

type Props = { searchParams: Promise<{ page?: string | string[] }> }

const titleIn = (lang: Lang) => `${SORT_TEXT[lang].following} · curryxu`

// The public list says which tabs there are and whether following is on. Nothing here is about
// the reader. Why cache: the title and the page both need the answer.
const readSwitches = cache(async () => {
  const { data, response, error } = await listPosts({ ...apiOptions(), query: { page: 1 } })
  if (!data) logReadFailure('following', { response, error })
  return data
})

/** What the address opens, or null when it names no page: also with following switched off. */
async function openFollowing(searchParams: Props['searchParams']) {
  const page = pageNumber((await searchParams).page)
  if (page === null) return null
  // No data means the API failed or timed out: the page still answers 200.
  const data = await readSwitches()
  if (data && !followingOf(data)) return null
  return { page, data }
}

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  // No title of its own leaves the site's, as on every other page that is not found.
  if (!(await openFollowing(searchParams))) return {}
  return unindexed(titleIn(await requestLang()))
}

export default async function FollowingPage({ searchParams }: Props) {
  const opened = await openFollowing(searchParams)
  if (!opened) notFound()
  const { page, data } = opened
  const tabs = data ? (
    <SortTabs base="/" current="following" hot={sortsOf(data).includes('likes')} following />
  ) : undefined

  return (
    <>
      <ListingTitle titles={{ zh: titleIn('zh'), en: titleIn('en') }} />
      <ListingLayout
        current={null}
        ranking={sortsOf(data).includes('views')}
        action={<WriteEntry className={styles.write} />}
        search={<SearchForm />}
        heading={<FollowingHeading />}
        tabs={tabs}
        quietHeading={tabs !== undefined}
      >
        <FollowingList page={page} />
      </ListingLayout>
    </>
  )
}
