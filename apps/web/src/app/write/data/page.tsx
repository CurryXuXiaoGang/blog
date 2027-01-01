import type { Metadata } from 'next'
import { DataPanel } from '@/features/author-data'
import { DocumentTitle } from '@/lib/i18n/DocumentTitle'
import { translate } from '@/lib/i18n/messages'
import { requestLang } from '@/lib/i18n/server'

// Why: the login service address is read for each request, so changing it needs no new build.
export const dynamic = 'force-dynamic'

export async function generateMetadata(): Promise<Metadata> {
  return {
    title: translate(await requestLang(), 'dataTitle'),
    robots: { index: false, follow: false },
  }
}

type Props = {
  searchParams: Promise<{ refused?: string | string[]; wait?: string | string[] }>
}

/** An empty shell: the browser asks about the account itself, so no cookie is read here. */
export default async function WriteDataPage({ searchParams }: Props) {
  const { refused, wait } = await searchParams
  return (
    <>
      <DocumentTitle k="dataTitle" />
      <DataPanel
        authUrl={process.env['AUTH_SERVICE_URL'] ?? 'https://curryxu.com'}
        refused={refused}
        wait={wait}
      />
    </>
  )
}
