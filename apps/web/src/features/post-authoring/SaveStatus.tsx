import type { AdminFailure } from '@/lib/admin-api'
import { formatTime } from '@/lib/dates'
import AuthNotice, { isIdentityFailure } from './AuthNotice'
import type { SaveState } from './saveController'
import styles from './write.module.css'

/** Whether the inputs are saved, in words; screen readers hear it change. */
export default function SaveStatus({ state: { phase, post } }: { state: SaveState }) {
  const changed = post?.status === 'published' && post.hasUnpublishedChanges
  return (
    <p role="status" className={`${styles.status} ${phase === 'failed' ? styles.error : ''}`}>
      {phase === 'unsaved' && '尚未保存'}
      {phase === 'saving' && '保存中'}
      {phase === 'failed' && '保存失败'}
      {phase === 'saved' && post && (
        <span className={styles.live}>
          <span aria-hidden="true">✓ </span>
          {changed ? '修改已保存' : '已保存'} {formatTime(post.savedAt)}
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

function reason(failure: AdminFailure, saveLabel: string): string {
  switch (failure.kind) {
    case 'network':
      return `网络断开了。内容还在，联网后点“${saveLabel}”。`
    case 'validation':
      return '有内容不符合要求，改好后会再次保存。'
    case 'too_large':
      return `内容太多，存不下。删掉一些后点“${saveLabel}”。`
    case 'conflict':
      return '内容已在别处改过。请选“用本机内容覆盖”或“改用别处的版本”。'
    case 'not_found':
    case 'deleted':
      return '这篇草稿已经删除。这里的内容还在，请先复制下来。'
    case 'id_in_use':
      return `这篇文章的编号已被占用。内容还在，请再点一次“${saveLabel}”。`
    default:
      return `服务器出了问题。内容还在，请稍后点“${saveLabel}”。`
  }
}

type FailureProps = {
  failure: AdminFailure
  saveLabel: string
  authUrl: string
  onRetry(): void
}

/** Why a save failed and what to do next, shown by the button. */
export function SaveFailure({ failure, saveLabel, authUrl, onRetry }: FailureProps) {
  if (isIdentityFailure(failure)) {
    return (
      <div role="alert">
        <AuthNotice failure={failure} authUrl={authUrl} onRetry={onRetry} />
      </div>
    )
  }
  return (
    // A conflict is announced by its panel.
    <div role={failure.kind === 'conflict' ? undefined : 'alert'} className={styles.failure}>
      <p className={styles.text}>保存失败：{reason(failure, saveLabel)}</p>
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
