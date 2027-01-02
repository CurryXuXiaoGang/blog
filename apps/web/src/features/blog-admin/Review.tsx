'use client'

import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  AuthNotice,
  ConfirmDialog,
  isIdentityFailure,
  writeStyles as styles,
} from '@/features/post-authoring'
import {
  createAdminApi,
  type AdminFailure,
  type AdminResult,
  type SubmittedPost,
} from '@/lib/admin-api'
import { formatDateTime } from '@/lib/dates'
import { htmlLang } from '@/lib/i18n/lang'
import AdminShell from './AdminShell'
import own from './blog-admin.module.css'
import { failureKey, reasonProblem } from './failureKey'
import type { AdminKey } from './messages'
import PublishedProfile, { isPublishedToo } from './PublishedProfile'
import ReadState from './ReadState'
import ReasonDialog from './ReasonDialog'
import ReviewedPost from './ReviewedPost'
import { useAdminText } from './useAdminText'
import { useRead } from './useRead'
import { withAuthored } from './withAuthored'

const FIELD_NAMES: Record<SubmittedPost['changed'][number], AdminKey> = {
  title: 'fieldTitle',
  summary: 'fieldSummary',
  slug: 'fieldSlug',
  tags: 'fieldTags',
  language: 'fieldLanguage',
  bodyMarkdown: 'fieldBody',
}

/** What became of the submission, once nothing more can be decided on it. */
type Done = { said: AdminKey; url?: string }

/** No answer that can be trusted: it may have been done all the same. */
const isUnsure = (failure: AdminFailure) => failure.kind === 'network' || failure.kind === 'server'

/** As readers will see it: a new name that waits becomes public with the post. */
const nameOnceApproved = (detail: SubmittedPost) => detail.profile?.name ?? detail.penName

/** What the submission holds besides what readers see first. */
function Details({ detail }: { detail: SubmittedPost }) {
  const t = useAdminText()
  const { changed, language } = detail
  const name = nameOnceApproved(detail)
  const fields = changed.map((name) => t(FIELD_NAMES[name])).join(t('listSeparator'))
  return (
    <div className={`${styles.card} ${own.panel}`}>
      <p className={styles.meta}>
        <span className={`${styles.badge} ${detail.isUpdate ? styles.changed : ''}`}>
          {t(detail.isUpdate ? 'update' : 'newPost')}
        </span>
        <span>
          {name ? withAuthored(t, 'byline', { name }) : t('byline', { name: t('unsigned') })}
        </span>
        <span>{t('submittedAt', { time: formatDateTime(detail.submittedAt) })}</span>
      </p>
      {detail.isUpdate && (
        <p className={styles.text}>{fields ? t('changes', { fields }) : t('noChanges')}</p>
      )}
      {detail.publicUrl && (
        <a
          className={styles.textLink}
          href={detail.publicUrl}
          target="_blank"
          rel="noopener noreferrer"
        >
          {t('livePost')}
        </a>
      )}
      <dl className={own.details}>
        <dt>{t('summary')}</dt>
        <dd lang={htmlLang(language)}>{detail.summary}</dd>
        <dt>{t('address')}</dt>
        <dd>{`/posts/${detail.slug}/`}</dd>
        <dt>{t('language')}</dt>
        <dd>{t(language === 'zh' ? 'languageZh' : 'languageEn')}</dd>
      </dl>
    </div>
  )
}

