// Server-side singleton: creates and caches the AuthApi instance for production use.
import type { AuthApi } from './types'
import { createAuthApi } from './client'
import { getServerConfig } from '@/lib/config/env'
import { getServerLogger } from '@/lib/logging/server-logger'

let cached: AuthApi | null = null
let warnEmitted = false

export function getAuthApi(opts?: { testSink?: (line: string) => void }): AuthApi {
  // Test path: bypass cache so callers can inject a custom sink per test.
  if (opts?.testSink) {
    return _buildApi(opts.testSink)
  }
  if (cached) return cached
  cached = _buildApi()
  return cached
}

function _buildApi(testSink?: (line: string) => void): AuthApi {
  const config = getServerConfig()
  const logger = getServerLogger({ sink: testSink })

  if (config.authApiServiceKey === null && !warnEmitted) {
    if (process.env['NODE_ENV'] === 'production') {
      // Log without env var name or any value — only the fact that the key is absent
      logger.warn('auth_service_key_not_configured')
      warnEmitted = true
    }
  }

  return createAuthApi({
    baseUrl: config.authApiBaseUrl,
    serviceKey: config.authApiServiceKey,
    // W2: log contract mismatches so a changed upstream contract is visible in production logs
    onContractMismatch: (operation) => logger.warn('auth_api_contract_mismatch', { operation }),
  })
}
