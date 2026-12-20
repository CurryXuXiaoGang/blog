export type Logger = {
  info(event: string, fields?: Record<string, unknown>): void
  warn(event: string, fields?: Record<string, unknown>): void
  error(event: string, fields?: Record<string, unknown>): void
}

// Field names whose values are always redacted, regardless of content
const REDACT_KEY_SET = new Set([
  'password',
  'code',
  'accesstoken',
  'refreshtoken',
  'token',
  'authorization',
  'cookie',
  'set-cookie',
  'email',
  'servicekey',
  'x-service-key',
  'clientip',
  'x-trusted-client-ip',
])

// Matches JWT-shaped tokens: starts with eyJ (base64 for '{"'), followed by 2–3 base64url segments
const JWT_RE = /eyJ[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+){1,2}/g

// Matches bare email addresses
const EMAIL_RE = /[a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,}/g

export function redact(value: unknown, secrets?: readonly string[]): unknown {
  if (typeof value === 'string') {
    // Replace by pattern first, then by secrets list
    let s = value.replace(new RegExp(JWT_RE.source, 'g'), '[REDACTED]')
    s = s.replace(new RegExp(EMAIL_RE.source, 'g'), '[REDACTED]')
    if (secrets) {
      for (const secret of secrets) {
        if (secret.length > 0) {
          s = s.split(secret).join('[REDACTED]')
        }
      }
    }
    return s
  }
  if (Array.isArray(value)) {
    return value.map((item) => redact(item, secrets))
  }
  if (value !== null && typeof value === 'object') {
    const result: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      result[k] = REDACT_KEY_SET.has(k.toLowerCase()) ? '[REDACTED]' : redact(v, secrets)
    }
    return result
  }
  return value
}

export function createLogger(options?: {
  sink?: (line: string) => void
  secrets?: readonly string[]
}): Logger {
  const sink =
    options?.sink ??
    ((line: string): void => {
      process.stdout.write(line + '\n')
    })
  const secrets = options?.secrets

  function log(level: string, event: string, fields?: Record<string, unknown>): void {
    // Envelope fields come last so caller-supplied field names can never overwrite them
    const redacted =
      fields !== undefined ? (redact(fields, secrets) as Record<string, unknown>) : {}
    sink(JSON.stringify({ ...redacted, level, time: new Date().toISOString(), event }))
  }

  return {
    info(event, fields) {
      log('info', event, fields)
    },
    warn(event, fields) {
      log('warn', event, fields)
    },
    error(event, fields) {
      log('error', event, fields)
    },
  }
}
