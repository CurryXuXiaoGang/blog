import type { Metadata } from 'next'
import { DataPanel } from '@/features/author-data'
import { apiOptions } from '@/lib/api'
import { listPosts } from '@/lib/api-client'
import { DocumentTitle } from '@/lib/i18n/DocumentTitle'
import { translate } from '@/lib/i18n/messages'
import { requestLang } from '@/lib/i18n/server'
import { followingOf } from '@/lib/list-sort'
import { logReadFailure } from '@/lib/read-failure'

// Why: the login service address is read for each request, so changing it needs no new build.
export const dynamic = 'force-dynamic'

export async function generateMetadata(): Promise<Metadata> {
  return {
    title: translate(await requestLang(), 'dataTitle'),
    robots: { index: false, follow: false },
  }
}

type Props = {
  searchParams: Promise<{ refused?: string | string[] }>
}

/** An empty shell: the browser asks about the account itself, so no cookie is read here. */
export default async function WriteDataPage({ searchParams }: Props) {
  const { refused } = await searchParams
  // The public list says whether following is on, so no API of the account has to.
  const { data, response, error } = await listPosts({ ...apiOptions(), query: { page: 1 } })
  if (!data) logReadFailure('write-data', { response, error })
  return (
    <>
      <DocumentTitle k="dataTitle" />
      <DataPanel
        authUrl={process.env['AUTH_SERVICE_URL'] ?? 'https://curryxu.com'}
        refused={refused}
        following={followingOf(data)}
      />
    </>
  )
}
