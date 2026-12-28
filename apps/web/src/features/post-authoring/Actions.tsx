import { useId, useState, type ReactNode } from 'react'
import AuthNotice, { isIdentityFailure } from './AuthNotice'
import ConfirmDialog from './ConfirmDialog'
import {
  deleteConfirm,
  discardConfirm,
  publishConfirm,
  unpublishConfirm,
  type ConfirmText,
} from './confirmText'
import {
  actionErrors,
  BLANK,
  same,
  type ActionFailure,
  type ActionKind,
  type SaveController,
  type SaveState,
} from './saveController'
import { SaveFailure } from './SaveStatus'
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
  /** Comes right after the main button. */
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
  const { controller, state, backupFailed, authUrl, onDeleted } = props
  const { post, fields, dirty, failure, refreshed, action, gone } = state
  const blocked = props.blocked || gone
  const [question, setQuestion] = useState<Question | null>(null)
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [refusedBlank, setRefusedBlank] = useState(false)
  const reasonId = useId()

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
  const save = () => void controller.flush()

  function ask(kind: Kind) {
    if (blank) {
      setRefusedBlank(true)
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
  }

  /** Says why it cannot be used, also to screen readers. */
  const needsChanges = {
    disabled: blocked || unchanged,
    'aria-describedby': unchanged ? reasonId : undefined,
  }

  const notice = action && (
    <ActionNotice
      action={action}
      state={state}
      button={labels[action.kind]}
      authUrl={authUrl}
      onRetry={() => ask(action.kind)}
    />
  )

  return (
    <div className={`${styles.card} ${styles.actions}`}>
      {failure && !gone && (
        <SaveFailure failure={failure} button={saveLabel} authUrl={authUrl} onRetry={save} />
      )}
      {action?.kind !== 'remove' && notice}
      {refreshed && <Notice>内容已在别处改过，请确认后再操作。</Notice>}
      {refusedBlank && blank && <Notice>先写点内容再发布</Notice>}
      <button
        type="button"
        className={styles.primary}
        {...(status === 'published' ? needsChanges : { disabled: blocked })}
        onClick={() => ask('publish')}
      >
        {publishLabel}
      </button>
      {props.children}
      <button type="button" className={styles.button} disabled={blocked} onClick={save}>
        {saveLabel}
      </button>
      {status !== 'draft' && (
        <button
          type="button"
          className={styles.button}
          {...needsChanges}
          onClick={() => ask('discard')}
        >
          放弃修改
        </button>
      )}
      {status === 'published' && (
        <button
          type="button"
          className={styles.button}
          disabled={blocked}
          onClick={() => ask('unpublish')}
        >
          下线
        </button>
      )}
      {unchanged && (
        <p id={reasonId} className={styles.hint}>
          没有未更新的修改
        </p>
      )}
      <div aria-live="polite">
        <p className={styles.hint}>
          {status === 'published'
            ? '自动保存和“保存修改”都不会让读者看到'
            : '停止打字几秒后会自动保存'}
        </p>
        {backupFailed && <p className={`${styles.hint} ${styles.changed}`}>本机备份不可用</p>}
      </div>
      {action?.kind === 'remove' && notice}
      {post?.status === 'draft' && (
        <button
          type="button"
          className={`${styles.button} ${styles.danger}`}
          disabled={blocked}
          onClick={() => ask('remove')}
        >
          删除草稿
        </button>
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
    </div>
  )
}

const Notice = ({ children }: { children: string }) => (
  <div role="alert" className={styles.failure}>
    <p className={styles.text}>{children}</p>
  </div>
)

type NoticeProps = {
  action: ActionFailure
  state: SaveState
  button: string
  authUrl: string
  onRetry(): void
}

/** Why the action was not done, or that nobody knows whether it was. */
function ActionNotice({ action, state, button, authUrl, onRetry }: NoticeProps) {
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
      failure={failure.kind === 'validation' ? { ...failure, errors } : failure}
      what={button}
      button={button}
      authUrl={authUrl}
      onRetry={onRetry}
    />
  )
}
