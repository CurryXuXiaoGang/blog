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

export const BLANK: PostFields = {
  title: '',
  summary: '',
  slug: '',
  bodyMarkdown: '',
  tags: [],
  language: 'zh',
}

/**
 * Fields that came later: an API from before one neither takes nor reports it. Blank is what the
 * server gives them when a new post says nothing.
 */
export const OPTIONAL = ['tags', 'language'] as const
type OptionalField = (typeof OPTIONAL)[number]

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
  /** The return whose reason this page has shown, by when that version was submitted. */
  reasonShown?: string | undefined
  /**
   * What the last submission came upon instead of being done: a return, for a reason this page had
   * not shown yet, or the post waiting for the site owner already (design D19). In a conflict it
   * is about the version changed elsewhere. `overtaken`: such a return as well, but the submission
   * was sent and got no answer, so nobody can say that nothing was submitted.
   */
  withheld?: 'returned' | 'waiting' | 'overtaken' | undefined
  /** The draft is being deleted, or was: nothing may be typed and nothing is saved. */
  deleting: boolean
  /** Deleted elsewhere. What is here waits for the author: saved as a new draft, or dropped. */
  gone: boolean
  /** The server's tags are not confirmed and none were set here: `fields.tags` says nothing. */
  tagsUnknown?: boolean
  /** Tags were set here over unconfirmed ones: they must be compared before they are saved. */
  tagsUnchecked?: boolean
  /** The same two for the language: while unknown, `fields.language` is only a stand-in. */
  languageUnknown?: boolean
  languageUnchecked?: boolean
  /** Nor was one ever reported: an unknown language seen before is still the one to show. */
  languageNeverSeen?: boolean
}

export type ActionKind = 'publish' | 'unpublish' | 'discard' | 'submit' | 'withdraw'

/** What the author saw when the confirmation opened; an action is agreed to for that only. */
export type Agreed = Pick<
  SaveState,
  'post' | 'fields' | 'tagsUnknown' | 'languageUnknown' | 'reasonShown'
>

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
  /**
   * `picked` says that the author chose the language. While the server's is not known that counts
   * even if the inputs held the same as a stand-in.
   */
  edit(fields: PostFields, picked?: 'language'): void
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
   * Publishes, takes offline, discards, submits or withdraws, after the author agreed to it.
   * Publishing, taking offline and submitting save what the inputs hold; discarding drops what is
   * not sent yet. While the post waits for the site owner it takes no save, so withdrawing and
   * taking offline leave what the inputs hold unsaved until they are done.
   * A second call joins the first.
   * Not done, but `refreshed`, when the post is no longer what the author agreed to act on.
   * Submitting reads the post first, as the reason of a return goes with the next submission: not
   * done, but `withheld`, while the author has not seen it.
   */
  act(kind: ActionKind, seen: Agreed): Promise<AdminResult<AdminPost>>
  /** The page now shows why this submission was returned. Kept only as long as the page is. */
  reasonShown(submittedAt: string): void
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
  'not_started',
  'writing_stopped',
  'writing_paused',
  'still_unauthenticated',
  'not_found',
  'deleted',
  'id_in_use',
  // Until a draft is deleted, which the author does elsewhere and then clicks.
  'draft_limit',
])

/** Why an action was refused that saving does nothing about: the notice stays. */
const OUTLAST_SAVES: ReadonlySet<AdminFailure['kind']> = new Set([
  'validation',
  'too_fast',
  'daily_draft_limit',
  'pending_limit',
  'submit_limit',
  'owner_publishes',
  'review_required',
])

/** Whether the server said to wait, after which the page saves again by itself. */
export const mustWait = (
  failure: AdminFailure | undefined,
): failure is AdminFailure & { kind: 'too_fast' | 'daily_draft_limit' } =>
  failure?.kind === 'too_fast' || failure?.kind === 'daily_draft_limit'

/** The content of a post, or of an answer or a backup from before the optional fields. */
type Content = PostInputFields

export const pick = (content: Content): PostFields => {
  const { title, summary, slug, bodyMarkdown } = content
  const { tags = BLANK.tags, language = BLANK.language } = content
  return { title, summary, slug, bodyMarkdown, tags, language }
}

type OptionalValue = Content[OptionalField]

/** By content: the tags are a list, made anew by every change. Nothing said counts as blank. */
const sameValue = (name: OptionalField, a: OptionalValue, b: OptionalValue) =>
  JSON.stringify(a ?? BLANK[name]) === JSON.stringify(b ?? BLANK[name])

export const sameField = (name: OptionalField, a: Content, b: Content) =>
  sameValue(name, a[name], b[name])

