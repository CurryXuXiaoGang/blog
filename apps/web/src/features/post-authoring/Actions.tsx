import { useEffect, useId, useRef, useState, type MouseEvent, type ReactNode } from 'react'
import AuthNotice, { isIdentityFailure } from './AuthNotice'
import ConfirmDialog from './ConfirmDialog'
import {
  deleteConfirm,
  discardConfirm,
  publishConfirm,
  unpublishConfirm,
  type ConfirmText,
} from './confirmText'
import Dock from './Dock'
import {
  actionErrors,
  BLANK,
  same,
  type ActionFailure,
  type ActionKind,
  type SaveController,
  type SaveState,
} from './saveController'
import SaveStatus, { BLANK_SAVE, Notice, SaveFailure } from './SaveStatus'
import type { Heading } from './useHeading'
import { useWide } from './useWide'
import styles from './write.module.css'

type Props = {
  controller: SaveController
  state: SaveState
  /** Nothing may be changed before the author has chosen what to do with content found here. */
  blocked: boolean
  backupFailed: boolean
  authUrl: string
  /** The draft is gone from the server, as the author wanted. */
  onDeleted(): void
  /** Where the focus goes when the button it was on is gone. */
  heading: Heading
  /** Told while the author is asked about publishing, taking offline or discarding. */
  onConfirming?(open: boolean): void
  /** Comes right after the main button, where the buttons stand in a card. */
  children?: ReactNode
}

type Kind = ActionKind | 'remove'

/** What was asked, and what the author saw then: the answer counts for that only. */
type Question = { kind: Kind; text: ConfirmText; seen: SaveState }

const TONES = {
  publish: 'primary',
  unpublish: 'plain',
  discard: 'plain',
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
  const reasonId = useId()
  const conflictId = conflict ? `${reasonId}-conflict` : undefined
  /** Which of the two notices names the conflict: an earlier save may have failed otherwise. */
  const foundByAction = action?.failure.kind === 'conflict' && failure?.kind !== 'conflict'
  const wide = useWide()

  const status = post?.status ?? 'draft'
  const saveLabel = status === 'draft' ? '保存草稿' : '保存修改'
  const publishLabel = status === 'published' ? '更新' : '发布'
  const labels = {
    publish: publishLabel,
    unpublish: '下线',
    discard: '放弃修改',
    remove: '删除草稿',
  }
  const blank = !post && same(fields, BLANK)
  const unchanged = status !== 'draft' && !post?.hasUnpublishedChanges && !dirty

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
    const texts = {
      publish: () => publishConfirm(post, fields),
      unpublish: unpublishConfirm,
      discard: discardConfirm,
      remove: () => deleteConfirm(fields.title),
    }
    // Kept as asked: the answer may change the post before the dialog is gone.
    setQuestion({ kind, text: texts[kind](), seen: state })
    setOpen(true)
  }

  async function agree({ kind, seen }: Question) {
    setBusy(true)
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
  }

  /**
   * A button that opens a dialog. With nothing to change it cannot be used and says why, also to
   * screen readers. A disabled button cannot have the focus though, so the one that gets it back
   * from the dialog is only really disabled once the focus moves on.
   */
  const asking = (kind: Kind, reason?: string) => {
    const idle = reason !== undefined && unchanged
    return {
      type: 'button' as const,
      disabled: blocked || (idle && held !== kind),
      'aria-disabled': idle || undefined,
      'aria-describedby': conflictId ?? (idle ? reason : undefined),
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

  const notice = action && (
    <ActionNotice
      id={foundByAction || !failure ? conflictId : undefined}
      action={action}
      state={state}
      button={labels[action.kind]}
      authUrl={authUrl}
      onRetry={() => ask(action.kind)}
    />
  )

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
      {(wide ? action?.kind !== 'remove' : action?.kind === 'publish') && notice}
      {refreshed && <Notice>内容已在别处改过，请确认后再操作。</Notice>}
      {refusedBlank && blank && (refusedBlank === 'publish' || !dirty) && (
        <Notice>{refusedBlank === 'save' ? BLANK_SAVE : '先写点内容再发布'}</Notice>
      )}
    </>
  )
  const noBackup = backupFailed && (
    <p className={`${styles.hint} ${styles.changed}`}>本机备份不可用</p>
  )
  // Always there, so that screen readers notice when it says something.
  const result = (
    <div aria-live="polite" className={styles.result}>
      {shown && post?.publicSlug && (
        <>
          <p className={`${styles.text} ${styles.live}`}>
            {shown === 'published'
              ? '已发布，读者现在能看到。'
              : '已更新，读者现在看到的是新内容。'}
          </p>
          <a
            className={styles.textLink}
            href={`/posts/${post.publicSlug}/`}
            target="_blank"
            rel="noopener"
          >
            查看文章
          </a>
        </>
      )}
    </div>
  )
  const publishButton = (
    <button
      className={styles.primary}
      {...asking('publish', status === 'published' ? reasonId : undefined)}
    >
      {publishLabel}
    </button>
  )
  const saveButton = (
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
  const discardButton = status !== 'draft' && (
    <button className={styles.button} {...asking('discard', discardReasonId)}>
      放弃修改
    </button>
  )
  const unpublishButton = status === 'published' && (
    <button className={styles.button} {...asking('unpublish')}>
      下线
    </button>
  )
  const removeButton = post?.status === 'draft' && (
    <button className={`${styles.button} ${styles.danger}`} {...asking('remove')}>
      删除草稿
    </button>
  )

  return (
    <>
      {wide ? (
        <div className={`${styles.card} ${styles.actions}`}>
          {notices}
          {result}
          {publishButton}
          {props.children}
          {saveButton}
          {discardButton}
          {unpublishButton}
          {unchanged && <Reason id={reasonId} />}
          <div aria-live="polite">
            <p className={styles.hint}>
              {status === 'published'
                ? '自动保存和“保存修改”都不会让读者看到'
                : '停止打字几秒后会自动保存'}
            </p>
            {noBackup}
          </div>
          {action?.kind === 'remove' && notice}
          {removeButton}
        </div>
      ) : (
        <>
          {post && (
            <div className={styles.quiet}>
              {action && action.kind !== 'publish' && notice}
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
              {publishButton}
            </div>
          </Dock>
        </>
      )}
      {question && (
        <ConfirmDialog
          {...question.text}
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

const Reason = ({ id }: { id: string }) => (
  <p id={id} className={styles.hint}>
    没有未更新的修改
  </p>
)

type NoticeProps = {
  id: string | undefined
  action: ActionFailure
  state: SaveState
  button: string
  authUrl: string
  onRetry(): void
}

/** Why the action was not done, or that nobody knows whether it was. */
function ActionNotice({ id, action, state, button, authUrl, onRetry }: NoticeProps) {
  const { failure, unsure } = action
  if (unsure) {
    return (
      <>
        <Notice>
          {action.kind === 'remove' ? '没确认删掉，请重试。' : '没确认成功，请重试。'}
        </Notice>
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
      what={button}
      button={button}
      authUrl={authUrl}
      onRetry={onRetry}
    />
  )
}
