'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { createAdminApi, type AdminFailure, type PostFields } from '@/lib/admin-api'
import type { AdminPost } from '@/lib/api-client'
import { formatDateTime } from '@/lib/dates'
import Actions from './Actions'
import AuthNotice, { isIdentityFailure } from './AuthNotice'
import { clearBackup, keepBackup, readBackup, type Backup } from './backup'
import ConflictPanel from './ConflictPanel'
import DeletedPanel from './DeletedPanel'
import Field from './Field'
import { installLeaveGuard } from './leaveGuard'
import PreviewPane from './PreviewPane'
import {
  actionErrors,
  BLANK,
  createSaveController,
  isDeleted,
  same,
  type SaveController,
  type SaveState,
} from './saveController'
import SaveStatus, { SaveFailure } from './SaveStatus'
import StatusBadge from './StatusBadge'
import { useWide } from './useWide'
import styles from './write.module.css'

type View =
  | { kind: 'loading' }
  | { kind: 'failed'; failure: AdminFailure }
  | {
      kind: 'editing'
      controller: SaveController
      state: SaveState
      /** Unsaved content from before; until the author chooses, nothing can be changed. */
      found?: FoundBackup
      /** Goes back to the list with nothing kept, once the draft is deleted or given up. */
      leave(): void
    }

type FoundBackup = { changedAt: string; restore(): void; discard(): void }

/**
 * The post named in the address. Read from the window, not passed by the page: after going back
 * to this page, Next shows it as it was first served, before the address got its id.
 */
function readAddress() {
  const query = new URLSearchParams(window.location.search)
  return { id: query.get('id'), isNew: query.get('new') === '1' }
}

/** `new=1` says the post is not on the server yet; reloading keeps the id either way. */
function setAddress(id: string, isNew: boolean) {
  window.history.replaceState(null, '', `/write/edit?id=${id}${isNew ? '&new=1' : ''}`)
}

