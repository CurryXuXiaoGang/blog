'use client'

import {
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type MouseEvent,
  type ReactNode,
} from 'react'
import AuthNotice, { isIdentityFailure } from './AuthNotice'
import ConfirmDialog from './ConfirmDialog'
import {
  deleteConfirm,
  discardConfirm,
  publishConfirm,
  submitConfirm,
  unpublishConfirm,
  withdrawConfirm,
} from './confirmText'
import Dock from './Dock'
import { IsOwner } from './isOwner'
import type { WriteKey } from './messages'
import { reviewOutcome } from './reviewOutcome'
import {
  actionErrors,
  isBlank,
  isPending,
  mustWait,
  type ActionFailure,
  type ActionKind,
  type SaveController,
  type SaveState,
} from './saveController'
import SaveStatus, { Notice, SaveFailure } from './SaveStatus'
import type { Heading } from './useHeading'
import { useWide } from './useWide'
import { useWriteText } from './useWriteText'
import styles from './write.module.css'

type Props = {
  controller: SaveController
  state: SaveState
  /** Nothing may be changed before the author has chosen what to do with content found here. */
  blocked: boolean
  /** A tag is typed and would be added: 「更新」 can be pressed, which adds it first. */
  tagPending?: boolean
  /** The name the post will show, where it is known to show one. */
  penName?: string | undefined
  backupFailed: boolean
  authUrl: string
  /** The draft is gone from the server, as the author wanted. */
  onDeleted(): void
  /** Where the focus goes when the button it was on is gone. */
  heading: Heading
  /** Told while the author is asked about publishing, taking offline or discarding. */
  onConfirming?(open: boolean): void
  /** What was agreed to is over, done or not, and the dialog is closing. */
  onActed?(): void
  /** Comes right after the main button, where the buttons stand in a card. */
  children?: ReactNode
}

type Kind = ActionKind | 'remove'

/**
 * What was asked, and what the author saw then: the answer counts for that only. Worded from it on
 * every render, so that an open dialog follows the language.
 */
type Question = { kind: Kind; seen: SaveState }

const TONES = {
  publish: 'primary',
  unpublish: 'plain',
  discard: 'plain',
  submit: 'primary',
  withdraw: 'plain',
  remove: 'danger',
} as const