/** Every image the text names, shown or not, and the text itself with its line breaks marked. */
function Hidden({ detail }: { detail: SubmittedPost }) {
  const t = useAdminText()
  const lines = detail.bodyMarkdown.split('\n')
  return (
    <>
      {detail.images.length > 0 && (
        <section className={`${styles.card} ${own.panel}`} aria-labelledby="mentioned">
          <h2 id="mentioned" className={styles.subtitle}>
            {t('mentionedImages')}
          </h2>
          <ul className={own.images}>
            {detail.images.map((image, index) => (
              <li key={image.id}>
                {/* eslint-disable-next-line @next/next/no-img-element -- needs the login cookie */}
                <img src={image.path} alt={t('imageNumber', { n: index + 1 })} />
              </li>
            ))}
          </ul>
        </section>
      )}
      <details className={`${styles.card} ${own.panel}`}>
        <summary className={own.summary}>{t('source')}</summary>
        <pre className={own.source} lang={htmlLang(detail.language)}>
          {lines.map((line, index) => (
            <Fragment key={index}>
              {line}
              {index < lines.length - 1 && (
                <>
                  <span aria-hidden="true" className={own.mark}>
                    ↵
                  </span>
                  {'\n'}
                </>
              )}
            </Fragment>
          ))}
        </pre>
      </details>
    </>
  )
}

