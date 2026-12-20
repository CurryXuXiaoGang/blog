import type { Metadata } from 'next'
import { Suspense } from 'react'
import { RetryLink } from '@/components/RetryLink'

export const metadata: Metadata = {
  robots: { index: false },
}

export default function ServiceUnavailablePage() {
  return (
    <div>
      <h1>服务暂时不可用</h1>
      <p>服务暂时不可用，请稍后重试</p>
      <Suspense>
        <RetryLink />
      </Suspense>
    </div>
  )
}
