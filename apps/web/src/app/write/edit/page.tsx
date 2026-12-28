import type { Metadata, Viewport } from 'next'
import { Editor } from '@/features/post-authoring'

// Why: the login service address is read for each request, so changing it needs no new build.
export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: '编辑文章',
  robots: { index: false, follow: false },
}

// Where the browser can, the on-screen keyboard makes the page shorter instead of covering it.
export const viewport: Viewport = { interactiveWidget: 'resizes-content' }

/** An empty shell: the browser reads the address and the post, so no cookie is read (design D2). */
export default function EditPage() {
  return <Editor authUrl={process.env['AUTH_SERVICE_URL'] ?? 'https://curryxu.com'} />
}
