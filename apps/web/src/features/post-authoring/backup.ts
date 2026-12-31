/**
 * Unsaved content, kept in this browser so that a closed tab loses nothing (design D6). Only the
 * content: nothing about who wrote it, and no token. Every open page keeps its own copy, so that
 * no page writes over what another one has not saved (design D32).
 */
import type { AdminFailure, AdminResult, PostFields, PostInputFields } from '@/lib/admin-api'
import type { AdminMe } from '@/lib/api-client'
import { fillFrom, pick, same, type SaveState } from './saveController'

const SCOPE_KEY = 'cx-write:scope'
const WRITE_AFTER_MS = 1000

/**
 * `baseVersion` is the version the content grew from; null when the post was not created yet, 0 when
 * its tags or language were set without having seen the server's, so that restoring compares them.
 */
// `tags` and `language` are missing in what was kept before there were any.
export type Backup = PostInputFields & { baseVersion: number | null; changedAt: string }

/** The stored backup, or null when it is not one. Throws on what is not a JSON object. */
function parse(stored: string): Backup | null {
  const { title, summary, slug, bodyMarkdown, tags, language, baseVersion, changedAt } = JSON.parse(
    stored,
  ) as Partial<Backup>
  if (
    typeof title !== 'string' ||
    typeof summary !== 'string' ||
    typeof slug !== 'string' ||
    typeof bodyMarkdown !== 'string' ||
    (tags !== undefined &&
      !(Array.isArray(tags) && tags.every((tag) => typeof tag === 'string'))) ||
    typeof changedAt !== 'string' ||
    Number.isNaN(Date.parse(changedAt)) ||
    (baseVersion !== null && typeof baseVersion !== 'number')
  ) {
    return null
  }
  return {
    ...{ title, summary, slug, bodyMarkdown, baseVersion, changedAt },
    ...(tags && { tags }),
    // Not worth losing the text over: a language unknown here counts as not said.
    ...((language === 'zh' || language === 'en') && { language }),
  }
}

/** A stored backup: of which post, and under which random string of the page that wrote it. */
export type StoredBackup = { id: string; copy: string; data: Backup }

/** Null for the owner, whose keys are those from before there were other authors (design D9). */
type Scope = string | null

/*
 * Whose backups these are: undefined while the account is being asked about, and when this browser
 * was never told. Nothing is kept or listed then.
 */
let scope: Scope | undefined
/** True until the answer about the account is in. */
let pending = true
/** False unless this load was told: what is stored may else be another account's. */
let listable = false

/** To be called when a page that keeps backups loads: nothing said before counts for it. */
export function awaitBackupScope(): void {
  scope = undefined
  pending = true
  listable = false
}

export function setBackupScope(next: Scope): void {
  scope = next
  pending = false
  listable = true
}

const prefixOf = (of: Scope) => (of === null ? 'cx-write:backup:' : `cx-write:backup-${of}:`)

/** Whether the answer says this visitor may not write, which is more than not being able to tell. */
export const isRefusal = ({ kind }: AdminFailure) =>
  kind === 'login_required' ||
  kind === 'mfa_required' ||
  kind === 'not_author' ||
  kind === 'still_unauthenticated'

/** The account last told of; undefined when there is none. */
function remembered(): Scope | undefined {
  try {
    const stored = localStorage.getItem(SCOPE_KEY)
    return stored === null ? undefined : stored || null
  } catch {
    return undefined
  }
}

/** To be called with the answer about the account. */
export function applyScope(result: AdminResult<AdminMe>): void {
  if (result.ok) {
    setBackupScope(result.data.backupScope)
    try {
      localStorage.setItem(SCOPE_KEY, result.data.backupScope ?? '')
    } catch {
      // Then nothing can be kept either.
    }
    return
  }
  const { failure } = result
  // An API from before there were other authors: whoever it lets write is the owner.
  if (failure.kind === 'not_found' || (failure.kind === 'server' && failure.status === 404)) {
    setBackupScope(null)
    return
  }
  pending = false
  listable = false
  // What was last told says where to write, and nothing about who is looking now.
  scope = isRefusal(failure) ? undefined : remembered()
}

/** Answered, with nowhere to keep anything: refused, or unable to tell with no account remembered. */
export const isScopeUnknown = () => !pending && scope === undefined

const keyOf = ({ id, copy }: Omit<StoredBackup, 'data'>, of: Scope) =>
  `${prefixOf(of)}${id}:${copy}`

// A browser may refuse any use of localStorage, reading included; the page then does without.

function read(key: string): Backup | null {
  try {
    const stored = localStorage.getItem(key)
    return stored === null ? null : parse(stored)
  } catch {
    return null
  }
}

function writeAs(of: Scope | undefined, { data, ...where }: StoredBackup): boolean {
  const { tags, language, baseVersion, changedAt } = data
  if (of === undefined) return false
  try {
    // What is missing stays missing: JSON leaves out what is undefined.
    const kept = { ...pick(data), tags, language, baseVersion, changedAt }
    localStorage.setItem(keyOf(where, of), JSON.stringify(kept))
    return true
  } catch {
    return false
  }
}

function discardAs(of: Scope | undefined, { data, ...where }: StoredBackup): void {
  if (of === undefined) return
  const key = keyOf(where, of)
  const stored = read(key)
  if (!stored || stored.changedAt !== data.changedAt) return
  // Where one side lacks an optional field, it says nothing about it.
  if (!same(fillFrom(stored, data), fillFrom(data, stored))) return
  try {
    localStorage.removeItem(key)
  } catch {
    // Nothing could have been read either.
  }
}

