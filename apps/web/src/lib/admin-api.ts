/**
 * The authoring API as the writing pages see it: called from the browser through the generated
 * client, renewing an expired login once, with every outcome put into one of a few kinds.
 */
import {
  createAdminPost,
  takeDownSitePost,
  returnReview,
  restoreSitePost,
  listSitePosts,
  listSiteWriters,
  stopSiteWriter,
  resumeSiteWriter,
  listReviews,
  listProfileReviews,
  approveProfileReview,
  returnProfileReview,
  getReview,
  approveReview,
  deleteAdminMedia,
  deleteAdminPost,
  discardAdminPost,
  getAdminMe,
  getAdminPost,
  getAdminProfile,
  leaveWriting,
  getAdminQuota,
  getOpenWriting,
  listAdminMedia,
  listAdminPosts,
  listAdminTags,
  publishAdminPost,
  readMyData,
  readSiteOverview,
  restoreAdminMedia,
  saveAdminPost,
  saveAdminProfile,
  startWriting,
  submitAdminPost,
  unpublishAdminPost,
  uploadAdminMedia,
  withdrawAdminPost,
  type AdminMe,
  type SitePostPage,
  type SiteWriterPage,
  type Stopped,
  type ReviewDetail,
  type PendingReviewPage,
  type PendingProfilePage,
  type Approved,
  type AdminMedia,
  type AdminMediaPage,
  type AdminPost as ApiPost,
  type AdminPostPage,
  type AdminQuota,
  type AdminTags,
  type FieldError,
  type MyData,
  type OpenWriting,
  type OwnProfile,
  type ProblemDetails,
  type ProfileInput,
  type StartInput,
} from '@/lib/api-client'
import type { Lang } from '@/lib/i18n/lang'
import { renewalMark, renewSession } from '@/lib/login'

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
        | 'leave_busy'
        | 'timeout'
        | 'profiles_off'
        | 'profile_missing'
        /** Waiting for the site owner: the post takes no save, discard or deletion. */
        | 'under_review'
        | 'not_under_review'
        | 'nothing_to_review'
        /** Only the site owner publishes directly, and has nothing to submit. */
        | 'review_required'
        | 'owner_publishes'
        /** Signed in, but without a pen name yet; and writing switched off for one who has one. */
        | 'not_started'
        | 'writing_paused'
        /** What starting to write is refused with, for the whole form. */
        | 'guidelines_changed'
        | 'writers_full'
        | 'owner_writes'
        /** The submission the site owner read no longer waits. */
        | 'review_gone'
        /** Somebody else holds the writer or the post; over soon. */
        | 'writer_leaving'
        | 'review_busy'
        /** A stop that waited for what the writer still has under way: they are not stopped. */
        | 'writer_busy'
        | 'profile_busy'
        /** The writer changed the profile the site owner read, or has none to publish under. */
        | 'profile_changed'
        | 'not_restorable'
    }
  /** Stopped by the site owner, at `stoppedAt` (seconds); `canLeave` until the account has left. */
  | { kind: 'writing_stopped'; stoppedAt: number; canLeave: boolean }
  /** Started to write too often; `seconds` is how long to wait. */
  | { kind: 'start_limit'; seconds: number }
  /** A new draft past the number a writer may keep. */
  | { kind: 'draft_limit'; limit: number }
  /** A new draft past the number a writer may start in a day. */
  | { kind: 'daily_draft_limit'; limit: number; seconds: number }
  /** More writes than a writer may send in a minute; `seconds` is how long to wait. */
  | { kind: 'too_fast'; seconds: number }
  /** A submission past the number of posts that may wait for the site owner at a time. */
  | { kind: 'pending_limit'; limit: number }
  /** A submission past the number counted within 24 hours of the first one. */
  | { kind: 'submit_limit'; limit: number; until?: number }
  /** A change of the profile past the number counted within 24 hours of the first one. */
  | { kind: 'profile_limit'; limit: number; until?: number }
  /** An upload or restore refused for a reason the author gets to see, as the API's code. */
  | { kind: 'refused'; code: string; params?: Record<string, number>; stops?: boolean }
  | { kind: 'server'; status: number }
  | { kind: 'conflict'; version: number; savedAt: string; status: string }
  | { kind: 'validation'; errors: FieldError[] }

export type AdminResult<T> = { ok: true; data: T } | { ok: false; failure: AdminFailure }

export type PostFields = {
  title: string
  summary: string
  slug: string
  bodyMarkdown: string
  tags: string[]
  language: Lang
}

/** What an API from before them neither takes nor reports. */
type Later = 'tags' | 'language'

/** As sent. What is left out stays as the server has it, and an API from before it takes that. */
export type PostInputFields = Omit<PostFields, Later> & Partial<Pick<PostFields, Later>>

