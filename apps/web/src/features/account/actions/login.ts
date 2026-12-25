'use server'

import { redirect } from 'next/navigation'
import { getAuthApi } from '@/lib/auth-api'
import { writeSession } from '@/lib/session'
import { getServerConfig } from '@/lib/config/env'
import { getNextCookieJar, getCallContext, rejectIfCrossSite } from '@/lib/session/next'
import { sanitizeNextPath } from '@/features/account/next-path'
import { validateLogin } from '@/features/account/validation'
import type { FormFailure } from '@/features/account/types'

export type LoginState = FormFailure | null

export async function loginAction(_prev: LoginState, formData: FormData): Promise<LoginState> {
  // 1. CSRF guard
  const csrfResult = await rejectIfCrossSite()
  if (!csrfResult.ok) {
    return { ok: false, message: csrfResult.message }
  }

  // 2. Extract fields
  const rawEmail = formData.get('email')
  const rawPassword = formData.get('password')
  const rawNext = formData.get('next')

  const email = typeof rawEmail === 'string' ? rawEmail.trim() : ''
  // Password: preserve exactly as entered (no trim)
  const password = typeof rawPassword === 'string' ? rawPassword : ''
  const next = typeof rawNext === 'string' ? rawNext : undefined

  // 3. Server-side validation fallback
  const errors = validateLogin({ email, password })
  if (errors.email) return { ok: false, message: errors.email, field: 'email' }
  if (errors.password) return { ok: false, message: errors.password, field: 'password' }

  // 4. Call auth API
  const ctx = await getCallContext()
  const api = getAuthApi()
  const result = await api.login({ email, password }, ctx)

  if (!result.ok) {
    return {
      ok: false,
      message: result.error.message,
      field: undefined,
      retryAfterSeconds: result.error.retryAfterSeconds,
    }
  }

  // 5. Write session cookies
  const jar = await getNextCookieJar()
  const { secureCookies } = getServerConfig()
  writeSession(
    jar,
    { accessToken: result.value.accessToken, refreshToken: result.value.refreshToken },
    {
      nowMs: Date.now(),
      secure: secureCookies,
    },
  )

  // 6. Redirect to destination
  redirect(sanitizeNextPath(next))
}
