import type { Metadata } from 'next'
import { adminText, Review } from '@/features/blog-admin'
import { requestLang } from '@/lib/i18n/server'

export async function generateMetadata(): Promise<Metadata> {
  return { title: adminText(await requestLang(), 'reviewTitle') }
}

export default function ReviewPage() {
  return <Review authUrl={process.env['AUTH_SERVICE_URL'] ?? 'https://curryxu.com'} />
}
