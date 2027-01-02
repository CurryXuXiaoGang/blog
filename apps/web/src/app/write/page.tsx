import type { Metadata } from 'next'
// Not from the feature's index, which would put the admin pages into this page's script.
import OwnerEntry from '@/features/blog-admin/entry'
import { PostTable } from '@/features/post-authoring'
import { DocumentTitle } from '@/lib/i18n/DocumentTitle'
import { translate } from '@/lib/i18n/messages'
import { requestLang } from '@/lib/i18n/server'

// Why: the login service address is read for each request, so changing it needs no new build.
export const dynamic = 'force-dynamic'

export async function generateMetadata(): Promise<Metadata> {
  return {
    title: translate(await requestLang(), 'writeTitle'),
    robots: { index: false, follow: false },
  }
}

/** An empty shell: the browser reads the posts itself, so no cookie is read here (design D2). */
export default function WritePage() {
  const authUrl = process.env['AUTH_SERVICE_URL'] ?? 'https://curryxu.com'
  return (
    <>
      <DocumentTitle k="writeTitle" />
      <PostTable authUrl={authUrl} ownerEntry={<OwnerEntry authUrl={authUrl} />} />
    </>
  )
}
