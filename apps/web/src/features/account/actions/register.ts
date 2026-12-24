'use server'

import { redirect } from 'next/navigation'
import { getAuthApi } from '@/lib/auth-api'
import { writeSession } from '@/lib/session'
import { getServerConfig } from '@/lib/config/env'
import { getNextCookieJar, getCallContext, rejectIfCrossSite } from '@/lib/session/next'
import { sanitizeNextPath } from '@/features/account/next-path'
import { normalizeCode, normalizeNickname, validateRegister } from '@/features/account/validation'
import { getServerLogger } from '@/lib/logging/server-logger'
import { recordConsent } from './consent'
import type { FormFailure } from '@/features/account/types'

export async function registerAction(input: {
  email: string
  code: string
  nickname: string
  password: string
  agreed: boolean
  next?: string
}): Promise<FormFailure> {
  // 1. CSRF guard
  const csrfResult = await rejectIfCrossSite()
  if (!csrfResult.ok) {
    return { ok: false, message: csrfResult.message }
  }

  // 2. Server-side validation (agreed → email → code → nickname → password)
  const validationError = validateRegister(input)
  if (validationError) {
    return { ok: false, ...validationError }
  }

  const ctx = await getCallContext()
  const api = getAuthApi()
  const logger = getServerLogger()

  // 3. Fetch legal version first; tolerate failure (termsVersion stays null)
  let termsVersion: string | null = null
  const legalResult = await api.legalVersion(ctx)
  if (legalResult.ok) {
    termsVersion = legalResult.value.termsVersion
  }

  // 4. Register
  const registerResult = await api.register(
    {
      email: input.email.trim(),
      code: normalizeCode(input.code),
      password: input.password,
      nickname: normalizeNickname(input.nickname),
    },
    ctx,
  )

  if (!registerResult.ok) {
    return {
      ok: false,
      message: registerResult.error.message,
      field: registerResult.error.field,
      retryAfterSeconds: registerResult.error.retryAfterSeconds,
    }
  }

  // 5. Write session cookies
  const jar = await getNextCookieJar()
  const { secureCookies } = getServerConfig()
  writeSession(
    jar,
    {
      accessToken: registerResult.value.accessToken,
      refreshToken: registerResult.value.refreshToken,
    },
    { nowMs: Date.now(), secure: secureCookies },
  )

  // 6. Record consent (never throws, never logs the access token)
  await recordConsent({
    api,
    ctx,
    accessToken: registerResult.value.accessToken,
    termsVersion,
    logger,
  })

  // 7. Redirect — must be outside any try/catch
  redirect(sanitizeNextPath(input.next))
}
