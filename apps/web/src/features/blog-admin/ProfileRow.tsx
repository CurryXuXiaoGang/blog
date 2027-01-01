'use client'

import { useId, useRef, useState, type ReactNode } from 'react'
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
import { stillWaits } from './readPending'
import ReasonDialog from './ReasonDialog'
import { useAdminText } from './useAdminText'
import { withAuthored } from './withAuthored'

type Action = 'approve' | 'return'

/** What became of a decision after which the list has to be read again. */
export type Outcome = 'profileApproved' | 'returned' | 'profileGone' | null

type Props = {
  profile: PendingProfile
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
export default function ProfileRow({ profile, api, authUrl, onDecided }: Props) {
  const { profileId, seen, current, proposed } = profile
  const t = useAdminText()
  const id = useId()
  const [asking, setAsking] = useState<Action | null>(null)
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<AdminFailure | null>(null)
  /** Set at once, before the buttons are disabled: a second click sends nothing. */
  const sending = useRef(false)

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
      // Stays as it is, sending nothing more, until the list that is read again replaces it.
      setAsking(null)
      onDecided(outcome)
      return
    }
    setFailure(answer.ok ? null : answer.failure)
    if (action === 'approve') setAsking(null)
    setBusy(false)
    sending.current = false
  }

  /** The value to be published, and under it the public one where the two differ. */
  function compared(label: AdminKey, now: string, next: string) {
    let before: ReactNode = null
    if (now !== next) {
      before = now ? withAuthored(t, 'nowPublic', { text: now }) : t('nowNothing')
    }
    return (
      <>
        <dt>{t(label)}</dt>
        <dd className={own.written}>
          {next ? <bdi>{next}</bdi> : t('notFilledIn')}
          {before && <span className={own.before}>{before}</span>}
        </dd>
      </>
    )
  }

  const identity = failure && isIdentityFailure(failure)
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
          {compared('penName', current.name, proposed.name)}
          {compared('bio', current.bio, proposed.bio)}
        </dl>
        {profile.mixedScripts && (
          <p className={`${styles.hint} ${styles.changed}`}>{t('mixedScripts')}</p>
        )}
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
          aria-describedby={id}
          onClick={() => ask('return')}
        >
          {t('giveBack')}
        </button>
        <button
          type="button"
          className={styles.button}
          aria-describedby={id}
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
