import Link from 'next/link'
import type { AdminFailure } from '@/lib/admin-api'
import { loginUrl } from '@/lib/login'
import styles from './write.module.css'

type IdentityKind =
  'login_required' | 'mfa_required' | 'not_author' | 'still_unauthenticated' | 'auth_unavailable'

const TITLES: Record<IdentityKind, string> = {
  login_required: '需要登录',
  mfa_required: '需要两步验证',
  not_author: '这个账号没有写作权限',
  still_unauthenticated: '登录状态无法确认',
  auth_unavailable: '暂时无法确认身份',
}

export const identityTitle = (kind: IdentityKind) => TITLES[kind]

/** Whether the request failed on who is asking, rather than on what was asked. */
export function isIdentityFailure(
  failure: AdminFailure,
): failure is AdminFailure & { kind: IdentityKind } {
  return Object.hasOwn(TITLES, failure.kind)
}

type Props = {
  failure: AdminFailure
  authUrl: string
  onRetry(): void
  /** The page holds something that leaving would lose: log in beside it. */
  newTab?: boolean
}

/** Why the author cannot go on, and what to do about it. The browser never goes there by itself. */
export default function AuthNotice({ failure, authUrl, onRetry, newTab }: Props) {
  if (!isIdentityFailure(failure)) return null
  const { kind } = failure
  const tab = newTab ? { target: '_blank', rel: 'noopener' } : {}
  return (
    <div className={`${styles.card} ${styles.notice}`}>
      <p className={styles.noticeTitle}>{TITLES[kind]}</p>
      {kind === 'login_required' && (
        // Rendered only after a request failed, so there is always a window to read.
        <a className={styles.textLink} href={loginUrl(authUrl, window.location.href)} {...tab}>
          去登录
        </a>
      )}
      {kind === 'mfa_required' && (
        <>
          <p className={styles.text}>写作后台要求用两步验证登录。如果刚开启，请重新登录一次。</p>
          <a
            className={styles.textLink}
            href={loginUrl(authUrl, window.location.href, true)}
            {...tab}
          >
            去用两步验证登录
          </a>
        </>
      )}
      {kind === 'not_author' && (
        <Link className={styles.textLink} href="/">
          回到博客首页
        </Link>
      )}
      {(kind === 'still_unauthenticated' || kind === 'auth_unavailable') && (
        <button type="button" className={styles.button} onClick={onRetry}>
          重试
        </button>
      )}
    </div>
  )
}
