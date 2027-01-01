import { createAdminApi } from '@/lib/admin-api'

/** When this tab last opened a page again, so that it cannot go on doing so. */
const MARK = 'admin-reopened'
const AGAIN_AFTER_MS = 30_000

/**
 * Asks the API once, which renews an expired login, and opens the page again only on the owner's
 * answer. Apart from the component, so that a reader's page carries no more than its check of the
 * address.
 */
export async function reopenForAdmin(authUrl: string, reload?: () => void): Promise<void> {
  const result = await createAdminApi(authUrl).site()
  if (!result.ok && result.failure.kind !== 'mfa_required') return
  const before = Number(sessionStorage.getItem(MARK))
  if (Date.now() - before < AGAIN_AFTER_MS) return
  sessionStorage.setItem(MARK, String(Date.now()))
  if (reload) reload()
  else window.location.reload()
}
