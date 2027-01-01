'use client'

import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { Pagination } from '@/features/post-listing'
import { createAdminApi, type AdminApi, type AdminFailure, type AdminResult } from '@/lib/admin-api'
import type { AdminMediaItem, AdminMediaPage, MediaUsage } from '@/lib/api-client'
import { formatDate } from '@/lib/dates'
import { htmlLang, type Lang } from '@/lib/i18n/lang'
import AuthNotice, { isIdentityFailure } from './AuthNotice'
import ConfirmDialog from './ConfirmDialog'
import { limitText, sizeText, usageHints } from './usage'
import { refusalProblem, tooFastProblem } from './reasons'
import { useHeading } from './useHeading'
import { useWriteText, type Translate } from './useWriteText'
import styles from './write.module.css'

const PAGE_NUMBER = /^[1-9][0-9]*$/
// how long a deleted image can be restored (media / 删除与恢复)
const RECOVERY_MS = 30 * 24 * 60 * 60 * 1000

type Listing = { page: number; result: AdminResult<AdminMediaPage> }

/** Reads the page named in the address; one past the end becomes the last one. */
async function readImages(api: AdminApi): Promise<Listing> {
  const raw = new URLSearchParams(window.location.search).get('page') ?? ''
  let page = PAGE_NUMBER.test(raw) && Number.isSafeInteger(Number(raw)) ? Number(raw) : 1
  let result = await api.images(page)
  if (result.ok && result.data.items.length === 0 && result.data.total > 0) {
    page = Math.ceil(result.data.total / result.data.pageSize)
    result = await api.images(page)
  }
  return { page, result }
}

/** One image always in KB: processed images are 5 MB at most. */
const fileSize = (bytes: number) => `${Math.max(1, Math.floor(bytes / 1024))} KB`

type Posts = AdminMediaItem['posts']

/** What the author wrote is marked so that it is read as it is; the fallback is the page's own. */
function PostTitle({ title, language }: { title: string; language?: Lang }) {
  const t = useWriteText()
  return title.trim() ? <span lang={htmlLang(language ?? 'zh')}>{title}</span> : t('untitled')
}

function UsedIn({ posts }: { posts: Posts }) {
  const t = useWriteText()
  if (posts.length === 0) return t('unused')
  const [lead, tail] = t('usedIn').split('{posts}')
  const [open, close] = t('quotedTitle').split('{title}')
  return (
    <>
      {lead}
      {posts.map(({ id, title, language, published }, index) => (
        <Fragment key={id}>
          {index > 0 && t('listSeparator')}
          {open}
          <PostTitle title={title} language={language} />
          {close}
          {published && t('publishedNote')}
        </Fragment>
      ))}
      {tail}
    </>
  )
}

/** What the dialog says: who still uses the image, then that it can be undone. */
function deleteText(posts: Posts, t: Translate) {
  const text = {
    title: t('deleteImageQuestion'),
    confirm: t('deleteImage'),
    cancel: t('deleteCancel'),
  }
  if (posts.length === 0) return { ...text, lines: [t('undoWithin')] }
  const uses = posts.map(({ title, language, published }) => (
    <>
      <PostTitle title={title} language={language} />
      {published && t('unseenAtOnce')}
    </>
  ))
  return { ...text, lines: [t('stillUsedBy'), ...uses], closing: t('undoWithin') }
}

type CardProps = {
  image: AdminMediaItem
  authUrl: string
  /** Why the last delete or restore of this image did not go through. */
  failure: AdminFailure | null
  busy: boolean
  onDelete(button: HTMLButtonElement): void
  onRestore(): void
  onRetry(): void
}