/** What can be done with the post in its present status, and why the last attempt failed. */
export default function Actions(props: Props) {
  const { controller, state, backupFailed, authUrl, onDeleted, heading } = props
  const { post, fields, dirty, failure, conflict, refreshed, action, shown, gone } = state
  /** In a conflict the author has to choose first; the reason by the buttons says so. */
  const blocked = props.blocked || gone || conflict !== undefined
  const [question, setQuestion] = useState<Question | null>(null)
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  /** What was clicked with nothing written yet. */
  const [refusedBlank, setRefusedBlank] = useState<'publish' | 'save' | null>(null)
  /** The button that opened the dialog and gets the focus back when it closes. */
  const [held, setHeld] = useState<Kind | null>(null)
  /** A submission or withdrawal that was agreed to, until the post shows what became of it. */
  const [awaited, setAwaited] = useState<Question | null>(null)
  /** What became of it, until the author goes on writing. */
  const [told, setTold] = useState<{ what: WriteKey; fields: SaveState['fields'] } | null>(null)
  const isOwner = useContext(IsOwner)
  const reasonId = useId()
  const t = useWriteText()
  const conflictId = conflict ? `${reasonId}-conflict` : undefined
  /** Which of the two notices names the conflict: an earlier save may have failed otherwise. */
  const foundByAction = action?.failure.kind === 'conflict' && failure?.kind !== 'conflict'
  const wide = useWide()

  const status = post?.status ?? 'draft'
  const saveLabel = t(status === 'draft' ? 'saveDraft' : 'saveChanges')
  const publishLabel = t(status === 'published' ? 'update' : 'publish')
  const labels = {
    publish: publishLabel,
    unpublish: t('unpublish'),
    discard: t('discardChanges'),
    submit: t('submitForReview'),
    withdraw: t('withdraw'),
    remove: t('deleteDraft'),
  }
  const failed: Record<Kind, WriteKey> = {
    publish: status === 'published' ? 'updateFailed' : 'publishFailed',
    unpublish: 'unpublishFailed',
    discard: 'discardFailed',
    submit: 'submitFailed',
    withdraw: 'withdrawFailed',
    remove: 'deleteFailed',
  }
  const blank = !post && isBlank(fields)
  /** The site owner has it to decide on: it takes no change before it is withdrawn. */
  const pending = isPending(post)
  const unchanged = status !== 'draft' && !post?.hasUnpublishedChanges && !dirty && !pending

  /** What leads to readers: the site owner publishes, other writers submit for review. */
  const forward = isOwner ? 'publish' : 'submit'

  // While rendering, so that no one sees the page between the two. Not known to be done, it may
  // turn out only later, when the page is online again.
  if (awaited && !busy && !state.unconfirmed) {
    const { kind, seen } = awaited
    const what = kind === 'submit' || kind === 'withdraw' ? reviewOutcome(kind, seen, state) : null
    setAwaited(null)
    setTold(what && { what, fields })
  }
  const outcome =
    told && told.fields === fields && pending === (told.what === 'submittedNow') ? told.what : null
  /** Said in a sentence of its own; the general ones about the same thing would only confuse. */
  const decidedFirst = (outcome === 'approvedFirst' || outcome === 'returnedNow') && !conflict

  const confirming = open && question?.kind !== 'remove'
  const { onConfirming } = props
  useEffect(() => onConfirming?.(confirming), [confirming, onConfirming])

  /** The author clicked save: a conflict it finds takes the button, and the focus, with it. */
  const clickedSave = useRef(false)
  useEffect(() => {
    if (!conflict || !clickedSave.current) return
    clickedSave.current = false
    heading.rescue()
  }, [conflict, heading])

  function save() {
    clickedSave.current = true
    if (blank) setRefusedBlank('save')
    // Also emptied after a creation without an answer: there may be a post to empty.
    if (!blank || dirty) void controller.flush()
  }

  function ask(kind: Kind) {
    if (blank) {
      setRefusedBlank('publish')
      return
    }
    // Kept as it is now: the answer may change the post before the dialog is gone.
    setQuestion({ kind, seen: state })
    setOpen(true)
  }

  function wording({ kind, seen }: Question) {
    if (kind === 'publish') return publishConfirm(seen.post, seen.fields, t, seen.languageUnknown)
    if (kind === 'submit') {
      return submitConfirm(seen.post, seen.fields, t, seen.languageUnknown, props.penName)
    }
    if (kind === 'withdraw') return withdrawConfirm(t)
    if (kind === 'unpublish') return unpublishConfirm(t, seen.post)
    if (kind === 'discard') return discardConfirm(t, seen.post)
    return deleteConfirm(seen.fields.title, t)
  }

  async function agree({ kind, seen }: Question) {
    setBusy(true)
    setTold(null)
    setAwaited({ kind, seen })
    if (kind === 'remove') {
      const { ok } = await controller.remove(seen)
      // The dialog stays until the page is left, so that nothing more is typed.
      if (ok) return onDeleted()
    } else {
      await controller.act(kind, seen)
    }
    setBusy(false)
    setOpen(false)
    heading.rescue()
    props.onActed?.()
  }

  /**
   * A button that opens a dialog. With nothing to change it cannot be used and says why, also to
   * screen readers. A disabled button cannot have the focus though, so the one that gets it back
   * from the dialog is only really disabled once the focus moves on.
   */
  const asking = (kind: Kind, reason?: string) => {
    const idle = reason !== undefined && unchanged
    // By the time the click arrives the tag is added; if it is not, the button stays idle.
    const off = idle && !(kind === forward && props.tagPending)
    return {
      type: 'button' as const,
      disabled: blocked || (off && held !== kind),
      'aria-disabled': off || undefined,
      'aria-describedby': conflictId ?? (off ? reason : undefined),
      onClick(event: MouseEvent<HTMLButtonElement>) {
        if (idle) return
        setHeld(document.activeElement === event.currentTarget ? kind : null)
        ask(kind)
      },
      onBlur() {
        // Not when the dialog takes the focus: that one comes back.
        if (!open) setHeld(null)
      },
    }
  }
  const discardReasonId = wide ? reasonId : `${reasonId}-discard`

  const notice = action && !decidedFirst && (
    <ActionNotice
      id={foundByAction || !failure ? conflictId : undefined}
      action={action}
      state={state}
      what={failed[action.kind]}
      button={labels[action.kind]}
      authUrl={authUrl}
      onRetry={() => ask(action.kind)}
    />
  )

  /** Of the buttons in the bar at the bottom of a narrow screen. */
  const isDocked = action && ['publish', 'submit', 'withdraw'].includes(action.kind)
  const notices = (
    <>
      {failure && !gone && (
        <SaveFailure
          id={foundByAction ? undefined : conflictId}
          failure={failure}
          button={saveLabel}
          authUrl={authUrl}
          onRetry={() => {
            heading.focus()
            save()
          }}
        />
      )}
      {(wide ? action?.kind !== 'remove' : isDocked) && notice}
      {refreshed && !decidedFirst && <Notice>{t('changedElsewhere')}</Notice>}
      {refusedBlank && blank && (refusedBlank === 'publish' || !dirty) && (
        <Notice>
          {t(refusedBlank === 'save' ? 'writeBeforeSaving' : 'writeBeforePublishing')}
        </Notice>
      )}
    </>
  )
  const noBackup = backupFailed && (
    <p className={`${styles.hint} ${styles.changed}`}>{t('noBackup')}</p>
  )
  // Always there, so that screen readers notice when it says something.
  const result = (
    <div aria-live="polite" className={styles.result}>
      {outcome && <p className={styles.text}>{t(outcome)}</p>}
      {shown && post?.publicSlug && (
        <p className={`${styles.text} ${styles.live}`}>
          {t(shown === 'published' ? 'publishedNow' : 'updatedNow')}
        </p>
      )}
      {(shown || outcome === 'approvedFirst' || outcome === 'approvedNow') && post?.publicSlug && (
        <a
          className={styles.textLink}
          href={`/posts/${post.publicSlug}/`}
          target="_blank"
          rel="noopener"
        >
          {t('viewPost')}
        </a>
      )}
    </div>
  )
  // Keyed: the one that takes another's place must not take over its focus as well.
  const mainButton = pending ? (
    <button key="withdraw" className={styles.button} {...asking('withdraw')}>
      {t('withdraw')}
    </button>
  ) : (
    <button
      key={forward}
      className={styles.primary}
      {...asking(forward, status === 'published' ? reasonId : undefined)}
    >
      {labels[forward]}
    </button>
  )
  const saveButton = !pending && (
    <button
      type="button"
      className={styles.button}
      disabled={blocked}
      aria-describedby={conflictId}
      onClick={save}
    >
      {saveLabel}
    </button>
  )
  const discardButton = status !== 'draft' && !pending && (
    <button className={styles.button} {...asking('discard', discardReasonId)}>
      {t('discardChanges')}
    </button>
  )
  const unpublishButton = status === 'published' && (
    <button className={styles.button} {...asking('unpublish')}>
      {t('unpublish')}
    </button>
  )
  const removeButton = post?.status === 'draft' && !pending && (
    <button className={`${styles.button} ${styles.danger}`} {...asking('remove')}>
      {t('deleteDraft')}
    </button>
  )

  return (
    <>
      {wide ? (
        <div className={`${styles.card} ${styles.actions}`}>
          {notices}
          {result}
          {mainButton}
          {props.children}
          {saveButton}
          {discardButton}
          {unpublishButton}
          {unchanged && <Reason id={reasonId} />}
          <div aria-live="polite">
            {status === 'published'
              ? !pending && <p className={styles.hint}>{t('autosaveHidden')}</p>
              : // Not so while the server has the page wait; the notice says until when.
                !pending &&
                !mustWait(failure) &&
                !mustWait(action?.failure) && <p className={styles.hint}>{t('autosaves')}</p>}
            {noBackup}
          </div>
          {action?.kind === 'remove' && notice}
          {removeButton}
        </div>
      ) : (
        <>
          {post && (!pending || status === 'published' || (action && !isDocked)) && (
            <div className={styles.quiet}>
              {action && !isDocked && notice}
              <div className={styles.choices}>
                {discardButton}
                {unpublishButton}
                {removeButton}
              </div>
              {unchanged && <Reason id={discardReasonId} />}
            </div>
          )}
          <Dock>
            <div className={styles.dockNotices}>{notices}</div>
            {result}
            <div className={styles.dockLine}>
              <SaveStatus state={state} explained={!!failure && !gone} />
              {unchanged && status === 'published' && <Reason id={reasonId} />}
              <div aria-live="polite">{noBackup}</div>
            </div>
            <div className={styles.dockButtons}>
              {saveButton}
              {mainButton}
            </div>
          </Dock>
        </>
      )}
      {question && (
        <ConfirmDialog
          {...wording(question)}
          authored={question.kind === 'remove' ? question.seen.fields.title.trim() : undefined}
          language={question.seen.fields.language}
          open={open}
          busy={busy}
          tone={TONES[question.kind]}
          onConfirm={() => void agree(question)}
          onCancel={() => setOpen(false)}
        />
      )}
    </>
  )
}

function Reason({ id }: { id: string }) {
  const t = useWriteText()
  return (
    <p id={id} className={styles.hint}>
      {t('nothingToUpdate')}
    </p>
  )
}

type NoticeProps = {
  id: string | undefined
  action: ActionFailure
  state: SaveState
  what: WriteKey
  button: string
  authUrl: string
  onRetry(): void
}

/** Why the action was not done, or that nobody knows whether it was. */
function ActionNotice({ id, action, state, what, button, authUrl, onRetry }: NoticeProps) {
  const t = useWriteText()
  const { failure, unsure } = action
  if (unsure) {
    return (
      <>
        <Notice>{t(action.kind === 'remove' ? 'unsureDeleted' : 'unsureDone')}</Notice>
        {isIdentityFailure(failure) && (
          <AuthNotice failure={failure} authUrl={authUrl} onRetry={onRetry} />
        )}
      </>
    )
  }
  const errors = actionErrors(state)
  if (failure.kind === 'validation' && failure.errors.length > 0 && errors.length === 0) return null
  return (
    <SaveFailure
      id={id}
      failure={failure.kind === 'validation' ? { ...failure, errors } : failure}
      what={what}
      button={button}
      authUrl={authUrl}
      onRetry={onRetry}
    />
  )
}
