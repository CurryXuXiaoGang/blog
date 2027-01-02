'use client'

import { useEffect, useReducer } from 'react'
import type { AdminFailure } from '@/lib/admin-api'
import { formatDate, formatDateTime, formatTime } from '@/lib/dates'
import AuthNotice, { isIdentityFailure } from './AuthNotice'
import type { WriteKey } from './messages'
import { fieldProblem, tooFastProblem } from './reasons'
import { isPending, type SaveState } from './saveController'
import { useWriteText, type Translate } from './useWriteText'
import styles from './write.module.css'

/** The time is enough for something saved today, in Asia/Shanghai like every date here. */
function savedTime(savedAt: string): string {
  const today = formatDate(savedAt) === formatDate(new Date().toISOString())
  return today ? formatTime(savedAt) : formatDateTime(savedAt)
}

const DAY = 24 * 60 * 60 * 1000
/** Asia/Shanghai is always eight hours ahead. */
const OFFSET = 8 * 60 * 60 * 1000

/** Renders again at midnight, when what was saved today no longer was. */
function useToday() {
  const [day, next] = useReducer((n: number) => n + 1, 0)
  useEffect(() => {
    const timer = setTimeout(next, DAY - ((Date.now() + OFFSET) % DAY))
    return () => clearTimeout(timer)
  }, [day])
}

type StatusProps = {
  state: SaveState
  /** The reason of a failure stands right beside it and begins with the same words. */
  explained?: boolean
}

/** Whether the inputs are saved, in words; screen readers hear it change. */
export default function SaveStatus({ state, explained }: StatusProps) {
  const { phase, post, dirty, conflict, gone } = state
  useToday()
  const t = useWriteText()
  const changed = post?.status === 'published' && post.hasUnpublishedChanges
  /** The server takes no save while the post waits for the site owner. */
  const heldBack = dirty && !gone && phase !== 'saving' && isPending(conflict?.theirs ?? post)
  return (
    <p
      role="status"
      className={`${styles.status} ${phase === 'failed' ? styles.error : ''}${heldBack ? ` ${styles.heldBack}` : ''}`}
    >
      {phase === 'unsaved' && t('notSaved')}
      {phase === 'saving' && t('saving')}
      {phase === 'failed' && !explained && t('notSavedFailed')}
      {phase === 'saved' && post && (
        <span className={styles.live}>
          <span aria-hidden="true">✓ </span>
          {t(changed ? 'changesSavedAt' : 'savedAt', { time: savedTime(post.savedAt) })}
        </span>
      )}
      {heldBack && (
        <>
          {' '}
          <span>{t('savedOnceWithdrawn')}</span>
        </>
      )}
    </p>
  )
}

export const FIELD_KEYS: Record<string, WriteKey> = {
  language: 'fieldLanguage',
  title: 'fieldTitle',
  summary: 'fieldSummary',
  tags: 'fieldTags',
  slug: 'fieldSlug',
  bodyMarkdown: 'fieldBody',
  name: 'fieldName',
  bio: 'fieldBio',
}

/** To the minute, and never one in which it is still too early. */
const minuteAfter = (time: number) =>
  formatDateTime(new Date(Math.ceil(time / 60_000) * 60_000).toISOString())

function reason(t: Translate, failure: AdminFailure, button: string, saving: boolean): string {
  switch (failure.kind) {
    case 'network':
      return t('whyNetwork', { button })
    case 'validation':
      return saving ? t('whyFieldsSaving') : t('whyFields', { button })
    case 'too_large':
      return t('whyTooLong', { button })
    case 'conflict':
      return t('whyConflict')
    case 'not_draft':
      return t('whyNotDraft')
    case 'id_in_use':
      return t('whyIdTaken', { button })
    case 'draft_limit':
      return t('draftLimit', { n: failure.limit })
    case 'daily_draft_limit':
      return t('dailyDraftLimit', { n: failure.limit })
    case 'too_fast': {
      const { key, values } = tooFastProblem(failure.seconds, saving)
      return t(key, values)
    }
    case 'pending_limit':
      return t('pendingLimit', { n: failure.limit })
    case 'submit_limit':
      return failure.until === undefined
        ? t('submitLimit', { n: failure.limit })
        : t('submitLimitUntil', { n: failure.limit, time: minuteAfter(failure.until) })
    case 'profile_limit':
      // The api always says how long; no wording was decided for a limit without a time.
      return failure.until === undefined
        ? t('whyServer', { button })
        : t('profileLimit', { n: failure.limit, time: minuteAfter(failure.until) })
    case 'owner_publishes':
      return t('ownerPublishes')
    case 'review_required':
      return t('reviewRequired')
    case 'nothing_to_review':
      return t('nothingToReview')
    case 'under_review':
      return t('underReview')
    case 'not_under_review':
      return t('notUnderReview')
    default:
      return t('whyServer', { button })
  }
}

/** Something the author has to know before going on, by the button. */
export const Notice = ({ children }: { children: string }) => (
  <div role="alert" className={styles.failure}>
    <p className={styles.text}>{children}</p>
  </div>
)

type FailureProps = {
  /** For what the reason keeps from being used. */
  id?: string | undefined
  failure: AdminFailure
  /** The sentence about what failed, unless it was saving. */
  what?: WriteKey
  button: string
  authUrl: string
  onRetry(): void
}

/** Why a save or an action failed and what to do next, shown by the button. */
export function SaveFailure({ id, failure, what, button, authUrl, onRetry }: FailureProps) {
  const t = useWriteText()
  if (isIdentityFailure(failure)) {
    return (
      <div role="alert">
        <AuthNotice failure={failure} authUrl={authUrl} onRetry={onRetry} />
      </div>
    )
  }
  const errors = failure.kind === 'validation' ? failure.errors : []
  const known = errors.filter((error) => FIELD_KEYS[error.field])
  // Refused for nothing the author can see, as by an API from before a field: not their text's fault.
  const unexplained = errors.length > 0 && known.length === 0
  const why = unexplained ? t('whyServer', { button }) : reason(t, failure, button, !what)
  return (
    // A conflict is announced by its panel.
    <div
      id={id}
      role={failure.kind === 'conflict' ? undefined : 'alert'}
      className={styles.failure}
    >
      <p className={styles.text}>{t(what ?? 'saveFailed', { reason: why })}</p>
      {known.length > 0 && (
        <ul className={styles.reasons}>
          {known.map((error) => {
            const { key, values } = fieldProblem(error)
            return (
              <li key={error.field}>
                {t('fieldReason', {
                  field: t(FIELD_KEYS[error.field]!),
                  reason: t(key, values),
                })}
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
