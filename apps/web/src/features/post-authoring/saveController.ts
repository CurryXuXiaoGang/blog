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
  /** Set when creating found the post already there and changed since. */
  conflict?: { theirs: AdminPost }
}

type Options = {
  api: Pick<AdminApi, 'create' | 'save'>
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
  /** Saves now; true once the server has what the inputs held. */
  flush(): Promise<boolean>
  dispose(): void
}

/** Failures that trying again by itself cannot mend: only the author's click does. */
const STOPS_AUTOSAVE: ReadonlySet<AdminFailure['kind']> = new Set([
  'conflict',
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

export function createSaveController(options: Options): SaveController {
  const { api, newId, onIdChange, onChange } = options
  let { id, post } = options
  let fields = post ? pick(post) : BLANK
  /** What the server holds; null while a save without an answer leaves that open. */
  let stored: PostFields | null = fields
  let failure: AdminFailure | undefined
  let conflict: SaveState['conflict']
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

  const stopped = () => failure !== undefined && STOPS_AUTOSAVE.has(failure.kind)

  // A post not created yet is compared with a blank one, so an empty one is never created.
  // Content on its way replaces what is stored, so going back to the latter is a change too.
  const isDirty = () =>
    !stored || !same(fields, stored) || (writing !== null && !same(fields, writing.fields))

  function read(): SaveState {
    const dirty = isDirty()
    const settled = dirty || !post ? 'unsaved' : 'saved'
    const phase = writing ? 'saving' : failure ? 'failed' : settled
    return { phase, dirty, post, fields, baseVersion, failure, conflict }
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

  /** The post turned out to exist, changed since: the author has to choose (design D8). */
  function clash(theirs: AdminPost): AdminFailure {
    conflict = { theirs }
    const { version, savedAt, status } = theirs
    return { kind: 'conflict', version, savedAt, status }
  }

  /** Sends exactly `sent`: by the second request the inputs may hold a half-composed word. */
  async function write(sent: PostFields): Promise<AdminFailure | undefined> {
    let renamed = false
    while (!post) {
      const result = await api.create(id, sent)
      if (result.ok) {
        const answer: AdminPost = result.data
        if (!same(answer, sent) && answer.version > 1) return clash(answer)
        accept(answer)
        if (same(answer, sent)) return undefined
        // An earlier attempt got through with older content; what is here now goes on top.
        break
      }
      if (result.failure.kind !== 'id_in_use' || renamed || disposed) return result.failure
      renamed = true
      const oldId = id
      id = newId()
      onIdChange(oldId, id)
    }
    const result = await api.save(id, baseVersion!, sent)
    if (result.ok) {
      accept(result.data)
      return undefined
    }
    const { failure } = result
    if (failure.kind === 'network' || (failure.kind === 'server' && failure.status >= 500)) {
      stored = null
    }
    return failure
  }

  async function saveNow(): Promise<boolean> {
    const { byHand, done } = waiting!
    waiting = null
    if (disposed || failure?.kind === 'conflict' || (stopped() && !byHand)) return false
    if (composing) {
      overdue = { byHand: byHand || overdue?.byHand === true }
      return false
    }
    clearTimers()
    if (!isDirty()) return post !== null
    failure = undefined
    writing = { fields, done }
    cameOnline = false
    emit()
    failure = await write(fields)
    writing = null
    const saved = !failure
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
    if (failure?.kind === 'network' || failure?.kind === 'auth_unavailable') autosave()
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
      if (!isDirty() && !stopped()) failure = undefined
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
    dispose() {
      disposed = true
      clearTimers()
      window.removeEventListener('online', online)
      document.removeEventListener('visibilitychange', hidden)
    },
  }
}
