import type { Metadata } from 'next'
import { adminText, Writers } from '@/features/blog-admin'
import { requestLang } from '@/lib/i18n/server'

export async function generateMetadata(): Promise<Metadata> {
  return { title: adminText(await requestLang(), 'authors') }
}

export default function WritersPage() {
  return <Writers authUrl={process.env['AUTH_SERVICE_URL'] ?? 'https://curryxu.com'} />
}
