import type { Metadata } from 'next'
import { Suspense } from 'react'
import { LegalDocument } from '@/features/account/components/LegalDocument'

export const metadata: Metadata = {
  robots: { index: false },
}

// Dynamic because the page content comes from the auth API at request time (D17).
export const dynamic = 'force-dynamic'

export default function PrivacyPage() {
  return (
    <div>
      <h1>隐私政策</h1>
      <Suspense>
        <LegalDocument kind="privacy" />
      </Suspense>
    </div>
  )
}
