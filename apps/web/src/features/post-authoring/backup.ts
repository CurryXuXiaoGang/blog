/**
 * Unsaved content of a post, kept in this browser under the id of the post (design D6), so that a
 * closed tab loses nothing. Only the content: nothing about who wrote it, and no token.
 */
import type { PostFields } from '@/lib/admin-api'
import { pick, same, type SaveState } from './saveController'

const PREFIX = 'cx-write:backup:'
const WRITE_AFTER_MS = 1000

/** `baseVersion` is the version the content grew from; null when the post was not created yet. */
export type Backup = PostFields & { baseVersion: number | null; changedAt: string }

/** The stored backup, or null when it is not one. Throws on what is not a JSON object. */
function parse(stored: string): Backup | null {
  const { title, summary, slug, bodyMarkdown, baseVersion, changedAt } = JSON.parse(
    stored,
  ) as Partial<Backup>
  if (
    typeof title !== 'string' ||
    typeof summary !== 'string' ||
    typeof slug !== 'string' ||
    typeof bodyMarkdown !== 'string' ||
    typeof changedAt !== 'string' ||
    Number.isNaN(Date.parse(changedAt)) ||
    (baseVersion !== null && typeof baseVersion !== 'number')
  ) {
    return null
  }
  return { title, summary, slug, bodyMarkdown, baseVersion, changedAt }
}

// A browser may refuse any use of localStorage, reading included; the page then does without.

export function readBackup(id: string): Backup | null {
  try {
    const stored = localStorage.getItem(PREFIX + id)
    return stored === null ? null : parse(stored)
  } catch {
    return null
  }
}

/** False when the browser did not keep it. */
export function writeBackup(id: string, data: Backup): boolean {
  const { baseVersion, changedAt } = data
  try {
    localStorage.setItem(PREFIX + id, JSON.stringify({ ...pick(data), baseVersion, changedAt }))
    return true
  } catch {
    return false
  }
}

export function clearBackup(id: string): void {
  try {
    localStorage.removeItem(PREFIX + id)
  } catch {
    // Nothing could have been written either.
  }
}

/** Every backup in this browser, the last changed first. */
export function listBackups(): { id: string; data: Backup }[] {
  let ids: string[]
  try {
    ids = Object.keys(localStorage)
      .filter((key) => key.startsWith(PREFIX))
      .map((key) => key.slice(PREFIX.length))
  } catch {
    return []
  }
  return ids
    .flatMap((id) => {
      const data = readBackup(id)
      return data ? [{ id, data }] : []
    })
    .sort((a, b) => Date.parse(b.data.changedAt) - Date.parse(a.data.changedAt))
}

type Options = {
  id: string
  read(): SaveState
  /** Told after each attempt to write whether the browser kept it. */
  onAvailable(available: boolean): void
}

export type BackupKeeper = {
  /** To be called whenever the state may have changed. */
  changed(): void
  /** Takes over a backup the author restored, to be removed once its content is saved. */
  adopt(backup: Backup): void
  /** The post got another id. */
  move(newId: string): void
  /** Writes what is not written yet, then stops. */
  close(): void
}

/** Keeps the backup of one open post in step with what is not saved. */
export function keepBackup({ id, read, onAvailable }: Options): BackupKeeper {
  let seen: PostFields = read().fields
  let changedAt = ''
  /** What this page last wrote and under which id; another tab may have written over it since. */
  let mine: { id: string; data: Backup } | null = null
  let timer: ReturnType<typeof setTimeout> | undefined

  function write() {
    clearTimeout(timer)
    timer = undefined
    const { dirty, fields, baseVersion } = read()
    if (!dirty) return
    // With nothing new here, what another tab wrote since is the newer of the two.
    if (mine?.id === id && same(mine.data, fields) && readBackup(id) && !holdsMine()) return
    // Unsaved without a change here: the post was deleted elsewhere.
    changedAt ||= new Date().toISOString()
    const data = { ...pick(fields), baseVersion, changedAt }
    const kept = writeBackup(id, data)
    if (kept) {
      // Under an id given up since, now that the new one has it.
      if (mine && mine.id !== id) removeMine()
      mine = { id, data }
    }
    onAvailable(kept)
  }

  function holdsMine(): boolean {
    const stored = mine && readBackup(mine.id)
    return !!mine && !!stored && stored.changedAt === mine.data.changedAt && same(stored, mine.data)
  }

  function removeMine() {
    if (mine && holdsMine()) clearBackup(mine.id)
    mine = null
  }

  function changed() {
    const { dirty, fields, baseVersion } = read()
    if (!same(fields, seen)) {
      seen = fields
      changedAt = new Date().toISOString()
    }
    if (!dirty) {
      clearTimeout(timer)
      timer = undefined
      removeMine()
    } else if (mine && mine.data.baseVersion !== baseVersion) {
      // At once: with the version before its own save, the author would restore into a conflict.
      write()
    } else if (mine?.id !== id || !same(mine.data, fields)) {
      // Not put off by further typing, so that someone who never pauses is covered as well.
      timer ??= setTimeout(write, WRITE_AFTER_MS)
    }
  }

  const hidden = () => {
    if (document.visibilityState === 'hidden') write()
  }

  document.addEventListener('visibilitychange', hidden)
  window.addEventListener('pagehide', write)

  return {
    changed,
    adopt(backup) {
      mine = { id, data: backup }
      seen = pick(backup)
      changedAt = backup.changedAt
    },
    move(newId) {
      id = newId
      // Should the new one be refused, the old one stays: it is all there is.
      write()
    },
    close() {
      write()
      document.removeEventListener('visibilitychange', hidden)
      window.removeEventListener('pagehide', write)
    },
  }
}
