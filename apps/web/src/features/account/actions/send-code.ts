'use server'

import { getAuthApi } from '@/lib/auth-api'
import { getCallContext, rejectIfCrossSite } from '@/lib/session/next'
import { isValidEmail, AGREEMENT_REQUIRED_MESSAGE } from '@/features/account/validation'
import type { FormFailure } from '@/features/account/types'

export type SendCodeResult =
  { ok: true; resendAfterSeconds: number } | (FormFailure & { suggestLogin?: boolean })

export async function sendCodeAction(input: {
  email: string
  agreed: boolean
}): Promise<SendCodeResult> {
  // Cross-site guard
  const csrfResult = await rejectIfCrossSite()
  if (!csrfResult.ok) {
    return { ok: false, message: csrfResult.message }
  }

  // Validate agreed
  if (!input.agreed) {
    return { ok: false, message: AGREEMENT_REQUIRED_MESSAGE, field: 'agreed' }
  }

  // Validate email
  if (!isValidEmail(input.email)) {
    return { ok: false, message: '请输入正确的邮箱地址', field: 'email' }
  }

  const ctx = await getCallContext()
  const api = getAuthApi()
  const result = await api.sendCode({ email: input.email.trim(), purpose: 'register' }, ctx)

  if (!result.ok) {
    // 409 → email already registered
    if (result.error.status === 409) {
      return {
        ok: false,
        message: result.error.message,
        field: 'email',
        suggestLogin: true,
      }
    }
    return {
      ok: false,
      message: result.error.message,
      retryAfterSeconds: result.error.retryAfterSeconds,
    }
  }

  return { ok: true, resendAfterSeconds: result.value.resendAfterSeconds }
}
