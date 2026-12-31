/**
 * Saves one post: when to, in which order and with which version (design D4, D5). It never changes
 * what the author typed; answers only bring the version and the status.
 */
import type {
  AdminApi,
  AdminFailure,
  AdminPost,
  AdminResult,
  PostFields,
  PostInputFields,
} from '@/lib/admin-api'
import type { FieldError } from '@/lib/api-client'
import { isIdentityFailure } from './AuthNotice'
import type { Backup } from './backup'

const IDLE_MS = 3000
const LONGEST_WAIT_MS = 30_000

export const BLANK: PostFields = { title: '', summary: '', slug: '', bodyMarkdown: '', tags: [] }

export type SaveState = {
  phase: 'unsaved' | 'saving' | 'saved' | 'failed'
  /** Whether the inputs hold something the server is not known to have. */
  dirty: boolean
  /** The post as last answered; null until it is created. */
  post: AdminPost | null
  fields: PostFields
  /** The version the inputs grew from; null while the post is not known to be created. */
  baseVersion: number | null
  failure?: AdminFailure
  /** Set when the post was changed elsewhere; nothing is saved until the author has chosen. */
  conflict?: { theirs: AdminPost }
  /** The inputs now hold a version changed elsewhere; there was nothing unsaved to choose about. */
  refreshed?: boolean
  /**
   * An action may or may not have been done. Until that is known, every write reads the post
   * first; the action itself is never sent again without the author (design D20).
   */
  unconfirmed: boolean
  /** The last action that was not done, or not known to be. */
  action?: ActionFailure
  /** Readers see just what the inputs hold since the last click: for the first time, or anew. */
  shown?: 'published' | 'updated' | undefined
  /** The draft is being deleted, or was: nothing may be typed and nothing is saved. */
  deleting: boolean
  /** Deleted elsewhere. What is here waits for the author: saved as a new draft, or dropped. */
  gone: boolean
  /** The server's tags are not confirmed and none were set here: `fields.tags` says nothing. */
  tagsUnknown?: boolean
  /** Tags were set here over unconfirmed ones: they must be compared before they are saved. */
  tagsUnchecked?: boolean
}

export type ActionKind = 'publish' | 'unpublish' | 'discard'

/** What the author saw when the confirmation opened; an action is agreed to for that only. */
export type Agreed = Pick<SaveState, 'post' | 'fields' | 'tagsUnknown'>

export type ActionFailure = {
  kind: ActionKind | 'remove'
  failure: AdminFailure
  /** It may have been done all the same. */
  unsure: boolean
  /** What the inputs held then: a reason about a field no longer counts once it was changed. */
  fields: PostFields
}

/** What the server refused about the fields, without those changed since. */
export function actionErrors({ action, fields }: SaveState): FieldError[] {
  if (action?.failure.kind !== 'validation') return []
  return action.failure.errors.filter(({ field }) => {
    const name = field as keyof PostFields
    // By content: the tags are a list, made anew by every change.
    return JSON.stringify(fields[name]) === JSON.stringify(action.fields[name])
  })
}

type Options = {
  api: Pick<AdminApi, 'create' | 'save' | 'get' | 'remove' | ActionKind>
  id: string
  post: AdminPost | null
  /** Opened with only what is kept on this device: the post itself was deleted. */
  gone?: boolean
  newId: () => string
  onIdChange(oldId: string, newId: string): void
  onChange(state: SaveState): void
}

export type SaveController = {
  readonly state: SaveState
  edit(fields: PostFields): void
  /** While an input method is composing, nothing is saved. */
  setComposing(on: boolean): void
  /** Puts back content kept on this device, to be saved over the version it grew from. */
  restore(data: Backup): void
  /**
   * Saves now; true once the server has what the inputs held. With nothing unsaved it is true
   * without asking the server, even right after a 409 whose newer version could not be read yet.
   * So an action that follows (publish and the like) must read first or handle a 409 itself.
   */
  flush(): Promise<boolean>
  /** In a conflict: saves what is here over the version changed elsewhere. */
  resolveMine(): Promise<boolean>
  /** In a conflict: puts the version changed elsewhere into the inputs. */
  resolveTheirs(): void
  /**
   * Publishes, takes offline or discards, after the author agreed to it. The first two save what
   * the inputs hold; discarding drops what is not sent yet. A second call joins the first.
   * Not done, but `refreshed`, when the post is no longer what the author agreed to act on.
   */
  act(kind: ActionKind, seen: Agreed): Promise<AdminResult<AdminPost>>
  /** Deletes the draft. After that this controller never writes again and has nothing unsaved. */
  remove(seen: Agreed): Promise<AdminResult<void>>
  /** Once deleted elsewhere: creates a new draft from what is here. */
  saveAsNew(): Promise<boolean>
  /** Once deleted elsewhere: gives up what is here. */
  abandon(): void
  dispose(): void
}

