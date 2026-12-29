import type { Metadata } from 'next'
import { ImageLibrary } from '@/features/post-authoring'

// Why: the login service address is read for each request, so changing it needs no new build.
export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: '图片',
  robots: { index: false, follow: false },
}

/** An empty shell: the browser reads the images itself, so no cookie is read here (design D2). */
export default function WriteImagesPage() {
  return <ImageLibrary authUrl={process.env['AUTH_SERVICE_URL'] ?? 'https://curryxu.com'} />
}
