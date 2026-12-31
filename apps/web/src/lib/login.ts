/** The browser's side of the login service: its login page, and renewing an expired login. */

export function loginUrl(authUrl: string, currentUrl: string, mfa = false): string {
  return `${authUrl}/login?${mfa ? 'mfa=1&' : ''}next=${encodeURIComponent(currentUrl)}`
}

export type Renewal = 'renewed' | 'login_required' | 'unavailable'

let renewing: Promise<Renewal> | null = null
let finished = 0
let outcome: Renewal = 'renewed'

/** To be taken before a request is sent, and given to `renewSession` should it find a 401. */
export const renewalMark = () => finished

/**
 * Requests that find the login expired share one renewal: those that find out while it runs, and
 * those sent before it finished that only hear back afterwards.
 */
export function renewSession(authUrl: string, mark = finished): Promise<Renewal> {
  if (!renewing && mark < finished) return Promise.resolve(outcome)
  renewing ??= renew(authUrl)
    .then((result) => {
      finished += 1
      outcome = result
      return result
    })
    .finally(() => {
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
