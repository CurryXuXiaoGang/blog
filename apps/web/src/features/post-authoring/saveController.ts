/**
 * Saves one post: when to, in which order and with which version (design D4, D5). It never changes
 * what the author typed; answers only bring the version and the status.
 */
import type { AdminApi, AdminFailure, PostFields } from '@/lib/admin-api'
import type { AdminPost } from '@/lib/api-client'
import type { Backup } from './backup'

const IDLE_MS = 3000
const LONGEST_WAIT_MS = 30_000

export const BLANK: PostFields = { title: '', summary: '', slug: '', bodyMarkdown: '' }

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
}

type Options = {
  api: Pick<AdminApi, 'create' | 'save' | 'get'>
  id: string
  post: AdminPost | null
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

export const pick = ({ title, summary, slug, bodyMarkdown }: PostFields): PostFields => ({
  title,
  summary,
  slug,
  bodyMarkdown,
})

export const same = (a: PostFields, b: PostFields) =>
  a.title === b.title &&
  a.summary === b.summary &&
  a.slug === b.slug &&
  a.bodyMarkdown === b.bodyMarkdown

/** Creating is the whole write, for better or worse, or what was sent still has to be saved over it. */
type Added = { next: 'save' } | { next: 'nothing'; failure?: AdminFailure | undefined }

/** Whether the write may have been done all the same. */
const unknownOutcome = (failure: AdminFailure) =>
  failure.kind === 'network' || (failure.kind === 'server' && failure.status >= 500)

export function createSaveController(options: Options): SaveController {
  const { api, newId, onIdChange, onChange } = options
  let { id, post } = options
  let fields = post ? pick(post) : BLANK
  /** What the server holds; null while a write without an answer leaves that open. */
  let stored: PostFields | null = fields
  let failure: AdminFailure | undefined
  let conflict: SaveState['conflict']
  let refreshed = false
  /** The save that got no answer, to be recognised on the server before the next one (design D22). */
  let unanswered: { fields: PostFields; version: number } | null = null
  /** Changed elsewhere, but what is there could not be read yet: read before writing anything. */
  let behind = false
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
    conflict !== undefined || (failure !== undefined && STOPS_AUTOSAVE.has(failure.kind))

  // A post not created yet is compared with a blank one, so an empty one is never created.
  // Content on its way replaces what is stored, so going back to the latter is a change too.
  // In a conflict nothing counts as saved: what is here waits for the author's choice.
  const isDirty = () =>
    conflict !== undefined ||
    !stored ||
    !same(fields, stored) ||
    (writing !== null && !same(fields, writing.fields))

  function read(): SaveState {
    const dirty = isDirty()
    const settled = dirty || !post ? 'unsaved' : 'saved'
    const phase = writing ? 'saving' : failure ? 'failed' : settled
    return { phase, dirty, post, fields, baseVersion, failure, conflict, refreshed }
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

  function accept(answer: AdminPost) {
    post = answer
    stored = pick(answer)
    baseVersion = answer.version
  }

  /**
   * The post was changed elsewhere. The author has to choose (design D8), unless both sides hold
   * the same, or nothing here is unsaved: then the inputs only follow.
   */
  function clash(theirs: AdminPost): AdminFailure | undefined {
    unanswered = null
    behind = false
    if (same(theirs, fields)) {
      accept(theirs)
      return undefined
    }
    const { version, savedAt, status } = theirs
    const failure: AdminFailure = { kind: 'conflict', version, savedAt, status }
    if (!stored || !same(fields, stored)) conflict = { theirs }
    // An input method at work must not have the text changed under it.
    else if (composing) behind = true
    else {
      accept(theirs)
      fields = pick(theirs)
      refreshed = true
    }
    return failure
  }

  /** Creates the post, or finds it created by an earlier attempt. */
  async function add(sent: PostFields): Promise<Added> {
    const end = (failure?: AdminFailure): Added => ({ next: 'nothing', failure })
    if (same(sent, BLANK)) {
      // Emptied after a creation without an answer. Whether there is a post to empty has to be
      // read: creating it again could make an empty one.
      const latest = await api.get(id)
      if (latest.ok) {
        if (latest.data.version > 1) return end(clash(latest.data))
        accept(latest.data)
        return { next: 'save' }
      }
      if (latest.failure.kind !== 'not_found') return end(latest.failure)
      stored = BLANK
      return end()
    }
    for (let renamed = false; ; renamed = true) {
      const result = await api.create(id, sent)
      if (result.ok) {
        const answer: AdminPost = result.data
        const asSent = same(answer, sent)
        if (!asSent && answer.version > 1) return end(clash(answer))
        accept(answer)
        // Otherwise an earlier attempt got through; what is here now goes on top.
        return asSent ? end() : { next: 'save' }
      }
      if (unknownOutcome(result.failure)) stored = null
      if (result.failure.kind !== 'id_in_use' || renamed || disposed) return end(result.failure)
      const oldId = id
      id = newId()
      onIdChange(oldId, id)
    }
  }

  /** Sends exactly `sent`: by the second request the inputs may hold a half-composed word. */
  async function write(sent: PostFields): Promise<AdminFailure | undefined> {
    if (!post) {
      const added = await add(sent)
      if (added.next === 'nothing') return added.failure
    } else if (unanswered || behind) {
      const latest = await api.get(id)
      if (!latest.ok) return latest.failure
      if (unanswered && same(latest.data, unanswered.fields)) {
        accept(latest.data)
      } else if (latest.data.version === unanswered?.version) {
        // Not there, but it may still arrive, so what is stored stays open.
        post = latest.data
      } else if (!unanswered && latest.data.version === baseVersion) {
        // The inputs were brought back to this version since the save that was refused.
        behind = false
        post = latest.data
      } else {
        return clash(latest.data)
      }
      if (stored && same(stored, sent)) {
        unanswered = null
        return undefined
      }
    }

    let result = await api.save(id, baseVersion!, sent)
    if (!result.ok && result.failure.kind === 'conflict' && unanswered) {
      // It arrived late, after the reading above. Compared only this once more.
      const latest = await api.get(id)
      if (!latest.ok) return latest.failure
      if (!same(latest.data, unanswered.fields)) return clash(latest.data)
      unanswered = null
      accept(latest.data)
      if (same(latest.data, sent)) return undefined
      result = await api.save(id, latest.data.version, sent)
    }
    if (result.ok) {
      unanswered = null
      accept(result.data)
      return undefined
    }
    const { failure } = result
    if (unknownOutcome(failure)) {
      stored = null
      unanswered = { fields: sent, version: baseVersion! }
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
    failure = undefined
    accept(theirs)
  }

  async function saveNow(): Promise<boolean> {
    const { byHand, done } = waiting!
    waiting = null
    if (disposed || conflict || (stopped() && !byHand)) return false
    if (composing) {
      overdue = { byHand: byHand || overdue?.byHand === true }
      return false
    }
    clearTimers()
    if (!isDirty()) return post !== null
    failure = undefined
    refreshed = false
    writing = { fields, done }
    cameOnline = false
    emit()
    failure = await write(fields)
    writing = null
    const saved = !failure && post !== null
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
    if (kind === 'network' || kind === 'auth_unavailable' || unread) autosave()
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
      fields = next
      refreshed = false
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
      fields = pick(data)
      baseVersion = data.baseVersion
      if (post && baseVersion === null) {
        // Created after all, its answer lost: the same two cases as creating it again (design D4).
        if (post.version > 1) failure = clash(post)
        else baseVersion = post.version
      }
      schedule()
      emit()
    },
    flush: () => request(true),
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
      clearTimers()
      emit()
    },
    dispose() {
      disposed = true
      clearTimers()
      window.removeEventListener('online', online)
      document.removeEventListener('visibilitychange', hidden)
    },
  }
}