function Card({ image, authUrl, failure, busy, onDelete, onRestore, onRetry }: CardProps) {
  const t = useWriteText()
  const { id, alt, deletedAt, width, height } = image
  const titleId = `image-${id}`
  const described = alt || t('noDescription')
  const describedLang = alt ? htmlLang(image.altLanguage ?? 'zh') : undefined
  const measures = `${width}×${height} · ${fileSize(image.sizeBytes)}`
  return (
    <li className={`${styles.card} ${styles.upload}`}>
      <div className={styles.imageHead}>
        {/* A deleted one stays visible here, so that the author knows what to restore. */}
        {/* eslint-disable-next-line @next/next/no-img-element -- read with the login cookie */}
        <img
          className={styles.imageThumb}
          src={`/api/v1/admin/media/${id}/content${deletedAt ? '?deleted=true' : ''}`}
          alt=""
          loading="lazy"
        />
        <div>
          <p
            id={titleId}
            className={styles.noticeTitle}
            lang={deletedAt ? undefined : describedLang}
          >
            {deletedAt ? t('deleted') : described}
          </p>
          {deletedAt && (
            <p className={styles.hint} lang={describedLang}>
              {described}
            </p>
          )}
          <p className={styles.hint}>
            {t('uploadedOn', { date: formatDate(image.createdAt) })} · {measures}
          </p>
          <p className={styles.hint}>
            <UsedIn posts={image.posts} />
          </p>
          {deletedAt && (
            <p className={styles.hint}>
              {t('deletedOn', { date: formatDate(deletedAt) })}
              {/* Kept together: on a narrow screen it goes to the next line as a whole. */}
              <span className={styles.phrase}>
                {t('goneAfter', {
                  date: formatDate(new Date(Date.parse(deletedAt) + RECOVERY_MS).toISOString()),
                })}
              </span>
            </p>
          )}
        </div>
      </div>
      {failure && isIdentityFailure(failure) && (
        <AuthNotice failure={failure} authUrl={authUrl} onRetry={onRetry} />
      )}
      {failure && !isIdentityFailure(failure) && (
        <p role="alert" className={`${styles.text} ${styles.failure}`}>
          {failure.kind === 'refused' || failure.kind === 'too_fast'
            ? refusedText(failure, t)
            : t(deletedAt ? 'restoreImageFailed' : 'deleteImageFailed')}
        </p>
      )}
      <div className={`${styles.choices} ${styles.imageActions}`}>
        {/* Keyed apart: the focus must not pass from one action to its opposite. */}
        {deletedAt ? (
          <button
            key="restore"
            type="button"
            className={styles.button}
            aria-describedby={titleId}
            disabled={busy}
            onClick={onRestore}
          >
            {t('restore')}
          </button>
        ) : (
          <button
            key="delete"
            type="button"
            className={`${styles.button} ${styles.danger}`}
            aria-describedby={titleId}
            disabled={busy}
            onClick={(event) => onDelete(event.currentTarget)}
          >
            {t('deleteAction')}
          </button>
        )}
      </div>
    </li>
  )
}

function refusedText(
  failure: AdminFailure & { kind: 'refused' | 'too_fast' },
  t: Translate,
): string {
  const { key, values } =
    failure.kind === 'too_fast'
      ? tooFastProblem(failure.seconds)
      : refusalProblem(failure.code, failure.params)
  return t(key, values)
}

function totalText({ totalBytes, totalLimitBytes }: MediaUsage, t: Translate): string {
  const used = sizeText(totalBytes, t)
  const key = /^\d/.test(used) ? 'usageTotal' : 'usageTotalUnder'
  return t(key, { used, limit: limitText(totalLimitBytes) })
}