/** What an answer from an older API lacks, it does not say: that is not the same as blank. */
export type AdminPost = Omit<ApiPost, Later | 'review'> & Partial<Pick<ApiPost, Later | 'review'>>

/** The same of a submission: an API from before profiles were approved says nothing of them. */
export type SubmittedPost = Omit<ReviewDetail, 'profile'> & Partial<Pick<ReviewDetail, 'profile'>>

/** What the generated client resolves to; without a response the request got no answer. */
type Outcome<T> = { data?: T; error?: unknown; response?: Response }

/** What the actions on a post share, publish and the like; the errors each declares differ. */
type Action = (sent: {
  baseUrl: string
  signal: AbortSignal
  path: { post_id: string }
  body: { version: number }
}) => Promise<Outcome<ApiPost>>

// Same origin, so the browser sends the login cookie by itself. Built anew for every attempt,
// because a timeout signal starts counting when it is made.
const options = (ms = 10000) => ({ baseUrl: '', signal: AbortSignal.timeout(ms) })
// The API gives up on these after 10 seconds: this page waits to hear so (design D11).
const IMAGE_CHANGE_MS = 20000
const DECISION_MS = 20000

/** How long the API says to wait; zero is an answer too. */
function waitSeconds(problem: Partial<ProblemDetails>, headers: Headers): number {
  const header = headers.get('Retry-After')
  const seconds = problem.retryAfterSeconds ?? (header ? Number(header) : NaN)
  return Number.isFinite(seconds) ? seconds : 60
}

function classify(status: number, error: unknown, headers: Headers): AdminFailure {
  // A forwarding failure answers with plain text, which has none of these.
  const problem = (error ?? {}) as Partial<ProblemDetails>
  const { code, current, errors, params } = problem
  if (status === 403) {
    if (code === 'mfa_required' || code === 'not_author' || code === 'review_required') {
      return { kind: code }
    }
    if (code === 'not_started' || code === 'writing_paused') return { kind: code }
    if (code === 'writing_stopped' && params?.stoppedAt !== undefined) {
      return { kind: code, stoppedAt: params.stoppedAt, canLeave: params.canLeave !== 0 }
    }
  }
  if (status === 503 && code === 'auth_unavailable') return { kind: code }
  if ((status === 404 || status === 409) && code === 'review_gone') return { kind: code }
  if (status === 429) {
    if (code === 'writer_leaving' || code === 'review_busy' || code === 'writer_busy') {
      return { kind: code }
    }
  }
  if (status === 429 && code === 'profile_busy') return { kind: code }
  if (status === 409 && code === 'not_restorable') return { kind: code }
  if (status === 409 && (code === 'profile_changed' || code === 'profile_missing')) {
    return { kind: code }
  }
  if (status === 404) {
    if (code === 'not_found' || code === 'profiles_off' || code === 'profile_missing') {
      return { kind: code }
    }
  }
  if (status === 409) {
    if (code === 'version_conflict' && current) {
      const { version, savedAt, status } = current
      return { kind: 'conflict', version, savedAt, status }
    }
    if ((code === 'draft_limit' || code === 'pending_limit') && params?.limit !== undefined) {
      return { kind: code, limit: params.limit }
    }
    if (code === 'id_in_use' || code === 'not_published' || code === 'not_draft') {
      return { kind: code }
    }
    if (code === 'under_review' || code === 'not_under_review') return { kind: code }
    if (code === 'nothing_to_review' || code === 'owner_publishes') return { kind: code }
    if (code === 'guidelines_changed' || code === 'writers_full' || code === 'owner_writes') {
      return { kind: code }
    }
  }
  const daily = code === 'submit_limit' || code === 'profile_limit'
  if (status === 429 && daily && params?.limit !== undefined) {
    const wait = problem.retryAfterSeconds
    return { kind: code, limit: params.limit, ...(wait && { until: Date.now() + wait * 1000 }) }
  }
  if (status === 429 && code === 'daily_draft_limit' && params?.limit !== undefined) {
    return { kind: code, limit: params.limit, seconds: waitSeconds(problem, headers) }
  }
  if (status === 429 && code === 'too_fast') {
    return { kind: code, seconds: waitSeconds(problem, headers) }
  }
  if (status === 429 && code === 'leave_busy') return { kind: code }
  if (status === 429 && code === 'start_limit') {
    return { kind: code, seconds: waitSeconds(problem, headers) }
  }
  if (status === 410 && code === 'post_deleted') return { kind: 'deleted' }
  if (status === 400 && (code === 'validation_failed' || code === 'slug_taken')) {
    return { kind: 'validation', errors: errors ?? [] }
  }
  if (status === 413) return { kind: 'too_large' }
  // It did not arrive in time: to the page, a slow network like any other.
  if (status === 408) return { kind: 'network' }
  return { kind: 'server', status }
}