/** Reads the post, or starts a new one, and then saves what is typed into it. */
export default function Editor({ authUrl }: { authUrl: string }) {
  const api = useMemo(() => createAdminApi(authUrl), [authUrl])
  const [view, setView] = useState<View>({ kind: 'loading' })
  const [slow, setSlow] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [backupFailed, setBackupFailed] = useState(false)

  useEffect(() => {
    let current = true
    let close = () => {}
    // Shown only past one second (design.md §6).
    const timer = setTimeout(() => setSlow(true), 1001)

    function edit(
      postId: string,
      post: AdminPost | null,
      backup: Backup | null = null,
      gone = false,
    ) {
      let marked = !post
      let touched = false
      const opened = createSaveController({
        api,
        id: postId,
        post,
        gone,
        newId: () => crypto.randomUUID(),
        onIdChange(_, newId) {
          postId = newId
          marked = true
          setAddress(newId, true)
          keeper.move(newId)
        },
        onChange(state) {
          touched = true
          if (marked && state.post) {
            marked = false
            setAddress(postId, false)
          }
          keeper.changed()
          setView({ kind: 'editing', controller: opened, state, leave })
        },
      })
      function leave() {
        // With nothing unsaved any more, this removes the backup and writes no other.
        keeper.changed()
        // A deletion may be over only after the author went elsewhere.
        if (current) window.location.replace('/write')
      }
      const keeper = keepBackup({
        id: postId,
        read: () => opened.state,
        onAvailable: (available) => setBackupFailed(!available),
      })
      const removeGuard = installLeaveGuard(() => opened.state.dirty)
      close = () => {
        removeGuard()
        keeper.close()
        opened.dispose()
      }
      if (gone && backup) {
        // Not a choice to make: there is nothing else to show.
        keeper.adopt(backup)
        opened.restore(backup)
        return { untouched: () => false }
      }
      const found = backup && {
        changedAt: backup.changedAt,
        restore() {
          keeper.adopt(backup)
          opened.restore(backup)
        },
        discard() {
          clearBackup(postId)
          setView({ kind: 'editing', controller: opened, state: opened.state, leave })
        },
      }
      setView({
        kind: 'editing',
        controller: opened,
        state: opened.state,
        leave,
        ...(found ? { found } : {}),
      })
      return { untouched: () => !touched }
    }

    /** What is kept of this post on this device, unless the server has just that. */
    function unsaved(id: string, post: AdminPost | null) {
      const backup = readBackup(id)
      if (!backup || !same(backup, post ?? BLANK)) return backup
      clearBackup(id)
      return null
    }

    /** A new post can be written at once; whoever may not write learns so before starting. */
    async function start(newId: string) {
      setAddress(newId, true)
      const editing = edit(newId, null)
      const result = await api.get(newId)
      if (!current || result.ok || !editing.untouched()) return
      const { failure } = result
      // Being unable to tell is no reason to stop anyone; saving will show it.
      if (!isIdentityFailure(failure) || failure.kind === 'auth_unavailable') return
      close()
      setView({ kind: 'failed', failure })
    }

    async function open() {
      // Next takes over history.replaceState in an effect that runs after this one. Before that,
      // a call would drop the state Next needs to come back to this page.
      await Promise.resolve()
      if (!current) return
      const { id, isNew } = readAddress()
      if (!id) return start(crypto.randomUUID())
      const result = await api.get(id)
      if (!current) return
      if (result.ok) {
        if (isNew) setAddress(id, false)
        edit(id, result.data, unsaved(id, result.data))
      } else if (isNew && result.failure.kind === 'not_found') {
        edit(id, null, unsaved(id, null))
      } else if (result.failure.kind === 'not_found' && readBackup(id)) {
        edit(id, null, readBackup(id), true)
      } else {
        setView({ kind: 'failed', failure: result.failure })
      }
    }

    void open().finally(() => clearTimeout(timer))
    return () => {
      current = false
      clearTimeout(timer)
      close()
    }
  }, [api, attempt])

  const reload = useCallback(() => {
    setView({ kind: 'loading' })
    setSlow(false)
    setAttempt((n) => n + 1)
  }, [])

  if (view.kind === 'editing') {
    const { controller, state, found, leave } = view
    return (
      <EditForm
        controller={controller}
        state={state}
        found={found}
        leave={leave}
        backupFailed={backupFailed}
        authUrl={authUrl}
      />
    )
  }
  return (
    <div className={styles.write}>
      <div className={styles.head}>
        <h1 className={styles.title}>编辑文章</h1>
      </div>
      <div role="status">
        {view.kind === 'loading' && slow && <p className={styles.text}>正在读取</p>}
        {view.kind === 'failed' && (
          <LoadFailure failure={view.failure} authUrl={authUrl} onRetry={reload} />
        )}
      </div>
    </div>
  )
}

type LoadFailureProps = { failure: AdminFailure; authUrl: string; onRetry(): void }

function LoadFailure({ failure, authUrl, onRetry }: LoadFailureProps) {
  if (isIdentityFailure(failure)) {
    return <AuthNotice failure={failure} authUrl={authUrl} onRetry={onRetry} />
  }
  // An id the API does not even accept names no post either.
  const missing = failure.kind === 'not_found' || failure.kind === 'validation'
  return (
    <div className={`${styles.card} ${styles.notice}`}>
      <p className={styles.text}>{missing ? '文章不存在' : '文章读不出来'}</p>
      {missing ? (
        <a className={styles.textLink} href="/write">
          回到文章列表
        </a>
      ) : (
        <button type="button" className={styles.button} onClick={onRetry}>
          重试
        </button>
      )}
    </div>
  )
}

type FormProps = {
  controller: SaveController
  state: SaveState
  found: FoundBackup | undefined
  leave(): void
  backupFailed: boolean
  authUrl: string
}

