'use server'

import type { AuthApi, CallContext } from '@/lib/auth-api'
import type { Logger } from '@/lib/logging/logger'

export async function recordConsent(deps: {
  api: AuthApi
  ctx: CallContext
  accessToken: string
  termsVersion: string | null
  logger: Logger
}): Promise<'recorded' | 'skipped' | 'failed'> {
  if (!deps.termsVersion) {
    return 'skipped'
  }

  try {
    const result = await deps.api.agree({ version: deps.termsVersion }, deps.accessToken, deps.ctx)

    if (!result.ok) {
      // Log without sensitive information
      deps.logger.error('consent_record_failed', {
        status: result.error.status,
        kind: result.error.kind,
      })
      return 'failed'
    }

    return 'recorded'
  } catch {
    // recordConsent never throws
    deps.logger.error('consent_record_error', { kind: 'unexpected' })
    return 'failed'
  }
}
