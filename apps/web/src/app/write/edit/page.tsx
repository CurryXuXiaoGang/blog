import type { Metadata } from 'next'
import { Editor } from '@/features/post-authoring'

// Why: the login service address is read for each request, so changing it needs no new build.
export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  robots: { index: false, follow: false },
}

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> }

/** An empty shell: the browser reads the post itself, so no cookie is read here (design D2). */
export default async function EditPage({ searchParams }: Props) {
  const { id, new: marker } = await searchParams
  return (
    <Editor
      authUrl={process.env['AUTH_SERVICE_URL'] ?? 'https://curryxu.com'}
      id={typeof id === 'string' && id ? id : null}
      isNew={marker === '1'}
    />
  )
}
