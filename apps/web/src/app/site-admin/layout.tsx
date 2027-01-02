import type { Metadata } from 'next'

// Why: the login service address is read for each request, so changing it needs no new build.
export const dynamic = 'force-dynamic'

export const metadata: Metadata = { robots: { index: false, follow: false } }

/**
 * The admin pages, at /write/admin: src/proxy.ts sends the site owner here, and nobody else. No
 * page here reads a cookie or holds any content as served.
 */
export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return children
}
