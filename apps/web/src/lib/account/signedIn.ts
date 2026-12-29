/** The browser asks the login service about the reader, and saves the language to the account. */

import type { Lang } from '../i18n/lang'

export type SignedIn = { signedIn: boolean; language: Lang | null }

/** null when there is no usable answer. Never throws. */
export async function fetchSignedIn(authUrl: string): Promise<SignedIn | null> {
  try {
    const response = await fetch(`${authUrl}/api/auth/signed-in`, {
      credentials: 'include',
      cache: 'no-store',
      signal: AbortSignal.timeout(10_000),
    })
    if (!response.ok) return null
    const body = (await response.json()) as { signedIn?: unknown; language?: unknown } | null
    if (typeof body?.signedIn !== 'boolean') return null
    const { signedIn, language } = body
    return { signedIn, language: language === 'zh' || language === 'en' ? language : null }
  } catch {
    return null
  }
}

let saving: Promise<unknown> = Promise.resolve()
let drops = 0

/**
 * Saves go out one at a time, so the account ends with the last click. false when it was not
 * saved, or was dropped before it went out. Never throws.
 */
export function saveLanguage(authUrl: string, language: Lang): Promise<boolean> {
  const asked = drops
  const saved = saving.then(() => asked === drops && post(authUrl, language))
  saving = saved
  return saved
}

/** Saves still waiting their turn never go out. The one already sent is left alone. */
export function dropUnsentSaves(): void {
  drops += 1
}

async function post(authUrl: string, language: Lang): Promise<boolean> {
  try {
    const response = await fetch(`${authUrl}/api/auth/language`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ language }),
      signal: AbortSignal.timeout(10_000),
    })
    return response.ok
  } catch {
    return false
  }
}
