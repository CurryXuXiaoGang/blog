/**
 * The authoring API as the writing pages see it: called from the browser through the generated
 * client, renewing an expired login once, with every outcome put into one of a few kinds.
 */
import {
  createAdminPost,
  deleteAdminPost,
  discardAdminPost,
  getAdminPost,
  listAdminPosts,
  publishAdminPost,
  saveAdminPost,
  unpublishAdminPost,
  type AdminPost,
  type AdminPostPage,
  type FieldError,
  type ProblemDetails,
} from '@/lib/api-client'
import { renewSession } from '@/lib/login'

export type AdminFailure =
  | {
      kind:
        | 'login_required'
        | 'mfa_required'
        | 'not_author'
        | 'still_unauthenticated'
        | 'auth_unavailable'
        | 'network'
        | 'not_found'
        | 'not_published'
        | 'too_large'
        | 'id_in_use'
        | 'deleted'
        | 'not_draft'
    }
  | { kind: 'server'; status: number }
  | { kind: 'conflict'; version: number; savedAt: string; status: string }
  | { kind: 'validation'; errors: FieldError[] }

export type AdminResult<T> = { ok: true; data: T } | { ok: false; failure: AdminFailure }

export type PostFields = { title: string; summary: string; slug: string; bodyMarkdown: string }

/** What the generated client resolves to; without a response the request got no answer. */
type Outcome<T> = { data?: T; error?: unknown; response?: Response }

// Same origin, so the browser sends the login cookie by itself. Built anew for every attempt,
// because a timeout signal starts counting when it is made.
const options = () => ({ baseUrl: '', signal: AbortSignal.timeout(10000) })

function classify(status: number, error: unknown): AdminFailure {
  // A forwarding failure answers with plain text, which has none of these.
  const { code, current, errors } = (error ?? {}) as Partial<ProblemDetails>
  if (status === 403 && (code === 'mfa_required' || code === 'not_author')) return { kind: code }
  if (status === 503 && code === 'auth_unavailable') return { kind: code }
  if (status === 404 && code === 'not_found') return { kind: code }
  if (status === 409) {
    if (code === 'version_conflict' && current) {
      const { version, savedAt, status } = current
      return { kind: 'conflict', version, savedAt, status }
    }
    if (code === 'id_in_use' || code === 'not_published' || code === 'not_draft') {
      return { kind: code }
    }
  }
  if (status === 410 && code === 'post_deleted') return { kind: 'deleted' }
  if (status === 400 && (code === 'validation_failed' || code === 'slug_taken')) {
    return { kind: 'validation', errors: errors ?? [] }
  }
  if (status === 413) return { kind: 'too_large' }
  return { kind: 'server', status }
}

export function createAdminApi(authUrl: string) {
  async function call<T, R = T>(
    send: () => Promise<Outcome<T>>,
    read: (data: T, status: number) => R = (data) => data as unknown as R,
  ): Promise<AdminResult<R>> {
    const failed = (failure: AdminFailure) => ({ ok: false, failure }) as const
    let outcome = await send()
    if (outcome.response?.status === 401) {
      const renewal = await renewSession(authUrl)
      if (renewal === 'login_required') return failed({ kind: 'login_required' })
      if (renewal === 'unavailable') return failed({ kind: 'auth_unavailable' })
      outcome = await send()
      if (outcome.response?.status === 401) return failed({ kind: 'still_unauthenticated' })
    }
    const { data, error, response } = outcome
    // A success whose body never arrived in full is no answer either.
    if (!response || (response.ok && error !== undefined)) return failed({ kind: 'network' })
    if (!response.ok) return failed(classify(response.status, error))
    return { ok: true, data: read(data as T, response.status) }
  }

  const act = (action: typeof publishAdminPost, id: string, version: number) =>
    call<AdminPost>(() => action({ ...options(), path: { post_id: id }, body: { version } }))

  return {
    list: (page: number) =>
      call<AdminPostPage>(() => listAdminPosts({ ...options(), query: { page, page_size: 10 } })),
    /** `existing` says the id was already there: an earlier attempt got through. */
    create: (id: string, fields: PostFields) =>
      call(
        () => createAdminPost({ ...options(), body: { id, ...fields } }),
        (post: AdminPost, status) => ({ ...post, existing: status === 200 }),
      ),
    get: (id: string) =>
      call<AdminPost>(() => getAdminPost({ ...options(), path: { post_id: id } })),
    save: (id: string, version: number, fields: PostFields) =>
      call<AdminPost>(() =>
        saveAdminPost({ ...options(), path: { post_id: id }, body: { version, ...fields } }),
      ),
    publish: (id: string, version: number) => act(publishAdminPost, id, version),
    unpublish: (id: string, version: number) => act(unpublishAdminPost, id, version),
    discard: (id: string, version: number) => act(discardAdminPost, id, version),
    remove: (id: string, version: number) =>
      call<void>(() => deleteAdminPost({ ...options(), path: { post_id: id }, body: { version } })),
  }
}

export type AdminApi = ReturnType<typeof createAdminApi>
