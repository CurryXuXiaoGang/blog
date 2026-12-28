import type { Metadata } from 'next'
import { Editor } from '@/features/post-authoring'

// Why: the login service address is read for each request, so changing it needs no new build.
export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: '编辑文章',
  robots: { index: false, follow: false },
}

/** An empty shell: the browser reads the address and the post, so no cookie is read (design D2). */
export default function EditPage() {
  return <Editor authUrl={process.env['AUTH_SERVICE_URL'] ?? 'https://curryxu.com'} />
}
