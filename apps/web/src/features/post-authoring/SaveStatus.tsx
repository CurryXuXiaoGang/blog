import { useEffect, useReducer } from 'react'
import type { AdminFailure } from '@/lib/admin-api'
import { formatDate, formatDateTime, formatTime } from '@/lib/dates'
import AuthNotice, { isIdentityFailure } from './AuthNotice'
import type { SaveState } from './saveController'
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
export default function SaveStatus({ state: { phase, post }, explained }: StatusProps) {
  useToday()
  const changed = post?.status === 'published' && post.hasUnpublishedChanges
  return (
    <p role="status" className={`${styles.status} ${phase === 'failed' ? styles.error : ''}`}>
      {phase === 'unsaved' && '尚未保存'}
      {phase === 'saving' && '保存中'}
      {phase === 'failed' && !explained && '保存失败'}
      {phase === 'saved' && post && (
        <span className={styles.live}>
          <span aria-hidden="true">✓ </span>
          {changed ? '修改已保存' : '已保存'} {savedTime(post.savedAt)}
        </span>
      )}
    </p>
  )
}

export const FIELD_LABELS: Record<string, string> = {
  title: '标题',
  summary: '摘要',
  slug: '地址',
  bodyMarkdown: '正文',
}

function reason(failure: AdminFailure, button: string, saving: boolean): string {
  switch (failure.kind) {
    case 'network':
      return `网络断开了。内容还在，联网后点“${button}”。`
    case 'validation':
      return `有内容不符合要求，改好后${saving ? '会再次保存' : `再点“${button}”`}。`
    case 'too_large':
      return `内容太多，存不下。删掉一些后点“${button}”。`
    case 'conflict':
      return '内容已在别处改过。请选“用本机内容覆盖”或“改用别处的版本”。'
    case 'not_draft':
      return '已经发布过，不能删除，只能下线。'
    case 'id_in_use':
      return `这篇文章的编号已被占用。内容还在，请再点一次“${button}”。`
    default:
      return `服务器出了问题。内容还在，请稍后点“${button}”。`
  }
}

export const BLANK_SAVE = '先写点内容再保存'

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
  /** What failed, unless it was saving. */
  what?: string
  button: string
  authUrl: string
  onRetry(): void
}

/** Why a save or an action failed and what to do next, shown by the button. */
export function SaveFailure({ id, failure, what, button, authUrl, onRetry }: FailureProps) {
  if (isIdentityFailure(failure)) {
    return (
      <div role="alert">
        <AuthNotice failure={failure} authUrl={authUrl} onRetry={onRetry} />
      </div>
    )
  }
  return (
    // A conflict is announced by its panel.
    <div
      id={id}
      role={failure.kind === 'conflict' ? undefined : 'alert'}
      className={styles.failure}
    >
      <p className={styles.text}>
        {what ?? '保存'}失败：{reason(failure, button, !what)}
      </p>
      {failure.kind === 'validation' && failure.errors.length > 0 && (
        <ul className={styles.reasons}>
          {failure.errors.map(({ field, message }) => (
            <li key={field}>
              {FIELD_LABELS[field] ?? field}：{message}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
