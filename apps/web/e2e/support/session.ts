/**
 * Shared session helpers for e2e tests.
 *
 * All files that need to plant session cookies should import from here so that
 * cookie names and shapes are defined in a single place.
 */
import type { Page } from '@playwright/test'
import type { AuthStub } from '../../src/testing/auth-stub/server'

/** Build the two session cookie objects from raw JWT strings. */
export function makeSessionCookies(accessToken: string, refreshToken: string) {
  return [
    {
      name: 'cx_access_token',
      value: accessToken,
      domain: 'localhost',
      path: '/',
      httpOnly: true,
      secure: true,
      sameSite: 'Lax' as const,
    },
    {
      name: 'cx_refresh_token',
      value: refreshToken,
      domain: 'localhost',
      path: '/',
      httpOnly: true,
      secure: true,
      sameSite: 'Lax' as const,
    },
  ]
}

/**
 * Seed a user, mint fresh tokens, and plant session cookies in the browser
 * context so the page renders in the logged-in state.
 *
 * @param page      - Playwright Page
 * @param stub      - Worker-scoped auth stub fixture
 * @param email     - Defaults to 'alice@example.com'
 * @param opts.accessSec  - Access-token TTL in seconds (default 3600)
 * @param opts.refreshSec - Refresh-token TTL in seconds (default 86400)
 */
export async function loginAs(
  page: Page,
  stub: AuthStub,
  email = 'alice@example.com',
  opts?: { accessSec?: number; refreshSec?: number },
): Promise<void> {
  stub.seedUser({ email, password: 'Abc12345!', nickname: 'alice' })
  const tokens = stub.mintTokens(email, {
    accessSec: opts?.accessSec ?? 3600,
    refreshSec: opts?.refreshSec ?? 86400,
  })
  await page.context().addCookies(makeSessionCookies(tokens.accessToken, tokens.refreshToken))
}