/** The uploaded images, read by the browser. Nothing of them is in the page as served. */
export default function ImageLibrary({ authUrl }: { authUrl: string }) {
  const api = useMemo(() => createAdminApi(authUrl), [authUrl])
  const t = useWriteText()
  const [listing, setListing] = useState<Listing | null>(null)
  const [slow, setSlow] = useState(false)
  const [asking, setAsking] = useState<AdminMediaItem | null>(null)
  const [working, setWorking] = useState<string | null>(null)
  const [refused, setRefused] = useState<{ id: string; failure: AdminFailure } | null>(null)
  const [headingRef, heading] = useHeading()
  // Only the answer to the latest read counts.
  const latest = useRef(0)

  const read = useCallback(async () => {
    const turn = ++latest.current
    const answer = await readImages(api)
    if (turn === latest.current) setListing(answer)
  }, [api])

  const reload = useCallback(() => {
    setListing(null)
    setAsking(null)
    setRefused(null)
    setSlow(false)
    void read()
  }, [read])

  useEffect(() => {
    void read()
  }, [read])

  useEffect(() => {
    if (listing) return
    // Shown only past one second (design.md §6).
    const timer = setTimeout(() => setSlow(true), 1001)
    return () => clearTimeout(timer)
  }, [listing])

  // A page brought back by the back button still shows what it read before.
  useEffect(() => {
    const restored = (event: PageTransitionEvent) => {
      if (event.persisted) reload()
    }
    window.addEventListener('pageshow', restored)
    return () => window.removeEventListener('pageshow', restored)
  }, [reload])

  function retry() {
    heading.focus()
    reload()
  }

  /** Asks only about what is true now: a post may have been published since the page was read. */
  async function ask(id: string, button: HTMLButtonElement) {
    setWorking(id)
    setRefused(null)
    const turn = ++latest.current
    const answer = await readImages(api)
    // The page was read again meanwhile: nothing to ask about.
    if (turn !== latest.current) return setWorking(null)
    if (!answer.result.ok) {
      setRefused({ id, failure: answer.result.failure })
      return setWorking(null)
    }
    const image = answer.result.data.items.find((each) => each.id === id)
    // Enabled again before the dialog opens, which gives the focus back to it on closing.
    flushSync(() => {
      setListing(answer)
      setWorking(null)
    })
    if (!image || image.deletedAt) return heading.rescue()
    button.focus()
    setAsking(image)
  }

  async function change(id: string, send: () => Promise<AdminResult<unknown>>) {
    setWorking(id)
    setRefused(null)
    const result = await send()
    if (result.ok) await read()
    else setRefused({ id, failure: result.failure })
    setAsking(null)
    setWorking(null)
    heading.rescue()
  }

  const result = listing?.result
  const failure = result && !result.ok ? result.failure : null
  const data = result?.ok ? result.data : null

  return (
    <div className={styles.write}>
      <div className={styles.head}>
        <h1 ref={headingRef} tabIndex={-1} className={styles.title}>
          {t('images')}
        </h1>
        {/* A plain link: leaving the writing pages reloads the document (design D7). */}
        <a className={styles.button} href="/write">
          {t('backToList')}
        </a>
      </div>
      {data && (
        <div className={styles.usage}>
          <p className={styles.hint}>{totalText(data.usage, t)}</p>
          {usageHints(data.usage, t).map((hint, index) => (
            // not keyed by the sentence: it is the same line in the other language
            <p key={index} className={`${styles.hint} ${styles.changed}`}>
              {hint}
            </p>
          ))}
        </div>
      )}
      <div role="status">
        {!listing && slow && <p className={styles.text}>{t('loading')}</p>}
        {failure && <AuthNotice failure={failure} authUrl={authUrl} onRetry={retry} />}
        {failure && !isIdentityFailure(failure) && (
          <div className={`${styles.card} ${styles.notice}`}>
            <p className={styles.text}>{t('imageListFailed')}</p>
            <button type="button" className={styles.button} onClick={retry}>
              {t('retry')}
            </button>
          </div>
        )}
        {data?.total === 0 && (
          <div className={`${styles.card} ${styles.notice}`}>
            <p className={styles.text}>{t('noImages')}</p>
          </div>
        )}
      </div>
      {data && data.total > 0 && (
        <>
          <ul className={`${styles.list} ${styles.library}`} aria-label={t('images')}>
            {data.items.map((image) => (
              <Card
                key={image.id}
                image={image}
                authUrl={authUrl}
                failure={refused?.id === image.id ? refused.failure : null}
                busy={working !== null}
                onDelete={(button) => void ask(image.id, button)}
                onRestore={() => void change(image.id, () => api.restoreImage(image.id))}
                onRetry={retry}
              />
            ))}
          </ul>
          <Pagination
            page={listing!.page}
            pages={Math.ceil(data.total / data.pageSize)}
            base="/write/images"
          />
        </>
      )}
      <ConfirmDialog
        {...deleteText(asking?.posts ?? [], t)}
        open={asking !== null}
        busy={working !== null}
        tone="danger"
        onConfirm={() => void change(asking!.id, () => api.removeImage(asking!.id))}
        onCancel={() => setAsking(null)}
      />
    </div>
  )
}