/** `content`, with the optional fields it says nothing about as in `other`. */
export function fillFrom<T extends Content>(content: T, other: Content | null): T {
  const filled = OPTIONAL.map((name) => [name, content[name] ?? other?.[name]])
  return { ...content, ...Object.fromEntries(filled) }
}

const sameText = (a: Content, b: Content) =>
  a.title === b.title &&
  a.summary === b.summary &&
  a.slug === b.slug &&
  a.bodyMarkdown === b.bodyMarkdown

export const same = (a: Content, b: Content) =>
  sameText(a, b) && OPTIONAL.every((name) => sameField(name, a, b))

/** Whether nothing is written yet. The language alone is no content (design D12). */
export const isBlank = (fields: PostFields) => same({ ...fields, language: BLANK.language }, BLANK)

function without(fields: PostFields, names: readonly OptionalField[]): PostInputFields {
  const rest: PostInputFields = { ...fields }
  for (const name of names) delete rest[name]
  return rest
}

/** A new post says nothing about the optional fields left blank. */
const toCreate = (fields: PostFields) =>
  without(
    fields,
    OPTIONAL.filter((name) => sameField(name, fields, BLANK)),
  )

/** What this page knows of one optional field on the server, and did about it. */
type Track = {
  name: OptionalField
  /** What the server was last reported to have; undefined while it never was. */
  known: OptionalValue
  /**
   * False until an answer held the field, and again once a version this page did not make came
   * without it: an API from before it answers without any, which says nothing about it.
   */
  sure: boolean
  /** The inputs hold a value set here, not known to be on the server. */
  mine: boolean
  /**
   * That value was picked while the server's was not known: they are still to be compared. Only for
   * the language, where a pick may be the same as the stand-in.
   */
  picked: boolean
  /** A write that held the field got no answer, so which value the server has is open. */
  open: boolean
  /** Every value this page has sent, to tell its own from others'. */
  sent: OptionalValue[]
}

/** The write is over, for better or worse, or what was sent still has to be saved. */
type Step = { next: 'save' } | { next: 'nothing'; failure?: AdminFailure | undefined }

/** Whether the write may have been done all the same. */
const unknownOutcome = (failure: AdminFailure) =>
  failure.kind === 'network' || (failure.kind === 'server' && failure.status >= 500)

/** Whether the failure says that the draft was deleted. */
export const isDeleted = ({ kind }: AdminFailure) => kind === 'not_found' || kind === 'deleted'

/** Whether the site owner has it to decide on. An API from before reviews says nothing: no. */
export const isPending = (post: AdminPost | null) => post?.review?.state === 'pending'

/** Whether others get to see what the author agreed to: it has to be just that. */
const handsOver = (kind: ActionKind) => kind === 'publish' || kind === 'submit'

/**
 * Whether a submission arrived: it waits, or the site owner has decided on it since. `before` is
 * the post as the request was sent: a return from before that says nothing about it.
 */
function wasSubmitted(latest: AdminPost, before: AdminPost): boolean {
  if (isPending(latest)) return true
  const { review } = latest
  if (review) {
    const { review: earlier } = before
    return earlier?.state !== 'returned' || review.submittedAt !== earlier.submittedAt
  }
  // A writer's post becomes public, or changes for readers, only by an approval.
  const wanting = before.status !== 'published' || before.hasUnpublishedChanges
  return wanting && latest.status === 'published' && !latest.hasUnpublishedChanges
}

