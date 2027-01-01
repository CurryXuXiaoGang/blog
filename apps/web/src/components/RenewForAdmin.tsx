'use client'

import { useEffect } from 'react'

const ADMIN = /^\/write\/admin(\/|$)/
/** When this tab last opened a page again, so that it cannot go on doing so. */
const MARK = 'admin-reopened'
const AGAIN_AFTER_MS = 30_000

type Props = { authUrl: string; reload?: () => void }

/**
 * The 404 page's part in the admin pages: the site owner whose login has expired gets this page
 * too, as the server cannot renew it. At an admin address the API is asked once, which renews an
 * expired login, and only the owner's answer opens the page again.
 */
export default function RenewForAdmin({ authUrl, reload }: Props) {
  useEffect(() => {
    if (!ADMIN.test(window.location.pathname)) return
    // Asked for only here: every page carries this component, and readers' pages are kept small.
    void import('@/lib/admin-api')
      .then(({ createAdminApi }) => createAdminApi(authUrl).site())
      .then((result) => {
        if (!result.ok && result.failure.kind !== 'mfa_required') return
        const before = Number(sessionStorage.getItem(MARK))
        if (Date.now() - before < AGAIN_AFTER_MS) return
        sessionStorage.setItem(MARK, String(Date.now()))
        if (reload) reload()
        else window.location.reload()
      })
      // The script did not arrive: the page stays as it is.
      .catch(() => {})
  }, [authUrl, reload])
  return null
}
