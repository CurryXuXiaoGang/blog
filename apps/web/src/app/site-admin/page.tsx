import type { Metadata } from 'next'
import { adminText, Pending } from '@/features/blog-admin'
import { requestLang } from '@/lib/i18n/server'

export async function generateMetadata(): Promise<Metadata> {
  return { title: adminText(await requestLang(), 'pending') }
}

export default function PendingPage() {
  return <Pending authUrl={process.env['AUTH_SERVICE_URL'] ?? 'https://curryxu.com'} />
}
