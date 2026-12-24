'use server'

import { getAuthApi } from '@/lib/auth-api'
import { getCallContext, rejectIfCrossSite } from '@/lib/session/next'
import { isValidEmail } from '@/features/account/validation'
import type { FormFailure } from '@/features/account/types'

export type SendResetCodeResult = { ok: true; resendAfterSeconds: number } | FormFailure

export async function sendResetCodeAction(input: { email: string }): Promise<SendResetCodeResult> {
  const csrfResult = await rejectIfCrossSite()
  if (!csrfResult.ok) {
    return { ok: false, message: csrfResult.message }
  }

  if (!isValidEmail(input.email)) {
    return { ok: false, message: '请输入正确的邮箱地址', field: 'email' }
  }

  const ctx = await getCallContext()
  const api = getAuthApi()
  const result = await api.sendCode({ email: input.email.trim(), purpose: 'reset_password' }, ctx)

  if (!result.ok) {
    return {
      ok: false,
      message: result.error.message,
      retryAfterSeconds: result.error.retryAfterSeconds,
    }
  }

  return { ok: true, resendAfterSeconds: result.value.resendAfterSeconds }
}
