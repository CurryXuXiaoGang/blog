import { NextResponse } from 'next/server'
import type { NextRequest } from 'next/server'
import { originGate } from '@/lib/security/gate'
import { getServerConfig } from '@/lib/config/env'

// Task 6, 7 will add session renewal, /account protection, and legal-page 503 logic here.
export function proxy(request: NextRequest): Response {
  const blocked = originGate(request, getServerConfig().siteOrigin)
  if (blocked !== null) {
    return blocked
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
