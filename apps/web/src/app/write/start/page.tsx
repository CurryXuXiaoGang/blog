import type { Metadata } from 'next'
import { openWritingText, StartForm } from '@/features/open-writing'
import { apiOptions } from '@/lib/api'
import { getOpenWriting } from '@/lib/api-client'
import { requestLang } from '@/lib/i18n/server'

// Why: the login service address is read for each request, so changing it needs no new build.
export const dynamic = 'force-dynamic'

export async function generateMetadata(): Promise<Metadata> {
  return {
    title: openWritingText(await requestLang(), 'start'),
    robots: { index: false, follow: false },
  }
}

// src/proxy.ts answers 404 for this address while open writing is off.
export default async function StartPage() {
  const { data } = await getOpenWriting(apiOptions())
  // Unread right after the proxy read it: the API refuses an empty date and says to agree again,
  // and the page then asks for the date itself.
  return (
    <StartForm
      authUrl={process.env['AUTH_SERVICE_URL'] ?? 'https://curryxu.com'}
      version={data?.guidelinesVersion ?? ''}
    />
  )
}
