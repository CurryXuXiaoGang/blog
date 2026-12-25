import type { Metadata } from 'next'
import { Suspense } from 'react'
import { RetryLink } from '@/components/RetryLink'

export const metadata: Metadata = { robots: { index: false } }

export default function LegalUnavailablePage() {
  return (
    <div>
      <h1>协议暂时无法加载</h1>
      <p>协议内容暂时无法加载，请稍后重试</p>
      <Suspense>
        <RetryLink />
      </Suspense>
    </div>
  )
}