export default function Review({ authUrl }: { authUrl: string }) {
  const api = useMemo(() => createAdminApi(authUrl), [authUrl])
  const read = useCallback(async (): Promise<AdminResult<SubmittedPost>> => {
    const id = new URLSearchParams(window.location.search).get('id')
    const gone = { ok: false, failure: { kind: 'review_gone' } } as const
    if (!id) return gone
    const result = await api.review(id)
    // An address that is no submission's number reads the same as one that has gone.
    return !result.ok && result.failure.kind === 'validation' ? gone : result
  }, [api])
  const { result, slow, reload, retry } = useRead(read)
  const [asking, setAsking] = useState<'approve' | 'return' | null>(null)
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<{
    action: 'approve' | 'return'
    why: AdminFailure
  } | null>(null)
  const [done, setDone] = useState<Done | null>(null)
  const [shown, setShown] = useState(false)
  /** What is on the page was refused as out of date; nothing is approved until it is replaced. */
  const [outdated, setOutdated] = useState<SubmittedPost | null>(null)
  const said = useRef<HTMLParagraphElement>(null)
  /** Set at once, before the buttons are disabled: a second click sends nothing. */
  const sending = useRef(false)
  const onShown = useCallback(() => setShown(true), [])
  const t = useAdminText()

  const detail = result?.ok ? result.data : null
  const gone = !!result && !result.ok && result.failure.kind === 'review_gone'

  useEffect(() => said.current?.focus(), [done])

  /** Sends a decision, and says what became of it. */
  async function decide(action: 'approve' | 'return', reason = '') {
    if (sending.current) return
    sending.current = true
    const id = detail!.submissionId
    setBusy(true)
    setFailure(null)
    const answer =
      action === 'approve'
        ? await api.approve(id, detail!.profile?.seen ?? '')
        : await api.giveBack(id, reason)
    if (answer.ok) {
      setDone(
        action === 'approve'
          ? { said: 'approved', url: (answer.data as { publicUrl: string }).publicUrl }
          : { said: 'returned' },
      )
    } else if (answer.failure.kind === 'review_gone') {
      setDone({ said: 'noLongerWaiting' })
    } else {
      // Without an answer, ask whether it still waits before saying it was not done.
      const still = isUnsure(answer.failure) ? await api.review(id) : null
      if (still && !still.ok && still.failure.kind === 'review_gone') {
        setDone({ said: 'noLongerWaiting' })
      } else {
        setFailure({ action, why: answer.failure })
        if (
          answer.failure.kind === 'profile_changed' ||
          answer.failure.kind === 'profile_missing'
        ) {
          setOutdated(detail)
          reload()
        }
        if (action === 'approve') setAsking(null)
        setBusy(false)
        sending.current = false
        return
      }
    }
    setAsking(null)
    setBusy(false)
    sending.current = false
  }

  function ask(action: 'approve' | 'return') {
    setFailure(null)
    setAsking(action)
  }

  function approveLines(post: SubmittedPost) {
    const values = { title: post.title, path: `/posts/${post.slug}/` }
    // The first stays a string: the dialog sets its title apart, in the post's language.
    const lines: ReactNode[] = [t(post.isUpdate ? 'approveUpdate' : 'approveNew', values)]
    if (isPublishedToo(post.profile)) {
      lines.push(withAuthored(t, 'approveProfile', { name: post.profile.name }))
    }
    return lines
  }

  const identity = failure && isIdentityFailure(failure.why)
  return (
    <AdminShell
      authUrl={authUrl}
      title="reviewTitle"
      decided={done ? 1 : 0}
      heading={!detail || !!done || !shown}
    >
      <a className={`${styles.button} ${own.back}`} href="/write/admin">
        {t('backToPending')}
      </a>
      <ReadState
        failure={result && !result.ok && !gone ? result.failure : null}
        loading={!result && slow}
        authUrl={authUrl}
        onRetry={retry}
      />
      {gone && (
        <div className={`${styles.card} ${styles.notice}`}>
          <p className={styles.text}>{t('gone')}</p>
        </div>
      )}
      {done && (
        <div className={`${styles.card} ${styles.notice}`}>
          <p ref={said} tabIndex={-1} className={styles.text}>
            {t(done.said)}
          </p>
          {done.url && (
            <a className={styles.textLink} href={done.url}>
              {t('viewPost')}
            </a>
          )}
          {done.said === 'noLongerWaiting' && (
            <a className={styles.textLink} href="/write/admin/posts">
              {t('allPosts')}
            </a>
          )}
        </div>
      )}
      {detail && !done && (
        <>
          <Details detail={detail} />
          {isPublishedToo(detail.profile) && <PublishedProfile profile={detail.profile} />}
          <section className={`${styles.card} ${own.panel}`} aria-label={t('preview')}>
            <ReviewedPost detail={detail} authUrl={authUrl} onShown={onShown} />
          </section>
          <Hidden detail={detail} />
          {failure && identity && asking !== 'return' && (
            <AuthNotice failure={failure.why} authUrl={authUrl} onRetry={() => setFailure(null)} />
          )}
          {failure && !identity && !asking && (
            <p role="alert" className={`${styles.text} ${styles.failure} ${own.why}`}>
              {t(failureKey(failure.why, 'approveFailed'))}
            </p>
          )}
          {!detail.profile && failure?.why.kind !== 'profile_missing' && (
            <p className={`${styles.text} ${own.why}`}>
              {t(detail.profile === undefined ? 'siteUpdating' : 'profileMissing')}
            </p>
          )}
          <div className={`${styles.choices} ${own.decide}`}>
            <button type="button" className={styles.button} onClick={() => ask('return')}>
              {t('giveBack')}
            </button>
            <button
              type="button"
              className={styles.primary}
              disabled={!shown || !detail.profile || detail === outdated}
              onClick={() => ask('approve')}
            >
              {t('approve')}
            </button>
          </div>
          {asking === 'approve' && (
            <ConfirmDialog
              open
              title={t('approveTitle')}
              lines={approveLines(detail)}
              authored={detail.title}
              language={detail.language}
              confirm={t('approve')}
              cancel={t('cancel')}
              busy={busy}
              onConfirm={() => void decide('approve')}
              onCancel={() => setAsking(null)}
            />
          )}
          {asking === 'return' && (
            <ReasonDialog
              title={t('giveBackTitle')}
              lines={[t('giveBackExplained')]}
              confirm={t('giveBack')}
              busy={busy}
              failed={
                failure && isIdentityFailure(failure.why) ? (
                  <AuthNotice
                    failure={failure.why}
                    authUrl={authUrl}
                    onRetry={() => setFailure(null)}
                    newTab
                  />
                ) : failure && !reasonProblem(failure.why) ? (
                  <p className={`${styles.text} ${styles.failure}`}>
                    {t(failureKey(failure.why, 'returnFailed'))}
                  </p>
                ) : null
              }
              rejected={failure ? reasonProblem(failure.why) : null}
              onConfirm={(reason) => void decide('return', reason)}
              onCancel={() => {
                setAsking(null)
                setFailure(null)
              }}
            />
          )}
        </>
      )}
    </AdminShell>
  )
}
