'use client'

import { usePathname, useSearchParams } from 'next/navigation'

// Client component: reads the browser's current path and query string to build a retry href.
export function RetryLink() {
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const q = searchParams.toString()
  const href = q ? `${pathname}?${q}` : pathname

  return <a href={href}>重试</a>
}
