// Factory that creates a logger pre-loaded with the service key as a secret.
// Use this for all production log sites — never call createLogger() directly in features/lib.
import { createLogger } from './logger'
import type { Logger } from './logger'
import { getServiceKey } from '@/lib/config/env'

export function getServerLogger(options?: { sink?: (line: string) => void }): Logger {
  const key = getServiceKey()
  const secrets: readonly string[] | undefined = key ? [key] : undefined
  return createLogger({ secrets, sink: options?.sink })
}
