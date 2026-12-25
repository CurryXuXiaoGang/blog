'use server'

import { redirect } from 'next/navigation'
import { getAuthApi } from '@/lib/auth-api'
import { renewIfNeeded, defaultCoalescer, clearSession, ACCESS_COOKIE } from '@/lib/session'
import { getNextCookieJar, getCallContext, rejectIfCrossSite } from '@/lib/session/next'
import { getServerConfig } from '@/lib/config/env'
import { getServerLogger } from '@/lib/logging/server-logger'
import type { FormFailure } from '@/features/account/types'
import { DELETE_FAILED_MESSAGE, ACCOUNT_DELETED_PATH } from '../delete-account-copy'

export type DeleteAccountState = FormFailure | null

export async function deleteAccountAction(): Promise<DeleteAccountState> {
  // 1. CSRF guard
  const crossSite = await rejectIfCrossSite()
  if (!crossSite.ok) {
    return { ok: false, message: crossSite.message }
  }

  // 2. Set up API and context
  const jar = await getNextCookieJar()
  const ctx = await getCallContext()
  const { secureCookies: secure } = getServerConfig()
  const api = getAuthApi()

  // 3. Renew session if needed
  const outcome = await renewIfNeeded({
    api,
    jar,
    ctx,
    nowMs: Date.now(),
    secure,
    coalesce: defaultCoalescer,
  })

  let accessToken: string
  if (outcome.kind === 'fresh') {
    accessToken = jar.get(ACCESS_COOKIE) ?? ''
  } else if (outcome.kind === 'renewed') {
    accessToken = outcome.tokens.accessToken
  } else if (outcome.kind === 'unavailable') {
    // Service temporarily unreachable during renewal — do not change cookies, do not call deleteAccount.
    // Same event and fields as the deleteAccount failure (D12); the renewal outcome carries no status code.
    getServerLogger().error('account_delete_failed', { status: null, kind: 'unavailable' })
    return { ok: false, message: DELETE_FAILED_MESSAGE }
  } else {
    // none or rejected — session is missing or was rejected; clear and send to login
    clearSession(jar)
    redirect('/login?next=%2Faccount')
  }

  // 4. Call delete account API
  const result = await api.deleteAccount(accessToken, ctx)
  if (!result.ok) {
    if (result.error.kind === 'unauthorized') {
      // Token was revoked or invalid — clear session and send to login
      clearSession(jar)
      redirect('/login?next=%2Faccount')
    }
    // Any other failure (service error, contract mismatch, network, etc.)
    // Log only status and kind — never log tokens, email, or message text (D12)
    const logger = getServerLogger()
    logger.error('account_delete_failed', { status: result.error.status, kind: result.error.kind })
    return { ok: false, message: DELETE_FAILED_MESSAGE }
  }

  // 5. Clear session, log success (no fields — tokens must not be logged), redirect
  clearSession(jar)
  const logger = getServerLogger()
  logger.info('account_delete_succeeded')
  redirect(ACCOUNT_DELETED_PATH)
}
