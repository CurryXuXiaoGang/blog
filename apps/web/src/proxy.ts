import { NextResponse } from 'next/server'
import type { NextRequest } from 'next/server'
import { originGate } from '@/lib/security/gate'
import { getServerConfig } from '@/lib/config/env'
import { getAuthApi } from '@/lib/auth-api'
import { probeLegalDocument } from '@/lib/auth-api/probe'
import type { LegalKind } from '@/lib/auth-api/types'

// Legal paths that require a live document probe before rendering (D17).
const LEGAL_KIND: Record<string, LegalKind> = {
  '/legal/terms': 'terms',
  '/legal/privacy': 'privacy',
}

// Task 7 will add session renewal and /account protection here.
export async function proxy(request: NextRequest): Promise<Response> {
  const blocked = originGate(request, getServerConfig().siteOrigin)
  if (blocked !== null) {
    return blocked
  }

  const { pathname } = request.nextUrl
  const legalKind = LEGAL_KIND[pathname]

  if (legalKind !== undefined) {
    // D17: probe the document; return 503 if the auth service is unavailable.
    // Legal endpoints carry neither service key nor client IP (D10).
    const api = getAuthApi()
    const probeResult = await probeLegalDocument(api, legalKind, { clientIp: null })
    if (probeResult === 'unavailable') {
      return NextResponse.rewrite(new URL('/service-unavailable', request.url), { status: 503 })
    }
  }

  return NextResponse.next()
}

// Matcher is a constant — statically analyzed at build time.
// Excludes Next.js internals and common static-asset extensions.
export const config = {
  matcher: [
    '/((?!_next/static|_next/image|.*\\.(?:ico|svg|png|jpg|jpeg|gif|webp|woff|woff2|ttf|eot|map)$).*)',
  ],
}
