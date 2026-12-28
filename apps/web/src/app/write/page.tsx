import type { Metadata } from 'next'
import { PostTable } from '@/features/post-authoring'

// Why: the login service address is read for each request, so changing it needs no new build.
export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: '写作',
  robots: { index: false, follow: false },
}

/** An empty shell: the browser reads the posts itself, so no cookie is read here (design D2). */
export default function WritePage() {
  return <PostTable authUrl={process.env['AUTH_SERVICE_URL'] ?? 'https://curryxu.com'} />
}
