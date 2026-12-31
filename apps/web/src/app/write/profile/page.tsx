import type { Metadata } from 'next'
import { ProfileForm } from '@/features/post-authoring'
import { DocumentTitle } from '@/lib/i18n/DocumentTitle'
import { translate } from '@/lib/i18n/messages'
import { requestLang } from '@/lib/i18n/server'

// Why: the login service address is read for each request, so changing it needs no new build.
export const dynamic = 'force-dynamic'

export async function generateMetadata(): Promise<Metadata> {
  return {
    title: translate(await requestLang(), 'profileTitle'),
    robots: { index: false, follow: false },
  }
}

/** An empty shell: the browser reads the profile itself, so no cookie is read here (design D2). */
export default function WriteProfilePage() {
  return (
    <>
      <DocumentTitle k="profileTitle" />
      <ProfileForm authUrl={process.env['AUTH_SERVICE_URL'] ?? 'https://curryxu.com'} />
    </>
  )
}