/** Failures that trying again by itself cannot mend: only the author's click does. */
const STOPS_AUTOSAVE: ReadonlySet<AdminFailure['kind']> = new Set([
  'login_required',
  'mfa_required',
  'not_author',
  'still_unauthenticated',
  'not_found',
  'deleted',
  'id_in_use',
])

/** The content of a post, or of an answer or a backup from before tags. */
type Content = PostInputFields

export const pick = ({ title, summary, slug, bodyMarkdown, tags = [] }: Content): PostFields => ({
  title,
  summary,
  slug,
  bodyMarkdown,
  tags,
})

export const sameTags = (a: string[] = [], b: string[] = []) =>
  a.length === b.length && a.every((tag, i) => tag === b[i])

const sameText = (a: Content, b: Content) =>
  a.title === b.title &&
  a.summary === b.summary &&
  a.slug === b.slug &&
  a.bodyMarkdown === b.bodyMarkdown

export const same = (a: Content, b: Content) => sameText(a, b) && sameTags(a.tags, b.tags)

/** A new post without tags says nothing about them. */
const toCreate = ({ tags, ...rest }: PostFields): PostInputFields =>
  tags.length > 0 ? { ...rest, tags } : rest

/** The write is over, for better or worse, or what was sent still has to be saved. */
type Step = { next: 'save' } | { next: 'nothing'; failure?: AdminFailure | undefined }

/** Whether the write may have been done all the same. */
const unknownOutcome = (failure: AdminFailure) =>
  failure.kind === 'network' || (failure.kind === 'server' && failure.status >= 500)

/** Whether the failure says that the draft was deleted. */
export const isDeleted = ({ kind }: AdminFailure) => kind === 'not_found' || kind === 'deleted'

/** Whether the post is as the action leaves it; what it holds is for the caller to compare. */
function isDone(kind: ActionKind, latest: AdminPost, before: AdminPost): boolean {
  if (kind === 'unpublish') return latest.status === 'unpublished'
  if (latest.hasUnpublishedChanges) return false
  if (kind === 'publish') return latest.status === 'published'
  // Published anew elsewhere, it has no unpublished changes either.
  return latest.publicUpdatedAt === before.publicUpdatedAt
}

const conflictWith = ({ version, savedAt, status }: AdminPost): AdminFailure => ({
  kind: 'conflict',
  version,
  savedAt,
  status,
})

