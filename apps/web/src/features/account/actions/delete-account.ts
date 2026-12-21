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

// _prev and _formData are required by the useActionState(deleteAccountAction, null) contract
// but this action reads no form fields and ignores the previous state.
export async function deleteAccountAction(
  _prev: DeleteAccountState,
  _formData: FormData,
): Promise<DeleteAccountState> {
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
  } else {
    // none / rejected / unavailable → fail-closed; Task 7 will refine
    return { ok: false, message: DELETE_FAILED_MESSAGE }
  }

  // 4. Call delete account API
  const result = await api.deleteAccount(accessToken, ctx)
  if (!result.ok) {
    return { ok: false, message: DELETE_FAILED_MESSAGE }
  }

  // 5. Clear session, log success (no fields — tokens must not be logged), redirect
  clearSession(jar)
  const logger = getServerLogger()
  logger.info('account_delete_succeeded')
  redirect(ACCOUNT_DELETED_PATH)
}
