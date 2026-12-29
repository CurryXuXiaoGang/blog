/**
 * Addresses, 301s and 404/503 status codes (design D6). They are decided here because a page
 * can only answer 308, and once it starts streaming its status is already 200.
 */
import { NextResponse, type NextRequest } from 'next/server'
import { apiOptions } from '@/lib/api'
import { getPost } from '@/lib/api-client'
import { FIXED_HEADER, isWritePath } from '@/lib/i18n/lang'
import { logReadFailure, SLUG } from '@/lib/read-failure'

export const config = { matcher: ['/((?!_next/|healthz$).*)'] }

const ARTICLE = /^\/posts\/([^/]+)\/?$/
const API_POST = /^\/api\/v1\/posts\/([a-z0-9-]{1,100})$/

/** The same site and query with another path; setting `pathname` cannot change the host. */
function at(request: NextRequest, pathname: string): URL {
  const url = new URL(request.nextUrl.origin)
  // A path starting with '//' would read as another host to whatever resolves it.
  url.pathname = pathname.replace(/^\/+/, '/')
  url.search = request.nextUrl.search
  return url
}

function movedTo(request: NextRequest, slug: string): NextResponse {
  const response = NextResponse.redirect(at(request, `/posts/${slug}/`), 301)
  // Without this a browser may remember the redirect for good, past an unpublish.
  response.headers.set('Cache-Control', 'no-cache')
  return response
}

/** Rewrites to a route that does not exist, which renders the root not-found page. */
function notFound(request: NextRequest): NextResponse {
  return NextResponse.rewrite(new URL('/_post-not-found', request.url), { status: 404 })
}

/** Passes a writing page on, telling the layout to draw it in Chinese. */
function writingPage(request: NextRequest): NextResponse {
  const headers = new Headers(request.headers)
  headers.set(FIXED_HEADER, 'zh')
  return NextResponse.next({ request: { headers } })
}

export async function proxy(request: NextRequest): Promise<NextResponse> {
  const { pathname } = request.nextUrl
  const slug = ARTICLE.exec(pathname)?.[1]

  if (slug === undefined) {
    // What Next does by default; `skipTrailingSlashRedirect` turned it off for every path.
    if (pathname !== '/' && pathname.endsWith('/')) {
      return NextResponse.redirect(at(request, pathname.replace(/\/+$/, '')), 308)
    }
    return isWritePath(pathname) ? writingPage(request) : NextResponse.next()
  }
  if (!SLUG.test(slug)) return notFound(request)

  const { response, error } = await getPost({
    ...apiOptions(),
    path: { slug },
    redirect: 'manual',
  })

  if (response?.status === 200) {
    return pathname.endsWith('/') ? NextResponse.next() : movedTo(request, slug)
  }
  if (response?.status === 301) {
    const current = API_POST.exec(response.headers.get('Location') ?? '')?.[1]
    if (current !== undefined) return movedTo(request, current)
  }
  if (response?.status === 404) return notFound(request)

  // The page stays at its address and says the article could not be read.
  logReadFailure('proxy', { response, error }, slug)
  return NextResponse.rewrite(request.nextUrl, { status: 503 })
}