export function createSaveController(options: Options): SaveController {
  const { newId, onIdChange, onChange } = options
  let { id, post } = options
  let fields = post ? pick(post) : BLANK
  /** What the server holds; null while a write without an answer leaves that open. */
  let stored: PostFields | null = options.gone ? null : fields
  let failure: AdminFailure | undefined
  let conflict: SaveState['conflict']
  let refreshed = false
  /** The save that got no answer, to be recognised on the server before the next one (design D22). */
  let unanswered: { fields: PostInputFields; version: number } | null = null
  /** A write that held tags got no answer, so which ones the server has is open. */
  let tagsOpen = false
  /*
   * An API from before tags answers without any, which says nothing about them. `known` is what the
   * server was last reported to have; `sure` is false until an answer held them, and again once a
   * version this page did not make came without them. A post not created yet has none.
   */
  let known: string[] | undefined = post ? post.tags : []
  let sure = known !== undefined
  /** The version of the last answer. */
  let lineage = post?.version
  /** The inputs hold tags set here, not known to be on the server. */
  let mine = false
  /** The answers that came without tags, and got the known ones. */
  const unreported = new WeakSet<AdminPost>()
  /** Every list of tags this page has sent, to tell its own from others'. */
  const sentTags: string[][] = []
  /** The tags turned out to be others than the author has set meanwhile. */
  let surprise: AdminPost | null = null
  /** Every creation that got no answer: a first version holding none of them is not this page's. */
  let attempts: PostInputFields[] = []
  /** Changed elsewhere, but what is there could not be read yet: read before writing anything. */
  let behind = false
  /** The action not known to be done, the post before it and what the inputs held (design D20). */
  let unconfirmed: { kind: ActionKind; before: AdminPost; typed: PostFields } | null = null
  let action: ActionFailure | undefined
  let shown: SaveState['shown']
  /** What the inputs held before a discard found done replaced it, and the post since then. */
  let replaced: { typed: PostFields; by: AdminPost } | null = null
  /** The author agreed to publish or take offline what is here: a discard found done keeps it. */
  let keeping = false
  /** Since the author agreed, the post turned out not to be what they saw. */
  let shifted = false
  let acting: Promise<AdminResult<AdminPost>> | null = null
  /** While set, saves are dropped: what is not sent yet is about to be thrown away. */
  let holding = false
  let erasing: Promise<AdminResult<void>> | null = null
  let deleting = false
  /** A deletion was sent and never answered, so this page may be what deleted the draft. */
  let removalSent = false
  /** The draft may be deleted: nothing is saved before the author types or clicks again. */
  let paused = false
  let gone = options.gone ?? false
  /** The id of the new draft, the same for every attempt, so that only one is created. */
  let replacement: string | null = null
  let recreating: Promise<boolean> | null = null
  /** Deleted or given up: what is still here is not wanted any more. */
  let retired = false
  /** Sent with the next save. Restored content keeps the version it grew from, older or not. */
  let baseVersion = post?.version ?? null

  let composing = false
  /** A save came due while composing; one asked for by hand stays so. */
  let overdue: { byHand: boolean } | null = null
  let disposed = false
  let idle: ReturnType<typeof setTimeout> | undefined
  let deadline: ReturnType<typeof setTimeout> | undefined

  /** Every write goes through here, so each one uses the version the one before it returned. */
  let queue: Promise<unknown> = Promise.resolve()
  let waiting: { byHand: boolean; done: Promise<boolean> } | null = null
  let writing: { fields: PostFields; done: Promise<boolean> } | null = null
  /** The network came back during the write, too late for that write. */
  let cameOnline = false

  const stopped = () =>
    gone || conflict !== undefined || (failure !== undefined && STOPS_AUTOSAVE.has(failure.kind))

  // A post not created yet is compared with a blank one, so an empty one is never created.
  // Content on its way replaces what is stored, so going back to the latter is a change too.
  // In a conflict nothing counts as saved: what is here waits for the author's choice.
  const isDirty = () =>
    !retired &&
    (gone ||
      conflict !== undefined ||
      !stored ||
      tagsOpen ||
      !same(fields, stored) ||
      (writing !== null && !same(fields, writing.fields)))

  function read(): SaveState {
    const dirty = isDirty()
    const settled = dirty || !post ? 'unsaved' : 'saved'
    const phase = writing || recreating ? 'saving' : failure ? 'failed' : settled
    return {
      phase,
      dirty,
      post,
      fields,
      baseVersion,
      failure,
      conflict,
      refreshed,
      unconfirmed: unconfirmed !== null,
      action,
      shown,
      deleting,
      gone,
      tagsUnknown: !sure && !mine,
      tagsUnchecked: !sure && mine,
    }
  }

  function emit() {
    if (!disposed) onChange(read())
  }

  function clearTimers() {
    clearTimeout(idle)
    clearTimeout(deadline)
    idle = deadline = undefined
  }

  // A job must never wait for flush(): that is queued behind the job itself, so both would hang.
  function enqueue<T>(job: () => Promise<T>): Promise<T> {
    const done = queue.then(job)
    queue = done.catch(() => {})
    return done
  }

  /** Tells the author that readers have it, unless what is here has changed since. */
  function announce(kind: ActionKind, latest: AdminPost, before: AdminPost['status']) {
    const current = kind === 'publish' && same(fields, latest)
    shown = current ? (before === 'published' ? 'updated' : 'published') : undefined
  }

  /**
   * Every answer about the post passes through here before anything looks at it. `made` are the
   * versions the request can have led to; another one was made elsewhere.
   */
  function learn<T extends AdminPost>(answer: T, made: (number | undefined)[]): T {
    const { tags, version } = answer
    lineage = version
    if (tags === undefined) {
      if (!made.includes(version)) sure = false
      const carried = known === undefined ? { ...answer } : { ...answer, tags: known }
      unreported.add(carried)
      return carried
    }
    if (!sure) {
      if (stored) stored = { ...stored, tags }
      if (post) post = { ...post, tags }
      if (!mine) {
        // Nothing was set here: the inputs take the server's.
        fields = { ...fields, tags }
        if (unconfirmed) {
          const { before, typed } = unconfirmed
          unconfirmed.before = { ...before, tags }
          unconfirmed.typed = { ...typed, tags }
        }
      } else if (
        tags.length > 0 &&
        ![fields.tags, known, ...sentTags].some((seen) => seen && sameTags(seen, tags))
      ) {
        surprise = answer
      }
      sure = true
    }
    known = tags
    return answer
  }

  type Answering<T> = Promise<AdminResult<T>>
  async function heard<T extends AdminPost>(
    answering: Answering<T>,
    made: (number | undefined)[],
  ): Answering<T> {
    const result = await answering
    return result.ok ? { ...result, data: learn(result.data, made) } : result
  }
  /** A write over `version` leaves it, or makes the next one. */
  const over = (version: number) => [version, version + 1]
  const api: Options['api'] = {
    create: (postId, sent) => heard(options.api.create(postId, sent), [1]),
    save: (postId, v, sent) => heard(options.api.save(postId, v, sent), over(v)),
    get: (postId) => heard(options.api.get(postId), [lineage]),
    publish: (postId, v) => heard(options.api.publish(postId, v), over(v)),
    unpublish: (postId, v) => heard(options.api.unpublish(postId, v), over(v)),
    discard: (postId, v) => heard(options.api.discard(postId, v), over(v)),
    remove: (postId, v) => options.api.remove(postId, v),
  }

  /**
   * Whether the post holds what was compared or sent. Where the answer came without tags, or the
   * other side has none to speak of, they are not compared.
   */
  const matches = (answer: AdminPost, other: Content) =>
    sameText(answer, other) &&
    (unreported.has(answer) || other.tags === undefined || sameTags(answer.tags, other.tags))

  /** What the author agreed to, with the tags that have since arrived where none were shown. */
  const asSeen = (seen: Agreed): PostFields =>
    seen.tagsUnknown ? { ...seen.fields, tags: fields.tags } : seen.fields

  function accept(answer: AdminPost) {
    post = answer
    stored = pick(answer)
    baseVersion = answer.version
    behind = false
    if (unreported.has(answer)) return
    tagsOpen = false
    if (sameTags(answer.tags, fields.tags)) mine = false
  }

  /**
   * The post was changed elsewhere. The author has to choose (design D8), unless both sides hold
   * the same, or nothing here is unsaved: then the inputs only follow.
   */
  function clash(theirs: AdminPost): AdminFailure | undefined {
    unanswered = null
    unconfirmed = null
    action = undefined
    shown = undefined
    behind = false
    surprise = null
    if (same(theirs, fields)) {
      accept(theirs)
      return undefined
    }
    if (!stored || tagsOpen || !same(fields, stored)) conflict = { theirs }
    // An input method at work must not have the text changed under it.
    else if (composing) behind = true
    else {
      accept(theirs)
      fields = pick(theirs)
      mine = false
      refreshed = true
      shifted = true
    }
    return conflictWith(theirs)
  }

  /** The draft was deleted elsewhere. It is not created again unless the author says so. */
  function vanish() {
    gone = true
    stored = null
    unanswered = null
    unconfirmed = null
    behind = false
    action = undefined
    shown = undefined
    refreshed = false
    clearTimers()
  }

  /** Takes over what was read when the change is this page's own, made without an answer. */
  function recognise(latest: AdminPost): Step | null {
    if (unanswered && matches(latest, unanswered.fields)) {
      accept(latest)
      return { next: 'save' }
    }
    if (unanswered?.version === latest.version) {
      // Not there, but it may still arrive, so what is stored stays open.
      post = latest
      return { next: 'save' }
    }
    if (!unconfirmed) return null
    const { kind, before, typed } = unconfirmed
    const done = isDone(kind, latest, before)
    if (!matches(latest, before) && !(kind === 'discard' && done)) return null
    accept(latest)
    if (!done) return { next: 'save' }
    unconfirmed = null
    action = undefined
    announce(kind, latest, before.status)
    if (kind !== 'discard' || composing || !same(fields, typed)) return { next: 'save' }
    if (keeping) {
      shifted = true
      return { next: 'save' }
    }
    replaced = { typed, by: latest }
    fields = pick(latest)
    mine = false
    return { next: 'nothing' }
  }

  /** Reads the post when what is on the server is in doubt, before anything is written. */
  async function catchUp(): Promise<Step> {
    if (!unanswered && !behind && !unconfirmed) return { next: 'save' }
    const latest = await api.get(id)
    if (!latest.ok) return { next: 'nothing', failure: latest.failure }
    const own = recognise(latest.data)
    if (own) return own
    if (!unanswered && latest.data.version === baseVersion) {
      // The inputs were brought back to this version since the save that was refused.
      behind = false
      post = latest.data
      return { next: 'save' }
    }
    return { next: 'nothing', failure: clash(latest.data) }
  }

  /** Whether what is here may go on top of a post found created (design D4). */
  const isOwn = (found: AdminPost) =>
    found.version === 1 && attempts.some((attempt) => matches(found, attempt))

  /** Creates the post, or finds it created by an earlier attempt. */
  async function add(sent: PostFields): Promise<Step> {
    const end = (failure?: AdminFailure): Step => ({ next: 'nothing', failure })
    if (same(sent, BLANK)) {
      // Emptied after a creation without an answer. Whether there is a post to empty has to be
      // read: creating it again could make an empty one.
      const latest = await api.get(id)
      if (latest.ok) {
        if (!isOwn(latest.data)) return end(clash(latest.data))
        accept(latest.data)
        return { next: 'save' }
      }
      if (latest.failure.kind !== 'not_found') return end(latest.failure)
      stored = BLANK
      tagsOpen = false
      return end()
    }
    for (let renamed = false; ; renamed = true) {
      const body = toCreate(sent)
      if (body.tags) sentTags.push(body.tags)
      const result = await api.create(id, body)
      if (result.ok) {
        const answer: AdminPost = result.data
        const asSent = same(answer, sent)
        if (!matches(answer, sent) && !isOwn(answer)) return end(clash(answer))
        accept(answer)
        // Otherwise an earlier attempt got through; what is here now goes on top.
        return asSent && !tagsOpen ? end() : { next: 'save' }
      }
      if (unknownOutcome(result.failure)) {
        stored = null
        attempts.push(sent)
        if (body.tags) tagsOpen = true
      }
      if (result.failure.kind !== 'id_in_use' || renamed || disposed) return end(result.failure)
      const oldId = id
      id = newId()
      attempts = []
      onIdChange(oldId, id)
    }
  }

  /**
   * Whether `tags` has to go with a save: they are not the ones the server is known to have. While
   * those are unconfirmed, only tags set here count.
   */
  const changesTags = (sent: PostFields) =>
    (sure || mine) && (tagsOpen || !sameTags(sent.tags, (stored ?? post!).tags))

  /**
   * Saves over `version`. Tags not changed here are left out, so that a page cannot undo a change
   * made elsewhere.
   */
  async function send(version: number, sent: PostFields) {
    const { tags, ...rest } = sent
    const changed = changesTags(sent)
    const base = (stored ?? post!).tags
    const reported = sure
    const body = changed ? sent : rest
    if (changed) sentTags.push(tags)
    const result = await api.save(id, version, body)
    if (changed && !result.ok && unknownOutcome(result.failure)) tagsOpen = true
    // Left out, yet the answer holds others: they were changed elsewhere.
    const elsewhere =
      !changed && result.ok && (reported ? !sameTags(result.data.tags, base) : surprise !== null)
    // What the request held, or would have left as it is.
    const held: PostInputFields = changed ? sent : { ...rest, ...(reported && { tags: base }) }
    return { result, elsewhere, held }
  }

  /** Sends exactly `sent`: by the second request the inputs may hold a half-composed word. */
  async function write(typed: PostFields): Promise<AdminFailure | undefined> {
    let sent = typed
    // Noted before any reading: tags set during one are in the inputs, not in `sent`.
    const unseen = !sure && !mine
    /** Once the server's tags are known, `sent` has those where it said nothing about them. */
    const fillIn = () => {
      if (unseen && sure) sent = { ...sent, tags: known! }
    }
    if (!post) {
      const added = await add(sent)
      if (added.next === 'nothing') return added.failure
    } else {
      const ready = await catchUp()
      if (ready.next === 'nothing') return ready.failure
      // Never over tags this page has not seen: read them, and wait if they are still not told.
      if (!sure && changesTags(sent)) {
        const latest = await api.get(id)
        if (!latest.ok) return latest.failure
        if (!sure) return { kind: 'server', status: 503 }
      }
      if (surprise) return clash(surprise)
      fillIn()
      if (stored && !tagsOpen && same(stored, sent)) {
        unanswered = null
        return undefined
      }
    }

    let { result, elsewhere, held } = await send(baseVersion!, sent)
    if (!result.ok && result.failure.kind === 'conflict' && (unanswered || unconfirmed)) {
      // It arrived late, after the reading above. Compared only this once more.
      const latest = await api.get(id)
      if (!latest.ok) return latest.failure
      const own = recognise(latest.data)
      if (!own) return clash(latest.data)
      unanswered = null
      if (surprise) return clash(surprise)
      fillIn()
      if (own.next === 'nothing' || same(latest.data, sent)) return undefined
      ;({ result, elsewhere, held } = await send(latest.data.version, sent))
    }
    if (result.ok) {
      unanswered = null
      if (elsewhere) return clash(result.data)
      // With a newer version on the server, the action can no longer arrive.
      if (result.data.version !== baseVersion) unconfirmed = null
      accept(result.data)
      return undefined
    }
    const { failure } = result
    if (unknownOutcome(failure)) {
      stored = null
      unanswered = { fields: held, version: baseVersion! }
    } else if (failure.kind === 'conflict') {
      behind = true
      const latest = await api.get(id)
      return latest.ok ? clash(latest.data) : latest.failure
    }
    return failure
  }

  /** Ends a conflict: from here on the inputs count as grown from that version. */
  function settle(theirs: AdminPost) {
    conflict = undefined
    surprise = null
    failure = undefined
    action = undefined
    accept(theirs)
  }

  async function saveNow(): Promise<boolean> {
    const { byHand, done } = waiting!
    waiting = null
    if (disposed || holding || gone || conflict) return false
    if ((stopped() || paused) && !byHand) return false
    if (composing) {
      overdue = { byHand: byHand || overdue?.byHand === true }
      return false
    }
    clearTimers()
    if (!isDirty() && !unconfirmed) return post !== null
    failure = undefined
    // By itself it is no answer to the author, who may not have read the notice yet.
    if (byHand) refreshed = false
    writing = { fields, done }
    cameOnline = false
    emit()
    failure = await write(fields)
    writing = null
    if (failure && isDeleted(failure)) vanish()
    const saved = !failure && post !== null
    // The action failed on who was asking or on the server, and neither is in the way any more.
    if (saved && action && !action.unsure && action.failure.kind !== 'validation') {
      action = undefined
    }
    // What was refused may be gone from the inputs by now.
    if (!isDirty() && !stopped()) failure = undefined
    emit()
    if (cameOnline) retryOnline()
    return saved
  }

  function request(byHand: boolean): Promise<boolean> {
    if (waiting) {
      waiting.byHand ||= byHand
      return waiting.done
    }
    if (writing && same(writing.fields, fields)) return writing.done
    waiting = { byHand, done: enqueue(saveNow) }
    return waiting.done
  }

  const autosave = () => void request(false)

  function schedule() {
    if (stopped()) return
    clearTimeout(idle)
    if (!composing) idle = setTimeout(autosave, IDLE_MS)
    deadline ??= setTimeout(() => {
      deadline = undefined
      autosave()
    }, LONGEST_WAIT_MS)
  }

  function retryOnline() {
    const kind = failure?.kind
    const unread = kind === 'server' && (unanswered !== null || behind)
    if (kind === 'network' || kind === 'auth_unavailable' || unread || unconfirmed) autosave()
  }

  /** Ends an action that was not done, or not known to be. */
  function giveUp(kind: ActionFailure['kind'], failure: AdminFailure, unsure: boolean) {
    if (isDeleted(failure)) vanish()
    // Without a conflict to settle, the inputs only followed; `refreshed` says so already.
    else if (failure.kind !== 'conflict' || conflict || unsure)
      action = { kind, failure, unsure, fields }
    return { ok: false, failure } as const
  }

  /** The post is not what the author agreed to act on, so the action needs their word again. */
  function askAgain(kind: ActionFailure['kind'], latest: AdminPost) {
    if (!conflict) refreshed = true
    return giveUp(kind, conflictWith(latest), false)
  }

  function succeed(kind: ActionKind, latest: AdminPost, typed: PostFields) {
    failure = undefined
    action = undefined
    unconfirmed = null
    accept(latest)
    // A save without an answer may still arrive, unless the version has moved on.
    if (unanswered && latest.version !== unanswered.version) unanswered = null
    if (kind === 'discard' && !composing && same(fields, typed)) {
      fields = pick(latest)
      mine = false
      // The tags that came as a surprise went with the inputs.
      surprise = null
    }
    return { ok: true, data: latest } as const
  }

  /** Nothing was sent; the state says why already. */
  function refusal() {
    const refused = failure ?? (post && conflictWith(post))
    return { ok: false, failure: refused ?? { kind: 'validation', errors: [] } } as const
  }

  /** In doubt or refused for who is asking, saving waits for the next change, `online` or click. */
  function resume() {
    const refused = read().action
    const wait = refused && (refused.unsure || STOPS_AUTOSAVE.has(refused.failure.kind))
    if (isDirty() && !wait) schedule()
    emit()
  }

  /** Whether the post has become what the author wants, by an earlier attempt or elsewhere. */
  function isDoneAlready(kind: ActionKind, seen: Agreed): boolean {
    if (!post || post.version === seen.post?.version) return false
    return isDone(kind, post, seen.post ?? post) && (kind !== 'publish' || same(post, seen.fields))
  }

  /** The confirmation says something else for another status. */
  const sameStatus = (seen: Agreed) => (post?.status ?? 'draft') === (seen.post?.status ?? 'draft')

  async function actNow(
    kind: ActionKind,
    saved: Promise<boolean> | null,
    seen: Agreed,
  ): Promise<AdminResult<AdminPost>> {
    // That save was queued before this job, so waiting for it cannot hang.
    const ready = saved === null || (await saved)
    if (!ready || disposed || gone || conflict || !post) return refusal()
    const doubtful = unconfirmed !== null
    const known = await catchUp()
    if (known.next === 'nothing' && known.failure) {
      return giveUp(kind, known.failure, doubtful || unknownOutcome(known.failure))
    }
    if (baseVersion !== post.version) {
      // Restored content grew from an older version; the author has not seen the newer one.
      clash(post)
      return askAgain(kind, post)
    }
    const before = post
    const typed = asSeen(seen)
    if ((!shifted || kind === 'discard') && isDoneAlready(kind, seen)) {
      return succeed(kind, before, typed)
    }
    // Readers get exactly what the author saw when agreeing.
    if (shifted || !sameStatus(seen) || (kind === 'publish' && !same(before, typed))) {
      return askAgain(kind, before)
    }

    let lost = false
    for (let again = false; ; again = true) {
      if (disposed) return giveUp(kind, { kind: 'network' }, lost)
      const result = await api[kind](id, baseVersion)
      if (result.ok) return succeed(kind, result.data, typed)
      const refused = result.failure
      if (unknownOutcome(refused)) {
        lost = true
        unconfirmed = { kind, before, typed }
      } else if (refused.kind !== 'conflict') {
        // Refused for who is asking, which says nothing about the attempt that got no answer.
        return giveUp(kind, refused, lost && isIdentityFailure(refused))
      }

      const latest = await api.get(id)
      if (!latest.ok) {
        behind = true
        return giveUp(kind, latest.failure, lost || unknownOutcome(latest.failure))
      }
      const own =
        matches(latest.data, before) ||
        (unanswered !== null && matches(latest.data, unanswered.fields))
      if (isDone(kind, latest.data, before) && (own || kind === 'discard')) {
        return succeed(kind, latest.data, typed)
      }
      if (!own) {
        clash(latest.data)
        return askAgain(kind, latest.data)
      }
      accept(latest.data)
      // Changed elsewhere, if not in what it holds.
      if (!lost) return askAgain(kind, latest.data)
      if (again) return giveUp(kind, refused, true)
    }
  }

  async function perform(kind: ActionKind, seen: Agreed): Promise<AdminResult<AdminPost>> {
    if (post && !conflict && !gone && !isDoneAlready(kind, seen)) {
      const changed = !same(fields, asSeen(seen))
      if (changed && kind !== 'discard' && replaced?.by === post && same(fields, post)) {
        // Thrown away by the earlier discard, but wanted again since.
        if (same(replaced.typed, seen.fields)) fields = asSeen(seen)
      }
      if (changed || !sameStatus(seen)) {
        const refused = askAgain(kind, post)
        resume()
        return refused
      }
    }
    action = undefined
    shown = undefined
    refreshed = false
    shifted = false
    keeping = kind !== 'discard'
    let saved: Promise<boolean> | null = null
    if (kind === 'discard') {
      clearTimers()
      holding = true
    } else if (isDirty() || !post) {
      saved = request(true)
    }
    const result = await enqueue(() => actNow(kind, saved, seen))
    if (result.ok) announce(kind, result.data, seen.post?.status ?? 'draft')
    holding = false
    keeping = false
    resume()
    return result
  }

  async function removeNow(): Promise<AdminResult<void>> {
    if (disposed || gone || conflict || !post) return refusal()
    /** Deleted: nothing is written from here on. */
    const done = () => {
      retired = true
      stop()
      return { ok: true, data: undefined } as const
    }
    // Gone after a deletion without an answer is what the author asked for, not a surprise.
    const notRemoved = (failure: AdminFailure, unsure: boolean) =>
      removalSent && isDeleted(failure) ? done() : giveUp('remove', failure, unsure)
    const known = await catchUp()
    if (known.next === 'nothing' && known.failure) {
      return notRemoved(known.failure, unknownOutcome(known.failure))
    }
    if (baseVersion !== post.version) clash(post)
    if (shifted || conflict) return askAgain('remove', post)
    for (let again = false; ; again = true) {
      if (disposed) return giveUp('remove', { kind: 'network' }, false)
      const result = await api.remove(id, baseVersion!)
      if (result.ok) return done()
      const refused = result.failure
      if (refused.kind !== 'conflict' && refused.kind !== 'not_draft') {
        removalSent ||= unknownOutcome(refused)
        return notRemoved(refused, unknownOutcome(refused))
      }
      const latest = await api.get(id)
      if (!latest.ok) {
        behind = true
        const { failure } = refused.kind === 'conflict' ? latest : result
        return notRemoved(failure, unknownOutcome(failure))
      }
      if (refused.kind === 'not_draft') {
        if (stored && matches(latest.data, stored)) accept(latest.data)
        else clash(latest.data)
        return giveUp('remove', refused, false)
      }
      // This page's own save, arrived late. Compared only this once more.
      const own = !again && unanswered && matches(latest.data, unanswered.fields)
      if (!own) {
        clash(latest.data)
        return askAgain('remove', latest.data)
      }
      unanswered = null
      accept(latest.data)
    }
  }

  async function erase(seen: Agreed): Promise<AdminResult<void>> {
    // A changed status is for the server to refuse, with its own reason.
    if (post && !conflict && !gone && !same(fields, asSeen(seen))) return askAgain('remove', post)
    action = undefined
    refreshed = false
    shifted = false
    clearTimers()
    deleting = true
    holding = true
    const result = await enqueue(removeNow)
    if (result.ok) return result
    deleting = false
    holding = false
    paused = read().action?.unsure === true
    resume()
    return result
  }

  async function recreate(): Promise<boolean> {
    if (disposed || !gone || same(fields, BLANK)) return false
    const sent = fields
    replacement ??= newId()
    // A new post: whatever the old one had, this one has none.
    known = []
    sure = true
    const result = await api.create(replacement, toCreate(sent))
    // The address belongs to another page by now; the backup is still under the old id.
    if (disposed) return false
    if (!result.ok) {
      failure = result.failure
      // Taken, or deleted in turn: the next attempt needs another one.
      if (failure.kind === 'id_in_use' || failure.kind === 'deleted') replacement = null
      return false
    }
    const oldId = id
    id = replacement
    replacement = null
    gone = false
    // Sent for the old draft; this one was never asked to be deleted.
    removalSent = false
    const answer: AdminPost = result.data
    // An earlier attempt may have got through; then what was typed since goes on top.
    if (answer.version > 1 && !matches(answer, sent)) failure = clash(answer)
    else settle(answer)
    onIdChange(oldId, id)
    if (isDirty()) schedule()
    return conflict === undefined
  }

  function stop() {
    disposed = true
    clearTimers()
    window.removeEventListener('online', online)
    document.removeEventListener('visibilitychange', hidden)
  }

  function online() {
    if (writing) cameOnline = true
    else retryOnline()
  }

  function hidden() {
    if (document.visibilityState === 'hidden' && isDirty()) autosave()
  }

  window.addEventListener('online', online)
  document.addEventListener('visibilitychange', hidden)

  return {
    get state() {
      return read()
    },
    edit(next) {
      if (same(next, fields)) return
      mine ||= !sameTags(next.tags, fields.tags)
      fields = next
      shown = undefined
      refreshed = false
      paused = false
      if (conflict && same(fields, conflict.theirs)) settle(conflict.theirs)
      if (!isDirty() && !stopped()) failure = undefined
      // Restored content may have come with an older version; what is here now did not.
      if (post && !isDirty()) baseVersion = post.version
      schedule()
      emit()
    },
    setComposing(on) {
      if (on === composing) return
      composing = on
      if (on) {
        clearTimeout(idle)
      } else if (overdue) {
        const { byHand } = overdue
        overdue = null
        void request(byHand)
      } else if (isDirty()) {
        schedule()
      }
    },
    restore(data) {
      // Kept before there were tags, it says nothing about them: the ones here stay.
      fields = pick({ ...data, tags: data.tags ?? fields.tags })
      mine ||= data.tags !== undefined
      baseVersion = data.baseVersion
      // Created after all, but this page did not send it (design D4); or kept with tags set over
      // unseen ones, as 0. Either way the author has to choose, unless both sides hold the same.
      if (post && !baseVersion) failure = clash(post)
      schedule()
      emit()
    },
    flush() {
      paused = false
      return request(true)
    },
    async resolveMine() {
      if (!conflict) return false
      settle(conflict.theirs)
      emit()
      return request(true)
    },
    resolveTheirs() {
      if (!conflict) return
      const { theirs } = conflict
      settle(theirs)
      fields = pick(theirs)
      mine = false
      clearTimers()
      emit()
    },
    act(kind, seen) {
      acting ??= perform(kind, seen).finally(() => {
        acting = null
      })
      emit()
      return acting
    },
    remove(seen) {
      erasing ??= erase(seen).finally(() => {
        erasing = null
      })
      emit()
      return erasing
    },
    saveAsNew() {
      if (!gone) return Promise.resolve(false)
      if (!recreating) {
        failure = undefined
        recreating = enqueue(recreate).finally(() => {
          recreating = null
          emit()
        })
        emit()
      }
      return recreating
    },
    abandon() {
      retired = true
      stop()
    },
    dispose: stop,
  }
}
