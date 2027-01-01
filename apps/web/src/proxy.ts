/**
 * Addresses, 301s and 404/503 status codes (design D6). They are decided here because a page
 * can only answer 308, and once it starts streaming its status is already 200.
 */
import { NextResponse, type NextRequest } from 'next/server'
import { apiOptions } from '@/lib/api'
import { getAuthor, getOpenWriting, getPost, readSiteOverview } from '@/lib/api-client'
import { HANDLE, logReadFailure, SLUG } from '@/lib/read-failure'

export const config = { matcher: ['/((?!_next/|healthz$).*)'] }

const ARTICLE = /^\/posts\/([^/]+)\/?$/
const AUTHOR = /^\/authors\/([^/]+)\/?$/
// The pages that exist only while anybody signed in may write (add-open-writing D3).
const OPEN_WRITING_PAGES = new Set(['/write/start', '/write/guidelines'])
const API_POST = /^\/api\/v1\/posts\/([a-z0-9-]{1,100})$/
/** The admin pages as their address has it. Nothing else is: no route is at this address. */
const ADMIN = /^\/write\/admin(\/.*)?$/
/** Where their files are (app/site-admin), which is not an address of the site. */
const ADMIN_FILES = 'site-admin'
/** What a signed token is made of; anything else could add cookies of its own. */
const TOKEN = /^[\w.-]+$/

// Only on the pages let through: a header set in next.config.ts would be on the 404 others get.
const ADMIN_CSP = [
  "frame-ancestors 'none'",
  "img-src 'self'",
  "media-src 'none'",
  "object-src 'none'",
  "frame-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
].join('; ')

/** The same site and query with another path; setting `pathname` cannot change the host. */
function at(request: NextRequest, pathname: string): URL {
  const url = new URL(request.nextUrl.origin)
  // A path starting with '//' would read as another host to whatever resolves it.
  url.pathname = pathname.replace(/^\/+/, '/')
  url.search = request.nextUrl.search
  return url
}

function movedTo(request: NextRequest, pathname: string): NextResponse {
  const response = NextResponse.redirect(at(request, pathname), 301)
  // Without this a browser may remember the redirect for good, past an unpublish.
  response.headers.set('Cache-Control', 'no-cache')
  return response
}

/** Rewrites to a route that does not exist, which renders the root not-found page. */
function notFound(request: NextRequest): NextResponse {
  return NextResponse.rewrite(new URL('/_post-not-found', request.url), { status: 404 })
}

/** The page stays at its address and says it could not be read. */
function unreadable(
  request: NextRequest,
  answer: Parameters<typeof logReadFailure>[1],
  name: string,
): NextResponse {
  logReadFailure('proxy', answer, name)
  return NextResponse.rewrite(request.nextUrl, { status: 503 })
}

/** An author address, decided as an article's is; the API answers 404 with the feature off. */
async function authorAddress(request: NextRequest, handle: string): Promise<NextResponse> {
  if (!HANDLE.test(handle)) return notFound(request)

  const { response, error } = await getAuthor({ ...apiOptions(), path: { handle } })

  if (response?.status === 200) {
    return request.nextUrl.pathname.endsWith('/')
      ? NextResponse.next()
      : movedTo(request, `/authors/${handle}/`)
  }
  if (response?.status === 404) return notFound(request)
  return unreadable(request, { response, error }, handle)
}

/** Whether a path would reach the admin pages' files, however it is written. */
function namesAdminFiles(pathname: string): boolean {
  let path = pathname
  try {
    path = decodeURIComponent(pathname)
  } catch {
    // Not an encoding Next can read either.
  }
  return path.toLowerCase().startsWith(`/${ADMIN_FILES}`)
}

/**
 * For anyone but the site owner the request goes on as it came, and finds nothing: /write/admin is
 * no route, so its 404 is the one every missing address gets. Only the owner is sent to the pages.
 */
async function adminAddress(request: NextRequest, rest: string): Promise<NextResponse> {
  const token = request.cookies.get('cx_access')?.value
  if (!token || !TOKEN.test(token)) return NextResponse.next()

  const { response, error } = await readSiteOverview({
    ...apiOptions(),
    headers: { Cookie: `cx_access=${token}` },
    redirect: 'manual',
  })
  const status = response?.status
  const owner =
    status === 200 ||
    (status === 403 && (error as { code?: string } | undefined)?.code === 'mfa_required')
  if (!owner) {
    // 401, 403 and 404 say who is asking; anything else is a failure worth a line.
    if (status !== 401 && status !== 403) logReadFailure('proxy', { response, error })
    return NextResponse.next()
  }
  const url = at(request, `/${ADMIN_FILES}${rest}`)
  const answer = NextResponse.rewrite(url)
  answer.headers.set('Content-Security-Policy', ADMIN_CSP)
  return answer
}

/** Switched off, or not to be read, the address is like any that names nothing. */
async function openWritingAddress(request: NextRequest): Promise<NextResponse> {
  const { response, error } = await getOpenWriting(apiOptions())
  if (response?.status === 200) {
    const page = NextResponse.next()
    // The form acts with the login of whoever is there, so no page may frame it. Set here and
    // not in next.config.ts: switched off, the address must answer like one that names nothing.
    if (request.nextUrl.pathname === '/write/start') {
      page.headers.set('Content-Security-Policy', "frame-ancestors 'none'")
    }
    return page
  }
  logReadFailure('proxy', { response, error })
  return notFound(request)
}

export async function proxy(request: NextRequest): Promise<NextResponse> {
  const { pathname } = request.nextUrl
  // Before the trailing slash is taken off: author addresses keep theirs.
  const handle = AUTHOR.exec(pathname)?.[1]
  if (handle !== undefined) return authorAddress(request, handle)
  if (OPEN_WRITING_PAGES.has(pathname)) return openWritingAddress(request)

  const slug = ARTICLE.exec(pathname)?.[1]
  if (slug === undefined) {
    // What Next does by default; `skipTrailingSlashRedirect` turned it off for every path.
    if (pathname !== '/' && pathname.endsWith('/')) {
      return NextResponse.redirect(at(request, pathname.replace(/\/+$/, '')), 308)
    }
    if (namesAdminFiles(pathname)) return notFound(request)
    const admin = ADMIN.exec(pathname)
    if (admin) return adminAddress(request, admin[1] ?? '')
    return NextResponse.next()
  }
  if (!SLUG.test(slug)) return notFound(request)

  const { response, error } = await getPost({
    ...apiOptions(),
    path: { slug },
    redirect: 'manual',
  })

  if (response?.status === 200) {
    return pathname.endsWith('/') ? NextResponse.next() : movedTo(request, `/posts/${slug}/`)
  }
  if (response?.status === 301) {
    const current = API_POST.exec(response.headers.get('Location') ?? '')?.[1]
    if (current !== undefined) return movedTo(request, `/posts/${current}/`)
  }
  if (response?.status === 404) return notFound(request)

  return unreadable(request, { response, error }, slug)
}
