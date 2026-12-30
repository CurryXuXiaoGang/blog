'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { Pagination } from '@/features/post-listing'
import { createAdminApi, type AdminApi, type AdminFailure, type AdminResult } from '@/lib/admin-api'
import type { AdminMediaItem, AdminMediaPage } from '@/lib/api-client'
import { formatDate } from '@/lib/dates'
import AuthNotice, { isIdentityFailure } from './AuthNotice'
import ConfirmDialog from './ConfirmDialog'
import { sizeText, usageHints } from './usage'
import { write } from './messages'
import { refusalProblem } from './reasons'
import { useHeading } from './useHeading'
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

const postTitle = (title: string) => (title.trim() ? title : '无标题')

/** One image always in KB: processed images are 5 MB at most. */
const fileSize = (bytes: number) => `${Math.max(1, Math.floor(bytes / 1024))} KB`

function usedIn(posts: AdminMediaItem['posts']): string {
  if (posts.length === 0) return '没有文章用到'
  const names = posts.map(
    ({ title, published }) => `《${postTitle(title)}》${published ? '（已发布）' : ''}`,
  )
  return `用在：${names.join('、')}`
}

/** What the dialog says: who still uses the image, then that it can be undone. */
function deleteText(posts: AdminMediaItem['posts']) {
  const undo = '30 天内可以恢复。'
  const text = { title: '删除这张图片？', confirm: '删除图片', cancel: '先不删' }
  if (posts.length === 0) return { ...text, lines: [undo] }
  const uses = posts.map(
    ({ title, published }) =>
      `${postTitle(title)}${published ? '（已发布，读者马上看不到这张图）' : ''}`,
  )
  return { ...text, lines: ['这些文章还在用它：', ...uses], closing: undo }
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
  const { id, alt, deletedAt, width, height } = image
  const titleId = `image-${id}`
  const described = alt || '没有描述'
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
          <p id={titleId} className={styles.noticeTitle}>
            {deletedAt ? '已删除' : described}
          </p>
          {deletedAt && <p className={styles.hint}>{described}</p>}
          <p className={styles.hint}>
            {formatDate(image.createdAt)} 上传 · {measures}
          </p>
          <p className={styles.hint}>{usedIn(image.posts)}</p>
          {deletedAt && (
            <p className={styles.hint}>
              {formatDate(deletedAt)} 删除，
              {/* Kept together: on a narrow screen it goes to the next line as a whole. */}
              <span className={styles.phrase}>
                {formatDate(new Date(Date.parse(deletedAt) + RECOVERY_MS).toISOString())} 以后找不回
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
          {failure.kind === 'refused'
            ? refusedText(failure)
            : deletedAt
              ? '没恢复成，请稍后再试'
              : '没删成，请稍后再试'}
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
            恢复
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
            删除
          </button>
        )}
      </div>
    </li>
  )
}

function refusedText({ code, params }: AdminFailure & { kind: 'refused' }): string {
  const { key, values } = refusalProblem(code, params)
  return write('zh', key, values)
}

/** 数字前空一格，「不到 1 MB」这种以汉字开头的不空 */
function usedText(bytes: number): string {
  const size = sizeText(bytes)
  return `已用${/^\d/.test(size) ? ' ' : ''}${size}`
}

/** The uploaded images, read by the browser. Nothing of them is in the page as served. */
export default function ImageLibrary({ authUrl }: { authUrl: string }) {
  const api = useMemo(() => createAdminApi(authUrl), [authUrl])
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
          图片
        </h1>
        {/* A plain link: leaving the writing pages reloads the document (design D7). */}
        <a className={styles.button} href="/write">
          回到文章列表
        </a>
      </div>
      {data && (
        <div className={styles.usage}>
          <p className={styles.hint}>
            {usedText(data.usage.totalBytes)} / {data.usage.totalLimitBytes / 1024 ** 3} GB
          </p>
          {usageHints(data.usage).map((hint) => (
            <p key={hint} className={`${styles.hint} ${styles.changed}`}>
              {hint}
            </p>
          ))}
        </div>
      )}
      <div role="status">
        {!listing && slow && <p className={styles.text}>正在读取</p>}
        {failure && <AuthNotice failure={failure} authUrl={authUrl} onRetry={retry} />}
        {failure && !isIdentityFailure(failure) && (
          <div className={`${styles.card} ${styles.notice}`}>
            <p className={styles.text}>图片列表读不出来</p>
            <button type="button" className={styles.button} onClick={retry}>
              重试
            </button>
          </div>
        )}
        {data?.total === 0 && (
          <div className={`${styles.card} ${styles.notice}`}>
            <p className={styles.text}>还没有图片</p>
          </div>
        )}
      </div>
      {data && data.total > 0 && (
        <>
          <ul className={`${styles.list} ${styles.library}`} aria-label="图片">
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
        {...deleteText(asking?.posts ?? [])}
        open={asking !== null}
        busy={working !== null}
        tone="danger"
        onConfirm={() => void change(asking!.id, () => api.removeImage(asking!.id))}
        onCancel={() => setAsking(null)}
      />
    </div>
  )
}