/** Whether the post is as the action leaves it; what it holds is for the caller to compare. */
function isDone(kind: ActionKind, latest: AdminPost, before: AdminPost): boolean {
  if (kind === 'submit') return wasSubmitted(latest, before)
  // Withdrawing makes no version: with a new one, the site owner has approved it.
  if (kind === 'withdraw') return !isPending(latest) && latest.version === before.version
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
  const tracks = OPTIONAL.map((name): Track => {
    // Of a post not created yet, they are known to be blank.
    const known = (post ?? BLANK)[name]
    return {
      name,
      known,
      sure: known !== undefined,
      mine: false,
      picked: false,
      open: false,
      sent: [],
    }
  })
  /** The version of the last answer. */
  let lineage = post?.version
  /** Whether the post is, or was, in review. Never for the site owner, whose posts are not. */
  let reviewed = Boolean(post?.review)
  /** The fields that answers came without; those got the known values. */
  const unreported = new WeakMap<AdminPost, OptionalField[]>()
  const unsaid = tracks.filter(({ sure }) => !sure).map(({ name }) => name)
  if (post && unsaid.length > 0) unreported.set(post, unsaid)
  /** An optional field turned out to be another than the author has set meanwhile. */
  let surprise: AdminPost | null = null
  /** Every creation that got no answer: a first version holding none of them is not this page's. */
  let attempts: PostInputFields[] = []
  /** Changed elsewhere, but what is there could not be read yet: read before writing anything. */
  let behind = false
  /** The action not known to be done, the post before it and what was agreed to (design D20). */
  let unconfirmed: { kind: ActionKind; before: AdminPost; seen: Agreed } | null = null
  /** The post as a submission without an answer was found to have arrived. */
  let submitted: AdminPost | null = null
  let action: ActionFailure | undefined
  let shown: SaveState['shown']
  let reasonShown: string | undefined
  let withheld: SaveState['withheld']
  /** The submission under way was sent, and it is not known what became of it. */
  let sentUnsure = false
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
  /**
   * The server said to wait: until then nothing is saved unless the author clicks, and then once
   * (design D9). `told` is what the save was refused with; an action has a notice of its own.
   */
  let limit: {
    until: number
    timer: ReturnType<typeof setTimeout>
    told: AdminFailure | undefined
  } | null = null

  /** Every write goes through here, so each one uses the version the one before it returned. */
  let queue: Promise<unknown> = Promise.resolve()
  let waiting: { byHand: boolean; done: Promise<boolean> } | null = null
  let writing: { fields: PostFields; done: Promise<boolean> } | null = null
  /** The network came back during the write, too late for that write. */
  let cameOnline = false

  const isUnchecked = ({ picked, sure }: Track) => picked && !sure
  /** Whether a write, or a choice, left open if an optional field is what the server has. */
  const isOpen = () => tracks.some((track) => track.open || isUnchecked(track))
  /** The inputs were replaced: nothing in them was set here. */
  const forgetMine = () => tracks.forEach((track) => (track.mine = track.picked = false))
  const trackOf = (field: OptionalField) => tracks.find(({ name }) => name === field)!

  /** By the clock too: timers stand still while the computer sleeps. */
  const held = () => limit !== null && Date.now() < limit.until

  const stopped = () =>
    gone || conflict !== undefined || (failure !== undefined && STOPS_AUTOSAVE.has(failure.kind))
  /**
   * Nothing is saved by itself. Waiting for the site owner, the post takes no save; but while an
   * action is not known to be done, it may not be waiting any more, which has to be read.
   */
  const resting = () => stopped() || (isPending(post) && !unconfirmed)

  // A post not created yet is compared with a blank one, so an empty one is never created.
  // A language chosen for it waits for something to go with (design D12).
  // Content on its way replaces what is stored, so going back to the latter is a change too.
  // In a conflict nothing counts as saved: what is here waits for the author's choice.
  const isDirty = () =>
    !retired &&
    (gone ||
      conflict !== undefined ||
      !stored ||
      isOpen() ||
      (post ? !same(fields, stored) : !isBlank(fields)) ||
      (writing !== null && !same(fields, writing.fields)))

  function read(): SaveState {
    const tags = trackOf('tags')
    const language = trackOf('language')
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
      reasonShown,
      withheld,
      deleting,
      gone,
      tagsUnknown: !tags.sure && !tags.mine,
      tagsUnchecked: !tags.sure && tags.mine,
      languageUnknown: !language.sure && !language.mine,
      languageUnchecked: !language.sure && language.mine,
      languageNeverSeen: !language.mine && language.known === undefined,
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

  function release() {
    clearTimeout(limit?.timer)
    limit = null
  }

  /** Waits as long as the server said, if that is why it refused. */
  function hold(refused: AdminFailure, told?: AdminFailure) {
    if (disposed || !mustWait(refused)) return
    clearTimers()
    release()
    // The server leaves out the part of a second.
    const wait = (refused.seconds + 1) * 1000
    const timer = setTimeout(() => {
      limit = null
      autosave()
    }, wait)
    limit = { until: Date.now() + wait, timer, told }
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
    lineage = answer.version
    reviewed ||= Boolean(answer.review)
    const missing: OptionalField[] = []
    let told = answer
    let surprised = false
    for (const track of tracks) {
      const { name, known } = track
      const value = answer[name]
      if (value !== undefined) {
        surprised = hear(track, value) || surprised
        continue
      }
      missing.push(name)
      if (!made.includes(answer.version)) track.sure = false
      told = known === undefined ? { ...told } : { ...told, [name]: known }
    }
    if (missing.length > 0) unreported.set(told, missing)
    if (surprised) surprise = told
    return told
  }

  /** Takes up a reported value; true when it is another than the author has set meanwhile. */
  function hear(track: Track, value: NonNullable<OptionalValue>): boolean {
    const { name, known, sure, mine, sent } = track
    let surprising = false
    if (!sure) {
      const told = { [name]: value }
      if (stored) stored = { ...stored, ...told }
      if (post) post = { ...post, ...told }
      if (!mine) {
        // Nothing was set here: the inputs take the server's.
        fields = { ...fields, ...told }
        if (unconfirmed) unconfirmed.before = { ...unconfirmed.before, ...told }
      } else {
        const seen = [BLANK[name], fields[name], known, ...sent]
        surprising = !seen.some((each) => each !== undefined && sameValue(name, each, value))
      }
      track.sure = true
      // What was set here is there already, unless a write under way may still change that.
      if (!track.open && sameValue(name, fields[name], value)) track.mine = track.picked = false
    }
    track.known = value
    return surprising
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
    submit: (postId, v) => heard(options.api.submit(postId, v), [v]),
    withdraw: (postId, v) => heard(options.api.withdraw(postId, v), [v]),
    remove: (postId, v) => options.api.remove(postId, v),
  }

  /**
   * Whether the post holds what was compared or sent. An optional field is not compared where the
   * answer came without it, or the other side says nothing about it.
   */
  const matches = (answer: AdminPost, other: Content) =>
    sameText(answer, other) &&
    OPTIONAL.every(
      (name) =>
        unreported.get(answer)?.includes(name) ||
        other[name] === undefined ||
        sameField(name, answer, other),
    )

  /** What the author saw, with the fields not known then as in `other`. */
  const seenWith = (seen: Agreed, other: PostFields): PostFields =>
    OPTIONAL.reduce(
      (typed, name) => (seen[`${name}Unknown`] ? { ...typed, [name]: other[name] } : typed),
      seen.fields,
    )

  /**
   * What the author agreed to, with what has since arrived of the fields not known then. To be
   * worked out when it is needed: an answer may bring one of them at any time.
   */
  const asSeen = (seen: Agreed) => seenWith(seen, fields)

  /** Whether the author has changed nothing since; a field not known then may have been set. */
  const isAsSeen = (seen: Agreed) =>
    same(fields, asSeen(seen)) && !tracks.some(({ name, mine }) => seen[`${name}Unknown`] && mine)

  function accept(answer: AdminPost) {
    post = answer
    stored = pick(answer)
    baseVersion = answer.version
    behind = false
    for (const track of tracks) {
      if (unreported.get(answer)?.includes(track.name)) continue
      track.open = false
      if (sameField(track.name, answer, fields)) track.mine = track.picked = false
    }
  }

  /**
   * Takes over an answer that says nothing about the inputs. Once the post was in review, they may
   * have been held back while it changed elsewhere: grown from an older version, they still are, so
   * that saving them finds the conflict.
   */
  function follow(answer: AdminPost) {
    const older = reviewed && baseVersion !== post?.version
    const grownFrom = baseVersion
    accept(answer)
    if (older) baseVersion = grownFrom
  }

  /**
   * The post was found waiting for the site owner. It takes no save, so there is nothing to choose
   * about yet: what is unsaved here stays, grown from the version it grew from.
   */
  function foundWaiting(latest: AdminPost) {
    // Also when the review was over before this page could read it.
    reviewed = true
    const moved = latest.version !== baseVersion
    const clean = stored !== null && !isOpen() && same(fields, stored)
    if (moved) {
      // Sent over an older version, they can no longer arrive.
      unanswered = null
      unconfirmed = null
      action = undefined
    }
    behind = false
    if (same(latest, fields)) accept(latest)
    else if (clean && !composing) {
      accept(latest)
      fields = pick(latest)
      forgetMine()
      refreshed = true
      shifted = true
    } else {
      post = latest
      // Not what the inputs grew from: going back to that is a change as well.
      if (!unanswered) stored = pick(latest)
    }
  }

  /** Reads the post after an answer about its review that this page did not expect. */
  async function reread(): Promise<AdminResult<AdminPost>> {
    const latest = await api.get(id)
    if (!latest.ok) behind = true
    else if (!recognise(latest.data)) foundWaiting(latest.data)
    return latest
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
    if (!stored || isOpen() || !same(fields, stored)) conflict = { theirs }
    // An input method at work must not have the text changed under it.
    else if (composing) behind = true
    else {
      accept(theirs)
      fields = pick(theirs)
      forgetMine()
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
    const { kind, before, seen } = unconfirmed
    const done = isDone(kind, latest, before)
    if (!matches(latest, before) && !(kind === 'discard' && done)) return null
    follow(latest)
    if (!done && kind === 'withdraw' && !isPending(latest)) {
      // Approved before the withdrawal arrived: there is nothing left to withdraw.
      unconfirmed = null
      action = undefined
      refreshed = true
    }
    if (!done) return { next: 'save' }
    if (kind === 'submit') submitted = post
    unconfirmed = null
    action = undefined
    announce(kind, latest, before.status)
    if (kind !== 'discard' || composing || !isAsSeen(seen)) return { next: 'save' }
    if (keeping) {
      shifted = true
      return { next: 'save' }
    }
    replaced = { typed: fields, by: latest }
    fields = pick(latest)
    forgetMine()
    // What came as a surprise went with the inputs.
    surprise = null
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
    if (isPending(latest.data)) {
      foundWaiting(latest.data)
      return { next: 'nothing', failure: { kind: 'under_review' } }
    }
    return { next: 'nothing', failure: clash(latest.data) }
  }

  /** Whether what is here may go on top of a post found created (design D4). */
  const isOwn = (found: AdminPost) =>
    found.version === 1 && attempts.some((attempt) => matches(found, attempt))

  /** Creates the post, or finds it created by an earlier attempt. */
  async function add(sent: PostFields): Promise<Step> {
    const end = (failure?: AdminFailure): Step => ({ next: 'nothing', failure })
    if (isBlank(sent)) {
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
      tracks.forEach((track) => (track.open = false))
      return end()
    }
    for (let renamed = false; ; renamed = true) {
      const body = toCreate(sent)
      const held = tracks.filter(({ name }) => body[name] !== undefined)
      held.forEach(({ name, sent }) => sent.push(body[name]))
      const result = await api.create(id, body)
      if (result.ok) {
        const answer: AdminPost = result.data
        const asSent = same(answer, sent)
        if (!matches(answer, sent) && !isOwn(answer)) return end(clash(answer))
        accept(answer)
        // Otherwise an earlier attempt got through; what is here now goes on top.
        return asSent && !isOpen() ? end() : { next: 'save' }
      }
      if (unknownOutcome(result.failure)) {
        stored = null
        attempts.push(sent)
        held.forEach((track) => (track.open = true))
      }
      if (result.failure.kind !== 'id_in_use' || renamed || disposed) return end(result.failure)
      const oldId = id
      id = newId()
      attempts = []
      onIdChange(oldId, id)
    }
  }

  /**
   * Whether an optional field has to go with a save: it is not what the server is known to have.
   * While that is unconfirmed, only a value set here counts.
   */
  const changes = (track: Track, sent: PostFields) =>
    (track.sure || track.mine) &&
    (track.open || isUnchecked(track) || !sameField(track.name, sent, stored ?? post!))

  /**
   * Saves over `version`. Optional fields not changed here are left out, so that a page cannot undo
   * a change made elsewhere.
   */
  async function send(version: number, sent: PostFields) {
    const base = stored ?? post!
    const changed = tracks.filter((track) => changes(track, sent))
    const kept = tracks.filter((track) => !changed.includes(track))
    const reported = kept.filter(({ sure }) => sure)
    const body = without(
      sent,
      kept.map(({ name }) => name),
    )
    changed.forEach((track) => track.sent.push(sent[track.name]))
    const result = await api.save(id, version, body)
    if (!result.ok && unknownOutcome(result.failure)) {
      changed.forEach((track) => (track.open = true))
    }
    // Left out, yet the answer holds another: it was changed elsewhere.
    const elsewhere =
      result.ok &&
      kept.some((track) =>
        reported.includes(track) ? !sameField(track.name, result.data, base) : surprise !== null,
      )
    // What the request held, or would have left as it is.
    const held = reported.reduce<PostInputFields>(
      (all, { name }) => ({ ...all, [name]: base[name] }),
      body,
    )
    return { result, elsewhere, held }
  }

  /** Sends exactly `sent`: by the second request the inputs may hold a half-composed word. */
  async function write(typed: PostFields): Promise<AdminFailure | undefined> {
    let sent = typed
    // Noted before any reading: what is set during one is in the inputs, not in `sent`.
    const unseen = tracks.filter(({ sure, mine }) => !sure && !mine)
    /** Once the server's values are known, `sent` has those where it said nothing about them. */
    const fillIn = () => {
      for (const { name, sure, known } of unseen) {
        if (sure && known !== undefined) sent = { ...sent, [name]: known }
      }
    }
    if (!post) {
      const added = await add(sent)
      if (added.next === 'nothing') return added.failure
    } else {
      const doubtful = unanswered !== null || behind || unconfirmed !== null
      const ready = await catchUp()
      if (ready.next === 'nothing') return ready.failure
      // Never over a value this page has not seen: read it, and wait if it is still not told.
      const unsafe = tracks.filter((track) => !track.sure && changes(track, sent))
      if (unsafe.length > 0) {
        const latest = await api.get(id)
        if (!latest.ok) return latest.failure
        if (unsafe.some(({ sure }) => !sure)) return { kind: 'server', status: 503 }
      }
      if (surprise) return clash(surprise)
      fillIn()
      if (stored && !isOpen() && same(stored, sent)) {
        unanswered = null
        return undefined
      }
      // Just read: the save would only be refused.
      if (doubtful && isPending(post)) return { kind: 'under_review' }
    }

    let { result, elsewhere, held } = await send(baseVersion!, sent)
    if (!result.ok && result.failure.kind === 'conflict' && (unanswered || unconfirmed)) {
      // It arrived late, after the reading above. Compared only this once more.
      const latest = await api.get(id)
      if (!latest.ok) return latest.failure
      const own = recognise(latest.data)
      // Its own action, but what is here grew from before a change made elsewhere.
      const older = reviewed && baseVersion !== latest.data.version
      if (!own || older) return clash(latest.data)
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
    } else if (failure.kind === 'under_review') {
      const latest = await reread()
      if (!latest.ok) return latest.failure
      // It was an earlier save without an answer that got through.
      if (stored && !isOpen() && same(stored, sent)) return undefined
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
    if ((resting() || paused || held()) && !byHand) return false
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
    // What is typed meanwhile sets no timer then.
    const rested = isPending(post)
    emit()
    failure = await write(fields)
    writing = null
    if (failure && isDeleted(failure)) vanish()
    if (failure) hold(failure, failure)
    const saved = !failure && post !== null
    if (saved && limit) {
      release()
      // Typed during this save, when nothing was scheduled yet.
      if (isDirty()) schedule()
    }
    // The action failed on who was asking or on the server, and neither is in the way any more.
    if (saved && action && !action.unsure && !OUTLAST_SAVES.has(action.failure.kind)) {
      action = undefined
    }
    // What was refused may be gone from the inputs by now.
    if (!isDirty() && !stopped()) failure = undefined
    // Decided on, as it turned out: what is still here can be saved now.
    if ((rested || failure?.kind === 'under_review') && !isPending(post) && isDirty()) schedule()
    emit()
    if (cameOnline) retryOnline()
    return saved
  }

  function request(byHand: boolean): Promise<boolean> {
    if (waiting) {
      waiting.byHand ||= byHand
      return waiting.done
    }
    // A choice made since then changes the fields only in name, if they held it as a stand-in.
    const newChoice = writing?.fields !== fields && tracks.some(isUnchecked)
    if (writing && !newChoice && same(writing.fields, fields)) return writing.done
    waiting = { byHand, done: enqueue(saveNow) }
    return waiting.done
  }

  const autosave = () => void request(false)

  function schedule() {
    if (resting() || held()) return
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
    hold(failure)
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

  function succeed(kind: ActionKind, latest: AdminPost, seen: Agreed) {
    failure = undefined
    action = undefined
    unconfirmed = null
    release()
    follow(latest)
    // A save without an answer may still arrive, unless the version has moved on.
    if (unanswered && latest.version !== unanswered.version) unanswered = null
    if (kind === 'discard' && !composing && isAsSeen(seen)) {
      fields = pick(latest)
      forgetMine()
      // What came as a surprise went with the inputs.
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
    if (!post) return false
    // Only what was sent can be done: a review the author did not know of may be another one's.
    if (kind === 'submit') {
      return post === submitted && seen.post !== post && same(post, asSeen(seen))
    }
    // Withdrawing makes no version.
    const moved = kind === 'withdraw' ? isPending(seen.post) : post.version !== seen.post?.version
    if (!moved) return false
    return isDone(kind, post, seen.post ?? post) && (kind !== 'publish' || same(post, asSeen(seen)))
  }

  /** The confirmation says something else for another status. */
  const sameStatus = (seen: Agreed) => (post?.status ?? 'draft') === (seen.post?.status ?? 'draft')

  /**
   * What the author has to see before the post is submitted. Shown counts from when they were
   * asked: an answer since then may have brought the reason, behind the dialog.
   */
  function obstacle(latest: AdminPost | null, seen: Agreed): SaveState['withheld'] {
    if (isPending(latest)) return 'waiting'
    const review = latest?.review
    return review && review.submittedAt !== seen.reasonShown ? 'returned' : undefined
  }

  /**
   * Reads what has happened elsewhere before the post is submitted: a submission takes the reason of
   * the last return with it, and the server takes a second one for the first (design D19). Null
   * when it can be sent.
   */
  async function lookFirst(known: AdminPost, seen: Agreed) {
    const latest = await api.get(id)
    // Nothing was sent, unless an earlier submission is still in doubt.
    if (!latest.ok) return giveUp('submit', latest.failure, unconfirmed !== null)
    const { data } = latest
    const own = matches(data, known)
    const moved = !own || data.version !== known.version
    if (!moved) post = data
    else if (own) follow(data)
    else if (isPending(data)) foundWaiting(data)
    else clash(data)
    if (moved) return askAgain('submit', data)
    return obstacle(data, seen) ? ({ ok: false, failure: conflictWith(data) } as const) : null
  }

  async function actNow(
    kind: ActionKind,
    saved: Promise<boolean> | null,
    seen: Agreed,
    /** Done whatever the inputs hold, which stays unsaved meanwhile. */
    apart: boolean,
  ): Promise<AdminResult<AdminPost>> {
    // That save was queued before this job, so waiting for it cannot hang.
    let ready = saved === null || (await saved)
    if (kind === 'unpublish' && failure?.kind === 'under_review' && isPending(post)) {
      // Found waiting only now. It can be taken offline at any time, so what is here waits.
      ready = apart = true
    }
    if (kind === 'submit' && !ready && isPending(post) && !same(post!, seen.post ?? BLANK)) {
      // Submitted elsewhere with something else in it, so what is here could not be saved.
      refreshed = true
    }
    if (!ready && !disposed && !gone && !conflict && mustWait(failure)) {
      // What was typed is saved later by itself, the action is not: the author has to be told.
      action = { kind, failure, unsure: false, fields }
    }
    if (!ready || disposed || gone || conflict || !post) return refusal()
    const doubtful = unconfirmed !== null
    const known = await catchUp()
    // That it waits for the site owner is no obstacle to what is done apart from the inputs.
    const waits = apart && known.next === 'nothing' && known.failure?.kind === 'under_review'
    if (known.next === 'nothing' && known.failure && !waits) {
      return giveUp(kind, known.failure, doubtful || unknownOutcome(known.failure))
    }
    // The inputs may have followed: what is typed during the request must go on from that.
    if (waits) emit()
    if (baseVersion !== post.version && !apart) {
      // Restored content grew from an older version; the author has not seen the newer one.
      clash(post)
      return askAgain(kind, post)
    }
    let before = post
    if (kind === 'withdraw' && !isPending(before) && before.version !== seen.post?.version) {
      return askAgain(kind, before)
    }
    const anyContent = kind === 'discard' || kind === 'withdraw'
    if ((!shifted || anyContent) && isDoneAlready(kind, seen)) {
      return succeed(kind, before, seen)
    }
    // Readers, or the site owner, get exactly what the author saw when agreeing.
    const differs = () =>
      shifted || !sameStatus(seen) || (handsOver(kind) && !same(before, asSeen(seen)))
    if (kind !== 'withdraw' && differs()) return askAgain(kind, before)
    if (kind === 'submit') {
      const halted = await lookFirst(before, seen)
      if (halted) return halted
      before = post
      // The answer may have told a field that was not known.
      if (differs()) return askAgain(kind, before)
    }

    let lost = false
    for (let again = false; ; again = true) {
      if (disposed) return giveUp(kind, { kind: 'network' }, lost)
      const result = await api[kind](id, post.version)
      if (result.ok) return succeed(kind, result.data, seen)
      const refused = result.failure
      if (unknownOutcome(refused)) {
        lost = true
        if (kind === 'submit') sentUnsure = true
        unconfirmed = { kind, before, seen }
      } else if (refused.kind === 'under_review' || refused.kind === 'not_under_review') {
        const latest = await reread()
        // The attempt without an answer did it.
        if (lost && kind === 'withdraw' && latest.ok && isDone(kind, latest.data, before)) {
          return succeed(kind, latest.data, seen)
        }
        return giveUp(kind, refused, false)
      } else if (refused.kind !== 'conflict') {
        // Refused for who is asking, or how often, which says nothing about the attempt that got no
        // answer.
        return giveUp(kind, refused, lost && (isIdentityFailure(refused) || mustWait(refused)))
      }

      const latest = await api.get(id)
      if (!latest.ok) {
        behind = true
        return giveUp(kind, latest.failure, lost || unknownOutcome(latest.failure))
      }
      const own =
        matches(latest.data, before) ||
        (unanswered !== null && matches(latest.data, unanswered.fields))
      // Refused for sure, a submission has no outcome: a decision read now is on another one.
      const counts = kind !== 'submit' || lost || isPending(latest.data)
      if (counts && isDone(kind, latest.data, before) && (own || kind === 'discard')) {
        return succeed(kind, latest.data, seen)
      }
      if (!own) {
        if (isPending(latest.data)) foundWaiting(latest.data)
        else clash(latest.data)
        return askAgain(kind, latest.data)
      }
      follow(latest.data)
      if (kind === 'withdraw' && !isPending(latest.data)) {
        // Approved before the withdrawal arrived: there is nothing left to withdraw.
        unconfirmed = null
        return askAgain(kind, latest.data)
      }
      // Changed elsewhere, if not in what it holds.
      if (!lost) return askAgain(kind, latest.data)
      if (again) return giveUp(kind, refused, true)
    }
  }

  async function perform(kind: ActionKind, seen: Agreed): Promise<AdminResult<AdminPost>> {
    withheld = undefined
    sentUnsure = false
    const result = await attempt(kind, seen)
    // However it was found out: by the save before, by reading, or by what was refused.
    if (kind === 'submit' && !result.ok && !gone) {
      const found = obstacle(conflict?.theirs ?? post, seen)
      withheld = found === 'returned' && sentUnsure ? 'overtaken' : found
      if (withheld) emit()
    }
    return result
  }

  async function attempt(kind: ActionKind, seen: Agreed): Promise<AdminResult<AdminPost>> {
    // Whatever the post holds by now, withdrawing it is what the author wants.
    if (post && !conflict && !gone && kind !== 'withdraw' && !isDoneAlready(kind, seen)) {
      const changed = !isAsSeen(seen)
      if (changed && kind !== 'discard' && replaced?.by === post && same(fields, post)) {
        // Thrown away by the earlier discard, but wanted again since.
        const wanted = seenWith(seen, replaced.typed)
        if (same(replaced.typed, wanted)) {
          // What the author had set is theirs again.
          for (const track of tracks) {
            const { name, sure } = track
            if (seen[`${name}Unknown`] || (sure && sameField(name, wanted, fields))) continue
            track.mine = true
            track.picked = !sure && name === 'language'
          }
          fields = wanted
        }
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
    const apart = kind === 'withdraw' || (kind === 'unpublish' && isPending(post))
    let saved: Promise<boolean> | null = null
    if (kind === 'discard') {
      clearTimers()
      holding = true
    } else if (!apart && (isDirty() || !post)) {
      saved = request(true)
    }
    const result = await enqueue(() => actNow(kind, saved, seen, apart))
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
      if (refused.kind === 'under_review') {
        await reread()
        return giveUp('remove', refused, false)
      }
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
    withheld = undefined
    // A changed status is for the server to refuse, with its own reason.
    if (post && !conflict && !gone && !isAsSeen(seen)) return askAgain('remove', post)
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
    if (disposed || !gone || isBlank(fields)) return false
    const sent = fields
    replacement ??= newId()
    // A new post: whatever the old one had, this one has nothing yet.
    for (const track of tracks) {
      track.known = BLANK[track.name]
      track.sure = true
    }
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
    release()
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
    release()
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
    edit(next, picked) {
      const language = trackOf('language')
      const choice =
        !language.sure &&
        ((picked === 'language' && !language.picked) || !sameField('language', next, fields))
      if (!choice && same(next, fields)) return
      for (const track of tracks) track.mine ||= !sameField(track.name, next, fields)
      if (choice) language.mine = language.picked = true
      fields = next
      shown = undefined
      refreshed = false
      paused = false
      if (conflict && same(fields, conflict.theirs)) settle(conflict.theirs)
      if (!isDirty() && !stopped()) failure = undefined
      // Something to save again, which still has to wait.
      else if (held() && !writing) failure ??= limit?.told
      // Restored content may have come with an older version; what is here now did not.
      if (post && !isDirty()) baseVersion = post.version
      schedule()
      emit()
    },
    reasonShown(submittedAt) {
      if (submittedAt === reasonShown) return
      reasonShown = submittedAt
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
      // Kept before there was an optional field, it says nothing about it: the one here stays.
      fields = pick(fillFrom(data, fields))
      for (const track of tracks) track.mine ||= data[track.name] !== undefined
      // Else it would be lost where the answer the page was opened with did not say.
      const language = trackOf('language')
      language.picked ||= data.language !== undefined && !language.sure
      baseVersion = data.baseVersion
      // Created after all, but this page did not send it (design D4); or kept with a value set
      // over an unseen one, as 0. Either way the author has to choose, unless both sides hold the
      // same.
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
      forgetMine()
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
