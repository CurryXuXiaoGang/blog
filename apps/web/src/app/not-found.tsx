import Link from 'next/link'
import ReloadOnNewQuery from '@/components/ReloadOnNewQuery'
import RenewForAdmin from '@/components/RenewForAdmin'
import { T } from '@/lib/i18n/T'

export default function NotFound() {
  return (
    <>
      <ReloadOnNewQuery />
      {/* On every 404, so that one at an admin address looks like any other. */}
      <RenewForAdmin authUrl={process.env['AUTH_SERVICE_URL'] ?? 'https://curryxu.com'} />
      <h1>
        <T k="notFound" />
      </h1>
      {/* inline-block lets the global `a` min-height apply (24×24 target, design.md §7). */}
      <Link href="/" style={{ display: 'inline-block' }}>
        <T k="backHome" />
      </Link>
    </>
  )
}