/** Of an upload, the refusals whose reason the author gets to see (design D25). */
function classifyUpload(status: number, error: unknown, headers: Headers): AdminFailure {
  const { code, detail, errors, params } = (error ?? {}) as Partial<ProblemDetails>
  // Known by the status alone, which a proxy in front of the API also answers with.
  if (status === 413) return { kind: 'refused', code: 'too_large' }
  if (status === 408) return { kind: 'refused', code: 'upload_timeout' }
  // Over soon, so the ones after it are worth trying.
  if (status === 429 && code === 'upload_busy') return { kind: 'refused', code }
  if (status === 429 && code === 'too_fast') return classify(status, error, headers)
  // The daily number is used up: the ones after it would be refused the same way. An API from
  // before `daily_limit` words it without a code.
  if (status === 429 && (code || detail)) {
    return { kind: 'refused', code: code ?? '', ...(params && { params }), stops: true }
  }
  const reason =
    status === 400 && code === 'validation_failed'
      ? errors?.[0]?.code
      : status === 409 || status === 410 || (status === 503 && code === 'storage_unavailable')
        ? code
        : undefined
  if (!reason) return classify(status, error, headers)
  return { kind: 'refused', code: reason, ...(params && { params }) }
}

/** An image past restoring is said so. */
function classifyRestore(status: number, error: unknown, headers: Headers): AdminFailure {
  const { code } = (error ?? {}) as Partial<ProblemDetails>
  if (status === 410 && code === 'media_gone') return { kind: 'refused', code }
  return classify(status, error, headers)
}

