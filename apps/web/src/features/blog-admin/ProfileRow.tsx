'use client'

import { useEffect, useId, useRef, useState } from 'react'
import {
  AuthNotice,
  ConfirmDialog,
  isIdentityFailure,
  writeStyles as styles,
} from '@/features/post-authoring'
import type { AdminApi, AdminFailure } from '@/lib/admin-api'
import type { PendingProfile } from '@/lib/api-client'
import { formatDateTime } from '@/lib/dates'
import own from './blog-admin.module.css'
import { reasonProblem } from './failureKey'
import type { AdminKey } from './messages'
import ProfileField from './ProfileField'
import { nameNote } from './PublishedProfile'
import { stillWaits } from './readPending'
import ReasonDialog from './ReasonDialog'
import { useAdminText } from './useAdminText'

type Action = 'approve' | 'return'

/** What became of a decision after which the list has to be read again. */
export type Outcome = 'profileApproved' | 'returned' | 'profileGone' | null

type Props = {
  profile: PendingProfile
  /** The read of the list that holds it: another one for every time the list is read. */
  read: object
  api: AdminApi
  authUrl: string
  onDecided(outcome: Outcome): void
}

function failureKey(failure: AdminFailure, action: Action): AdminKey {
  if (failure.kind === 'profile_busy' || failure.kind === 'writer_leaving') return 'profileBusy'
  if (
    failure.kind === 'validation' &&
    failure.errors.some((error) => error.code === 'name_taken')
  ) {
    return 'nameTaken'
  }
  return action === 'approve' ? 'approveProfileFailed' : 'returnFailed'
}

const isUnsure = (failure: AdminFailure) => failure.kind === 'network' || failure.kind === 'server'

/** The pen name and bio that wait, beside the public ones, and the two decisions on them. */
export default function ProfileRow({ profile, read, api, authUrl, onDecided }: Props) {
  const { profileId, seen, current, proposed } = profile
  const t = useAdminText()
  const id = useId()
  const [asking, setAsking] = useState<Action | null>(null)
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<AdminFailure | null>(null)
  /** Set at once, before the buttons are disabled: a second click sends nothing. */
  const sending = useRef(false)
  /** The answer is in and the list is being read again. */
  const answered = useRef(false)

  // The list was read again and still holds this one: it can be decided on anew. Not while the
  // answer is still out, or the same decision could be sent twice.
  useEffect(() => {
    if (!answered.current) return
    answered.current = false
    sending.current = false
    setBusy(false)
  }, [read])

  function ask(action: Action) {
    if (sending.current) return
    setFailure(null)
    setAsking(action)
  }

  async function decide(action: Action, reason = '') {
    if (sending.current) return
    sending.current = true
    setBusy(true)
    setFailure(null)
    const answer =
      action === 'approve'
        ? await api.approveProfile(profileId, seen)
        : await api.returnProfile(profileId, seen, reason)
    let outcome: Outcome | undefined
    if (answer.ok) outcome = action === 'approve' ? 'profileApproved' : 'returned'
    else if (answer.failure.kind === 'review_gone') outcome = 'profileGone'
    else if (isUnsure(answer.failure)) {
      // Without an answer, ask whether it still waits before saying it was not done.
      const still = await stillWaits(api, profileId, seen)
      // Not even that can be told: say nothing of it, and let the list say it cannot be read.
      if (still !== true) outcome = still === false ? 'profileGone' : null
    }
    if (outcome !== undefined) {
      // Sends nothing more until the list is read again: then this goes, or can be clicked anew.
      answered.current = true
      setAsking(null)
      onDecided(outcome)
      return
    }
    setFailure(answer.ok ? null : answer.failure)
    if (action === 'approve') setAsking(null)
    setBusy(false)
    sending.current = false
  }

  const identity = failure && isIdentityFailure(failure)
  const note = nameNote(profile)
  const notice = (newTab: boolean) =>
    failure && (
      <AuthNotice
        failure={failure}
        authUrl={authUrl}
        onRetry={() => setFailure(null)}
        newTab={newTab}
      />
    )

  return (
    <li className={styles.row}>
      <div className={`${styles.rowText} ${own.profile}`}>
        <p className={styles.meta}>
          <span className={`${styles.badge} ${styles.changed}`} id={id}>
            {t('profileChanges')}
          </span>
          <span>{t('submittedAt', { time: formatDateTime(profile.proposedAt) })}</span>
        </p>
        <dl className={own.details}>
          <ProfileField
            label="penName"
            next={proposed.name}
            now={current.name}
            nowId={`${id}-now`}
          />
          <ProfileField label="bio" next={proposed.bio} now={current.bio} />
        </dl>
        {note && <p className={styles.tip}>{t(note)}</p>}
        {failure && identity && asking !== 'return' && notice(false)}
        {failure && !identity && asking !== 'return' && (
          <p role="alert" className={`${styles.text} ${styles.failure}`}>
            {t(failureKey(failure, 'approve'))}
          </p>
        )}
      </div>
      <div className={styles.choices}>
        <button
          type="button"
          className={styles.button}
          aria-describedby={`${id} ${id}-now`}
          onClick={() => ask('return')}
        >
          {t('giveBack')}
        </button>
        <button
          type="button"
          className={styles.button}
          aria-describedby={`${id} ${id}-now`}
          onClick={() => ask('approve')}
        >
          {t('approveOnly')}
        </button>
      </div>
      {asking === 'approve' && (
        <ConfirmDialog
          open
          title={t('approveProfileTitle')}
          lines={[t(proposed.name === current.name ? 'approveBio' : 'approveNameAndBio')]}
          confirm={t('approveOnly')}
          cancel={t('cancel')}
          busy={busy}
          onConfirm={() => void decide('approve')}
          onCancel={() => setAsking(null)}
        />
      )}
      {asking === 'return' && (
        <ReasonDialog
          title={t('returnProfileTitle')}
          lines={[t('returnProfileExplained')]}
          confirm={t('giveBack')}
          busy={busy}
          failed={
            identity ? (
              notice(true)
            ) : failure && !reasonProblem(failure) ? (
              <p className={`${styles.text} ${styles.failure}`}>
                {t(failureKey(failure, 'return'))}
              </p>
            ) : null
          }
          rejected={failure ? reasonProblem(failure) : null}
          onConfirm={(reason) => void decide('return', reason)}
          onCancel={() => {
            setAsking(null)
            setFailure(null)
          }}
        />
      )}
    </li>
  )
}
