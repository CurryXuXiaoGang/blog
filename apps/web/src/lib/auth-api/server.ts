// Server-side singleton: creates and caches the AuthApi instance for production use.
import type { AuthApi } from './types'
import { createAuthApi } from './client'
import { getServerConfig } from '@/lib/config/env'
import { createLogger } from '@/lib/logging/logger'

// Module-level logger; no secrets because this file only logs the absence of a key (never the value)
const logger = createLogger()

let cached: AuthApi | null = null
let warnEmitted = false

export function getAuthApi(): AuthApi {
  if (cached) return cached

  const config = getServerConfig()

  if (config.authApiServiceKey === null && !warnEmitted) {
    if (process.env['NODE_ENV'] === 'production') {
      // Log without env var name or any value — only the fact that the service key is absent
      logger.warn('auth service key is not configured; rate-limiting will use the site server IP')
      warnEmitted = true
    }
  }

  cached = createAuthApi({
    baseUrl: config.authApiBaseUrl,
    serviceKey: config.authApiServiceKey,
  })

  return cached
}