function EditForm({ controller, state, found, leave, backupFailed, authUrl }: FormProps) {
  const { fields, dirty, failure, post, conflict, gone } = state
  const [previewing, setPreviewing] = useState(false)
  const wide = useWide()
  const published = post?.status === 'published'
  const errors = [...(failure?.kind === 'validation' ? failure.errors : []), ...actionErrors(state)]
  const slug = fields.slug.trim()
  const moving = published && slug && post.publicSlug && slug !== post.publicSlug

  const saveAsNew = () => void controller.saveAsNew()

  /** Shown at once and as it is here; the save only adds the reading time. */
  function preview() {
    void controller.flush()
    setPreviewing(true)
  }
  const edit = () => setPreviewing(false)

  const input = (name: keyof PostFields) => ({
    value: fields[name],
    error: errors.find(({ field }) => field === name)?.message,
    readOnly: found !== undefined || state.deleting,
    // The controller's fields, not those of this render: two events can come before the next one.
    onEdit: (value: string) => controller.edit({ ...controller.state.fields, [name]: value }),
    onComposing: controller.setComposing,
  })

  // Like everything else but the choice the author has to make first.
  const canPreview = !found && !gone

  return (
    <>
      <div className={styles.write}>
        {/* First in both views, so that it stays where it is. */}
        <div className={`${styles.choices} ${styles.tabs}`}>
          <button type="button" className={styles.button} aria-pressed={!previewing} onClick={edit}>
            编辑
          </button>
          <button
            type="button"
            className={styles.button}
            aria-pressed={previewing}
            disabled={!canPreview}
            onClick={preview}
          >
            预览
          </button>
        </div>
        {/* In the preview, the title of the article is the only h1. */}
        {!previewing && (
          <div className={styles.head}>
            <div className={styles.titleLine}>
              <h1 className={styles.title}>{published ? '修改已发布的文章' : '编辑文章'}</h1>
              {post?.status === 'unpublished' && <StatusBadge status={post.status} />}
            </div>
            {/* On a narrow screen it is by the buttons at the bottom. */}
            {wide && <SaveStatus state={state} />}
          </div>
        )}
        {/* Hidden, not taken away: the inputs keep their caret and what can be undone. */}
        <div hidden={previewing}>
          {found && (
            <div className={styles.tip}>
              <p role="alert" className={styles.text}>
                这台设备上有没保存的内容，最后改动于 {formatDateTime(found.changedAt)}
                。恢复后可以接着写，丢弃后找不回来。
              </p>
              <div className={styles.choices}>
                <button type="button" className={styles.button} onClick={found.restore}>
                  恢复
                </button>
                <button type="button" className={styles.button} onClick={found.discard}>
                  丢弃
                </button>
              </div>
            </div>
          )}
          {gone && (
            <DeletedPanel
              onSaveAsNew={saveAsNew}
              onAbandon={() => {
                controller.abandon()
                leave()
              }}
            />
          )}
          {gone && failure && !isDeleted(failure) && (
            <div className={styles.recreating}>
              <SaveFailure
                failure={failure}
                button="另存为新草稿"
                authUrl={authUrl}
                onRetry={saveAsNew}
              />
            </div>
          )}
          {conflict && (
            <ConflictPanel
              mine={fields}
              theirs={conflict.theirs}
              onMine={() => void controller.resolveMine()}
              onTheirs={controller.resolveTheirs}
            />
          )}
          {published && (dirty || post.hasUnpublishedChanges) && (
            <div className={styles.tip}>
              <p className={styles.text}>
                读者现在看到的还是旧内容。点“更新”后才会换成这里的内容。
              </p>
            </div>
          )}
          <div className={styles.edit}>
            <div className={styles.fields}>
              <Field label="标题" kind="title" limit={120} {...input('title')} />
              <Field label="摘要" kind="summary" limit={300} {...input('summary')} />
              <Field
                label="地址"
                kind="slug"
                limit={200}
                hint={
                  moving
                    ? `现在的地址是 /posts/${post.publicSlug}/。点“更新”后换成新地址，旧地址自动跳过来。`
                    : `blog.curryxu.com/posts/${slug || '你填的地址'}/ · 只用小写字母、数字和连字符`
                }
                {...input('slug')}
              />
              <Field
                label="正文（Markdown）"
                kind="body"
                limit={100_000}
                {...input('bodyMarkdown')}
              />
            </div>
            <Actions
              controller={controller}
              state={state}
              blocked={found !== undefined}
              backupFailed={backupFailed}
              authUrl={authUrl}
              onDeleted={leave}
            >
              <button
                type="button"
                className={`${styles.button} ${styles.wideOnly}`}
                disabled={!canPreview}
                onClick={preview}
              >
                预览
              </button>
            </Actions>
          </div>
        </div>
      </div>
      {/* Outside, so that the article does not take over the text styles of this page. */}
      {previewing && <PreviewPane state={state} onBack={edit} />}
    </>
  )
}
