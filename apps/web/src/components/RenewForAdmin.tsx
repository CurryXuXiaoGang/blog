'use client'

import { useEffect } from 'react'

const ADMIN = /^\/write\/admin(\/|$)/

type Props = { authUrl: string; reload?: () => void }

/**
 * The 404 page's part in the admin pages: the site owner whose login has expired gets this page
 * too, as the server cannot renew it. At an admin address, and only there, the rest is fetched:
 * every page carries this component, and readers' pages are kept small.
 */
export default function RenewForAdmin({ authUrl, reload }: Props) {
  useEffect(() => {
    if (!ADMIN.test(window.location.pathname)) return
    // The script did not arrive, or something in it failed: the page stays as it is.
    void import('./reopenForAdmin')
      .then(({ reopenForAdmin }) => reopenForAdmin(authUrl, reload))
      .catch(() => {})
  }, [authUrl, reload])
  return null
}