export function createAdminApi(authUrl: string) {
  async function call<T, R = T>(
    send: () => Promise<Outcome<T>>,
    read: (data: T, status: number) => R = (data) => data as unknown as R,
    refusal = classify,
  ): Promise<AdminResult<R>> {
    const failed = (failure: AdminFailure) => ({ ok: false, failure }) as const
    const mark = renewalMark()
    let outcome = await send()
    if (outcome.response?.status === 401) {
      const renewal = await renewSession(authUrl, mark)
      if (renewal === 'login_required') return failed({ kind: 'login_required' })
      if (renewal === 'unavailable') return failed({ kind: 'auth_unavailable' })
      outcome = await send()
      if (outcome.response?.status === 401) return failed({ kind: 'still_unauthenticated' })
    }
    const { data, error, response } = outcome
    // A success whose body never arrived in full is no answer either.
    if (!response || (response.ok && error !== undefined)) return failed({ kind: 'network' })
    if (!response.ok) return failed(refusal(response.status, error, response.headers))
    return { ok: true, data: read(data as T, response.status) }
  }

  const act = (action: Action, id: string, version: number) =>
    call<AdminPost>(() => action({ ...options(), path: { post_id: id }, body: { version } }))

  /** Longer than the others, and telling a slow network apart from none. */
  async function uploadImage(id: string, blob: Blob): Promise<AdminResult<AdminMedia>> {
    let signal: AbortSignal | undefined
    const result = await call<AdminMedia>(
      () => {
        signal = AbortSignal.timeout(60000)
        return uploadAdminMedia({ baseUrl: '', signal, path: { media_id: id }, body: blob })
      },
      undefined,
      classifyUpload,
    )
    const late = !result.ok && result.failure.kind === 'network' && signal?.aborted
    return late ? { ok: false, failure: { kind: 'timeout' } } : result
  }

  /**
   * For an image that did not load: whether it can be read now, after renewing an expired login.
   */
  async function imageReadable(url: string) {
    // Only the status is wanted; the browser loads the image itself.
    const send = async () => ({
      response: await fetch(url, { signal: AbortSignal.timeout(60000) }).catch(() => undefined),
    })
    return (await call(send)).ok
  }

  return {
    /** The site owner's summary; to anyone else there is no such address. */
    site: () => call(() => readSiteOverview(options())),
    reviews: (page: number, pageSize = 10) =>
      call<PendingReviewPage>(() =>
        listReviews({ ...options(), query: { page, page_size: pageSize } }),
      ),
    /** The pen names and bios that wait; whose, goes in the body of a decision, not an address. */
    profileReviews: (page: number, pageSize = 10) =>
      call<PendingProfilePage>(() =>
        listProfileReviews({ ...options(), query: { page, page_size: pageSize } }),
      ),
    approveProfile: (profileId: string, seen: string) =>
      call<void>(() =>
        approveProfileReview({ ...options(DECISION_MS), body: { profileId, seen } }),
      ),
    returnProfile: (profileId: string, seen: string, reason: string) =>
      call<void>(() =>
        returnProfileReview({ ...options(DECISION_MS), body: { profileId, seen, reason } }),
      ),
    review: (id: string) =>
      call<SubmittedPost>(() => getReview({ ...options(), path: { submission_id: id } })),
    // A decision waits up to 5 seconds for each lock: longer than the other calls.
    /** `profileSeen` is `profile.seen` of what the site owner read: nothing else is approved. */
    approve: (id: string, profileSeen: string) =>
      call<Approved>(() =>
        approveReview({
          ...options(DECISION_MS),
          path: { submission_id: id },
          body: { profileSeen },
        }),
      ),
    giveBack: (id: string, reason: string) =>
      call<void>(() =>
        returnReview({ ...options(DECISION_MS), path: { submission_id: id }, body: { reason } }),
      ),
    sitePosts: (page: number) =>
      call<SitePostPage>(() => listSitePosts({ ...options(), query: { page, page_size: 10 } })),
    takeDown: (id: string, reason?: string) =>
      call<void>(() =>
        takeDownSitePost({
          ...options(DECISION_MS),
          path: { post_id: id },
          body: reason === undefined ? {} : { reason },
        }),
      ),
    restore: (id: string) =>
      call<void>(() => restoreSitePost({ ...options(DECISION_MS), path: { post_id: id } })),
    writers: (page: number) =>
      call<SiteWriterPage>(() => listSiteWriters({ ...options(), query: { page, page_size: 10 } })),
    stopWriter: (profileId: string) =>
      call<Stopped>(() => stopSiteWriter({ ...options(DECISION_MS), body: { profileId } })),
    resumeWriter: (stoppedAt: string) =>
      call<void>(() => resumeSiteWriter({ ...options(DECISION_MS), body: { stoppedAt } })),
    /** Which account this is. An API from before it answers 404. */
    me: () => call<AdminMe>(() => getAdminMe(options())),
    /** The guidelines as dated now; answers 404 while open writing is off. */
    openWriting: () => call<OpenWriting>(() => getOpenWriting(options())),
    /** Takes the pen name, and with it the account starts to write. */
    startWriting: (body: StartInput) =>
      call<OwnProfile>(() => startWriting({ ...options(), body })),
    /** The caller's own usage and limits. An API from before them answers 404. */
    quota: () => call<AdminQuota>(() => getAdminQuota(options())),
    imageReadable,
    /** What the export-or-leave page needs to know; also renews an expired login for a download. */
    myData: () => call<MyData>(() => readMyData(options())),
    leave: (keepPublished: boolean) =>
      call<void>(() => leaveWriting({ ...options(), body: { keepPublished, confirm: true } })),
    /** The author's public profile; only there while author profiles are on. */
    profile: () => call<OwnProfile>(() => getAdminProfile(options())),
    saveProfile: (body: ProfileInput) =>
      call<OwnProfile>(() => saveAdminProfile({ ...options(), body })),
    uploadImage,
    removeImage: (id: string) =>
      call<void>(() => deleteAdminMedia({ ...options(IMAGE_CHANGE_MS), path: { media_id: id } })),
    restoreImage: (id: string) =>
      call<AdminMedia>(
        () => restoreAdminMedia({ ...options(IMAGE_CHANGE_MS), path: { media_id: id } }),
        undefined,
        classifyRestore,
      ),
    images: (page: number, pageSize = 10) =>
      call<AdminMediaPage>(() =>
        listAdminMedia({ ...options(), query: { page, page_size: pageSize } }),
      ),
    list: (page: number) =>
      call<AdminPostPage>(() => listAdminPosts({ ...options(), query: { page, page_size: 10 } })),
    /** The tags used so far. An API from before them answers 404, a failure like any other. */
    tags: () => call<AdminTags>(() => listAdminTags(options())),
    /** `existing` says the id was already there: an earlier attempt got through. */
    create: (id: string, fields: PostInputFields) =>
      call(
        () => createAdminPost({ ...options(), body: { id, ...fields } }),
        (post: AdminPost, status) => ({ ...post, existing: status === 200 }),
      ),
    get: (id: string) =>
      call<AdminPost>(() => getAdminPost({ ...options(), path: { post_id: id } })),
    save: (id: string, version: number, fields: PostInputFields) =>
      call<AdminPost>(() =>
        saveAdminPost({ ...options(), path: { post_id: id }, body: { version, ...fields } }),
      ),
    publish: (id: string, version: number) => act(publishAdminPost, id, version),
    unpublish: (id: string, version: number) => act(unpublishAdminPost, id, version),
    discard: (id: string, version: number) => act(discardAdminPost, id, version),
    submit: (id: string, version: number) => act(submitAdminPost, id, version),
    withdraw: (id: string, version: number) => act(withdrawAdminPost, id, version),
    remove: (id: string, version: number) =>
      call<void>(() => deleteAdminPost({ ...options(), path: { post_id: id }, body: { version } })),
  }
}

export type AdminApi = ReturnType<typeof createAdminApi>
