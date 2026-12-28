/** The browser's side of the login service: its login page, and renewing an expired login. */

export function loginUrl(authUrl: string, currentUrl: string, mfa = false): string {
  return `${authUrl}/login?${mfa ? 'mfa=1&' : ''}next=${encodeURIComponent(currentUrl)}`
}

export type Renewal = 'renewed' | 'login_required' | 'unavailable'

let renewing: Promise<Renewal> | null = null

/** Requests that find the login expired at the same time share one renewal. */
export function renewSession(authUrl: string): Promise<Renewal> {
  renewing ??= renew(authUrl).finally(() => {
    renewing = null
  })
  return renewing
}

async function renew(authUrl: string): Promise<Renewal> {
  try {
    // No body and no custom header: the browser then sends it without a preflight.
    const response = await fetch(`${authUrl}/api/auth/refresh`, {
      method: 'POST',
      credentials: 'include',
      signal: AbortSignal.timeout(10000),
    })
    if (response.ok) return 'renewed'
    return response.status === 401 ? 'login_required' : 'unavailable'
  } catch {
    return 'unavailable'
  }
}
