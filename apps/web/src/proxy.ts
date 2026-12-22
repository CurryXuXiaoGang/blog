import { NextResponse } from 'next/server'
import type { NextRequest } from 'next/server'
import { originGate } from '@/lib/security/gate'
import { getServerConfig, getSiteOrigin } from '@/lib/config/env'
import { getServerLogger } from '@/lib/logging/server-logger'
import { getAuthApi } from '@/lib/auth-api'
import { probeLegalDocument } from '@/lib/auth-api/probe'
import type { LegalKind } from '@/lib/auth-api/types'
import { defaultCoalescer, isProtectedPath, guardProtected } from '@/lib/session'
import { resolveClientIp } from '@/lib/security/client-ip'

// Legal paths that require a live document probe before rendering (D17).
const LEGAL_KIND: Record<string, LegalKind> = {
  '/legal/terms': 'terms',
  '/legal/privacy': 'privacy',
}

// Safe HTTP methods carry no side effects; CSRF protection only applies to writes.
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS'])

// S4: warn once per process when SITE_ORIGIN is absent in production.
let siteOriginWarnEmitted = false

export async function proxy(request: NextRequest): Promise<Response> {
  const { pathname, search } = request.nextUrl

  // 1. Origin gate: reject cross-site mutating requests.
  // Safe methods are always allowed — skip to avoid requiring AUTH_API_BASE_URL
  // on every request (spec: 公开页面不受影响).
  if (!SAFE_METHODS.has(request.method)) {
    // S4: warn once if SITE_ORIGIN is not configured in production — cross-site writes will be rejected
    if (
      process.env['NODE_ENV'] === 'production' &&
      !process.env['SITE_ORIGIN'] &&
      !siteOriginWarnEmitted
    ) {
      siteOriginWarnEmitted = true
      getServerLogger().warn('site_origin_not_configured', {
        impact: 'cross-site check will reject every write request until SITE_ORIGIN is set',
      })
    }
    const blocked = originGate(request, getSiteOrigin())
    if (blocked !== null) {
      return blocked
    }
  }

  // 2. Legal document probe (D17): return 503 if the auth service is unavailable.
  const legalKind = LEGAL_KIND[pathname]
  if (legalKind !== undefined) {
    // Legal endpoints carry neither service key nor client IP (D10).
    const api = getAuthApi()
    const probeResult = await probeLegalDocument(api, legalKind, { clientIp: null })
    if (probeResult === 'unavailable') {
      return NextResponse.rewrite(new URL('/legal/unavailable', request.url), { status: 503 })
    }
  }

  // 3. Protected-path guard: session renewal + me check (D3, D5).
  // Server Action POSTs to the same path are excluded — they carry their own auth check.
  if (isProtectedPath(pathname) && request.method === 'GET') {
    const cfg = getServerConfig()
    const api = getAuthApi()
    const cookieHeader = request.headers.get('cookie') ?? ''
    // Visitor IP is never logged; service key is never sent on renewal/me (D10).
    const xff = request.headers.get('x-forwarded-for')
    const clientIp = resolveClientIp(xff, cfg.trustedProxyHops)

    const result = await guardProtected(
      { pathname, search, cookieHeader, nowMs: Date.now() },
      { api, ctx: { clientIp }, secure: cfg.secureCookies, coalesce: defaultCoalescer },
    )

    if (result.action === 'redirect') {
      // Use SITE_ORIGIN as the redirect base so the Location header always contains
      // the public HTTPS domain, regardless of what host the container is bound to.
      // Falls back to 'http://localhost:3000' in development when SITE_ORIGIN is unset.
      const response = NextResponse.redirect(new URL(result.location, getSiteOrigin()))
      applyMutations(response, result.mutations)
      return response
    }

    if (result.action === 'unavailable') {
      return NextResponse.rewrite(new URL('/service-unavailable', request.url), { status: 503 })
    }

    // continue: forward renewed cookie to the page (D3 / proxy.md Setting Headers).
    const requestHeaders = new Headers(request.headers)
    requestHeaders.set('cookie', result.requestCookieHeader)
    const response = NextResponse.next({ request: { headers: requestHeaders } })
    applyMutations(response, result.mutations)
    // Protected responses must not be shared-cached (spec: 登录态页面不被共享缓存).
    response.headers.set('Cache-Control', 'no-store')
    return response
  }

  return NextResponse.next()
}

// Apply CookieMutation[] to a NextResponse via the ResponseCookies API.
function applyMutations(
  response: NextResponse,
  mutations: Array<
    | {
        name: string
        value: string
        options: { httpOnly: true; sameSite: 'lax'; secure: boolean; path: '/'; maxAge: number }
      }
    | { name: string; delete: true }
  >,
): void {
  for (const m of mutations) {
    if ('delete' in m) {
      // Explicit path ensures deletion targets the same cookie that was written at path='/'.
      response.cookies.delete({ name: m.name, path: '/' })
    } else {
      response.cookies.set(m.name, m.value, m.options)
    }
  }
}

// Matcher is a constant — statically analyzed at build time.
// Excludes Next.js internals and common static-asset extensions.
export const config = {
  matcher: [
    '/((?!_next/static|_next/image|.*\\.(?:ico|svg|png|jpg|jpeg|gif|webp|woff|woff2|ttf|eot|map)$).*)',
  ],
}
