export type ServerConfig = {
  authApiBaseUrl: string
  authApiServiceKey: string | null
  siteOrigin: string
  trustedProxyHops: number
  secureCookies: boolean
}

// siteOrigin can be read without AUTH_API_BASE_URL — safe for public-request guards.
export function getSiteOrigin(env: Record<string, string | undefined> = process.env): string {
  return env['SITE_ORIGIN'] ?? 'http://localhost:3000'
}

// Read the service key without requiring AUTH_API_BASE_URL — used by the logger factory.
export function getServiceKey(
  env: Record<string, string | undefined> = process.env,
): string | null {
  const rawKey = env['AUTH_API_SERVICE_KEY']
  const trimmed = rawKey?.trim() ?? ''
  return trimmed.length > 0 ? trimmed : null
}

export function getServerConfig(
  env: Record<string, string | undefined> = process.env,
): ServerConfig {
  const rawUrl = env['AUTH_API_BASE_URL']
  if (!rawUrl) {
    throw new Error('AUTH_API_BASE_URL 未配置')
  }
  const authApiBaseUrl = rawUrl.replace(/\/+$/, '')

  const rawKey = env['AUTH_API_SERVICE_KEY']
  const trimmedKey = rawKey?.trim() ?? ''
  const authApiServiceKey = trimmedKey.length > 0 ? trimmedKey : null

  const siteOrigin = env['SITE_ORIGIN'] ?? 'http://localhost:3000'

  const hopsRaw = parseInt(env['TRUSTED_PROXY_HOPS'] ?? '', 10)
  const trustedProxyHops = Number.isInteger(hopsRaw) && hopsRaw >= 1 ? hopsRaw : 1

  const secureCookies = env['NODE_ENV'] === 'production'

  return { authApiBaseUrl, authApiServiceKey, siteOrigin, trustedProxyHops, secureCookies }
}
