// Server-side singleton: creates and caches the AuthApi instance for production use.
// Uses a minimal stdout JSON logger; Task 3 replaces this with createLogger.
import type { AuthApi } from './types'
import { createAuthApi } from './client'
import { getServerConfig } from '@/lib/config/env'

function writeLog(level: string, message: string): void {
  process.stdout.write(JSON.stringify({ level, message, ts: new Date().toISOString() }) + '\n')
}

let cached: AuthApi | null = null
let warnEmitted = false

export function getAuthApi(): AuthApi {
  if (cached) return cached

  const config = getServerConfig()

  if (config.authApiServiceKey === null && !warnEmitted) {
    if (process.env['NODE_ENV'] === 'production') {
      // Log without env var name or any value — only the fact that the service key is absent
      writeLog(
        'warn',
        'auth service key is not configured; rate-limiting will use the site server IP',
      )
      warnEmitted = true
    }
  }

  cached = createAuthApi({
    baseUrl: config.authApiBaseUrl,
    serviceKey: config.authApiServiceKey,
  })

  return cached
}
