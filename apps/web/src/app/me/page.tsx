import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { Favorites, MeTitle, reactionText } from '@/features/post-reactions'
import styles from '@/features/post-reactions/reactions.module.css'
import { requestLang } from '@/lib/i18n/server'
import { unindexed } from '@/lib/page-metadata'
import { pageNumber } from '@/lib/page-number'

type Props = { searchParams: Promise<{ page?: string | string[] }> }

export async function generateMetadata(): Promise<Metadata> {
  return unindexed(reactionText(await requestLang(), 'meTitle'))
}

/** What the reader has kept here. The browser reads it, so the server never sees whose it is. */
export default async function MePage({ searchParams }: Props) {
  const page = pageNumber((await searchParams).page)
  if (page === null) notFound()
  return (
    <div className={styles.me}>
      <MeTitle />
      <Favorites key={page} page={page} />
    </div>
  )
}
