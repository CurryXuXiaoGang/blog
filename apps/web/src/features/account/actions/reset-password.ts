'use server'

import { redirect } from 'next/navigation'
import { getAuthApi } from '@/lib/auth-api'
import { getCallContext, rejectIfCrossSite } from '@/lib/session/next'
import { validateReset, normalizeCode } from '@/features/account/validation'
import { resetLoginPath } from '@/features/account/next-path'
import type { FormFailure } from '@/features/account/types'

export async function resetPasswordAction(input: {
  email: string
  code: string
  newPassword: string
  next?: string
}): Promise<FormFailure> {
  const csrfResult = await rejectIfCrossSite()
  if (!csrfResult.ok) {
    return { ok: false, message: csrfResult.message }
  }

  const validationError = validateReset({
    email: input.email,
    code: input.code,
    newPassword: input.newPassword,
  })
  if (validationError) {
    return { ok: false, ...validationError }
  }

  const ctx = await getCallContext()
  const api = getAuthApi()
  const result = await api.resetPassword(
    {
      email: input.email.trim(),
      code: normalizeCode(input.code),
      newPassword: input.newPassword,
    },
    ctx,
  )

  if (!result.ok) {
    return {
      ok: false,
      message: result.error.message,
      retryAfterSeconds: result.error.retryAfterSeconds,
    }
  }

  redirect(resetLoginPath(input.next))
}