/** False when the browser did not keep it. */
export const writeBackup = (backup: StoredBackup) => writeAs(scope, backup)

/** Removes a backup, unless its page has written something newer there since it was read. */
export const discardBackup = (backup: StoredBackup) => discardAs(scope, backup)

/** Every backup of this account in this browser, the last changed first. */
export function listBackups(): StoredBackup[] {
  if (!listable || scope === undefined) return []
  const prefix = prefixOf(scope)
  let keys: string[]
  try {
    keys = Object.keys(localStorage).filter((key) => key.startsWith(prefix))
  } catch {
    return []
  }
  return keys
    .flatMap((key) => {
      const [id, copy] = key.slice(prefix.length).split(':')
      const data = read(key)
      return id && copy && data ? [{ id, copy, data }] : []
    })
    .sort((a, b) => Date.parse(b.data.changedAt) - Date.parse(a.data.changedAt))
}

/** The backups of one post, the last changed first. */
export const backupsOf = (id: string) => listBackups().filter((each) => each.id === id)

type Options = {
  id: string
  read(): SaveState
  /** Told after each attempt to write whether the browser kept it. */
  onAvailable(available: boolean): void
}

export type BackupKeeper = {
  /** To be called whenever the state may have changed. */
  changed(): void
  /** Takes over a backup the author restored: it goes once this page has its own copy of it. */
  adopt(backup: StoredBackup): void
  /** The account was asked about again and is now known: a page that had none keeps under it. */
  rescope(): void
  /** The post got another id. */
  move(newId: string): void
  /** Writes what is not written yet, then stops. */
  close(): void
}

/** No version is 0: restored, such a copy is compared with the server before anything is saved. */
const versionOf = ({ tagsUnchecked, languageUnchecked, conflict, baseVersion }: SaveState) =>
  // A conflict over that very version is about what the page had not seen: it must come back.
  tagsUnchecked || languageUnchecked || conflict?.theirs.version === baseVersion ? 0 : baseVersion

/** Keeps this page's own backup of one open post in step with what is not saved. */
export function keepBackup({ id, read, onAvailable }: Options): BackupKeeper {
  const copy = crypto.randomUUID()
  let seen: PostFields = read().fields
  let changedAt = ''
  /** What this page last wrote. */
  let mine: StoredBackup | null = null
  let restored: StoredBackup | null = null
  let timer: ReturnType<typeof setTimeout> | undefined
  /** Whose this page's copies are, fixed once known: a later load may ask and be told otherwise. */
  let owner: { scope: Scope | undefined } | null = null
  const fixed = () => (owner ??= pending ? null : { scope })
  fixed()

  function write() {
    clearTimeout(timer)
    timer = undefined
    const state = read()
    const { dirty, fields, tagsUnknown, languageUnknown } = state
    // Until it is known whose this is, storage is left alone.
    const own = fixed()
    if (!dirty || !own) return
    // Unsaved without a change here: the post was deleted elsewhere.
    changedAt ||= new Date().toISOString()
    // What the page never knew is not to be restored over the server's.
    const tags = tagsUnknown ? undefined : fields.tags
    const language = languageUnknown ? undefined : fields.language
    const next = {
      id,
      copy,
      data: { ...pick(fields), tags, language, baseVersion: versionOf(state), changedAt },
    }
    const kept = writeAs(own.scope, next)
    if (kept) {
      // Only now that the content is here as well, or that the new id has it.
      if (restored) discardAs(own.scope, restored)
      if (mine && mine.id !== id) discardAs(own.scope, mine)
      restored = null
      mine = next
    }
    onAvailable(kept)
  }

  function changed() {
    const state = read()
    const { dirty, fields } = state
    if (!same(fields, seen)) {
      seen = fields
      changedAt = new Date().toISOString()
    }
    if (!dirty) {
      clearTimeout(timer)
      timer = undefined
      // There is nothing to remove before the account is known.
      const own = fixed()
      if (restored) discardAs(own?.scope, restored)
      if (mine) discardAs(own?.scope, mine)
      restored = mine = null
    } else if (mine && mine.data.baseVersion !== versionOf(state)) {
      // At once: with the version before its own save, the author would restore into a conflict.
      write()
    } else if (mine?.id !== id || !same(mine.data, fields)) {
      // Not put off by further typing, so that someone who never pauses is covered as well.
      timer ??= setTimeout(write, WRITE_AFTER_MS)
    }
  }

  /** Another tab discarded this page's copy, or everything. What is not saved here goes back. */
  const removed = ({ key, newValue }: StorageEvent) => {
    const own = fixed()?.scope
    const gone = mine && own !== undefined && key === keyOf(mine, own) && newValue === null
    if (key === null || gone) write()
  }

  // Going to the background; and coming back, as a sleeping page may not hear of a removal.
  document.addEventListener('visibilitychange', write)
  window.addEventListener('pagehide', write)
  window.addEventListener('storage', removed)

  return {
    changed,
    adopt(backup) {
      restored = backup
      seen = pick(fillFrom(backup.data, read().fields))
      changedAt = backup.data.changedAt
    },
    rescope() {
      if (owner && owner.scope === undefined) owner = null
      changed()
    },
    move(newId) {
      id = newId
      // Should the new one be refused, the old one stays: it is all there is.
      write()
    },
    close() {
      write()
      document.removeEventListener('visibilitychange', write)
      window.removeEventListener('pagehide', write)
      window.removeEventListener('storage', removed)
    },
  }
}
