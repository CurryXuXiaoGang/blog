import type { Metadata } from 'next'
import { adminText, AllPosts } from '@/features/blog-admin'
import { requestLang } from '@/lib/i18n/server'

export async function generateMetadata(): Promise<Metadata> {
  return { title: adminText(await requestLang(), 'allPosts') }
}

export default function AllPostsPage() {
  return <AllPosts authUrl={process.env['AUTH_SERVICE_URL'] ?? 'https://curryxu.com'} />
}
