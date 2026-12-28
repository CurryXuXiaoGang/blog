'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { createAdminApi, type AdminFailure, type PostFields } from '@/lib/admin-api'
import type { AdminPost } from '@/lib/api-client'
import AuthNotice, { isIdentityFailure } from './AuthNotice'
import Field from './Field'
import { createSaveController, type SaveController, type SaveState } from './saveController'
import SaveStatus, { SaveFailure } from './SaveStatus'
import styles from './write.module.css'

type View =
  | { kind: 'loading' }
  | { kind: 'failed'; failure: AdminFailure }
  | { kind: 'editing'; controller: SaveController; state: SaveState }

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

  useEffect(() => {
    let current = true
    let controller: SaveController | undefined
    // Shown only past one second (design.md §6).
    const timer = setTimeout(() => setSlow(true), 1001)

    function edit(postId: string, post: AdminPost | null) {
      let marked = !post
      let touched = false
      const opened = createSaveController({
        api,
        id: postId,
        post,
        newId: () => crypto.randomUUID(),
        onIdChange(_, newId) {
          postId = newId
          setAddress(newId, true)
        },
        onChange(state) {
          touched = true
          if (marked && state.post) {
            marked = false
            setAddress(postId, false)
          }
          setView({ kind: 'editing', controller: opened, state })
        },
      })
      controller = opened
      setView({ kind: 'editing', controller: opened, state: opened.state })
      return { untouched: () => !touched, close: () => opened.dispose() }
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
      editing.close()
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
        edit(id, result.data)
      } else if (isNew && result.failure.kind === 'not_found') {
        edit(id, null)
      } else {
        setView({ kind: 'failed', failure: result.failure })
      }
    }

    void open().finally(() => clearTimeout(timer))
    return () => {
      current = false
      clearTimeout(timer)
      controller?.dispose()
    }
  }, [api, attempt])

  const reload = useCallback(() => {
    setView({ kind: 'loading' })
    setSlow(false)
    setAttempt((n) => n + 1)
  }, [])

  if (view.kind === 'editing') {
    return <EditForm controller={view.controller} state={view.state} authUrl={authUrl} />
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

type FormProps = { controller: SaveController; state: SaveState; authUrl: string }

function EditForm({ controller, state, authUrl }: FormProps) {
  const { fields, failure, post } = state
  const status = post?.status ?? 'draft'
  const saveLabel = status === 'draft' ? '保存草稿' : '保存修改'
  const errors = failure?.kind === 'validation' ? failure.errors : []
  const save = () => void controller.flush()

  const input = (name: keyof PostFields) => ({
    value: fields[name],
    error: errors.find(({ field }) => field === name)?.message,
    // The controller's fields, not those of this render: two events can come before the next one.
    onEdit: (value: string) => controller.edit({ ...controller.state.fields, [name]: value }),
    onComposing: controller.setComposing,
  })

  return (
    <div className={styles.write}>
      <div className={styles.head}>
        <h1 className={styles.title}>{status === 'published' ? '修改已发布的文章' : '编辑文章'}</h1>
        <SaveStatus state={state} />
      </div>
      <div className={styles.edit}>
        <div className={styles.fields}>
          <Field label="标题" kind="title" limit={120} {...input('title')} />
          <Field label="摘要" kind="summary" limit={300} {...input('summary')} />
          <Field
            label="地址"
            kind="slug"
            limit={200}
            hint={`blog.curryxu.com/posts/${fields.slug.trim() || '你填的地址'}/ · 只用小写字母、数字和连字符`}
            {...input('slug')}
          />
          <Field label="正文（Markdown）" kind="body" limit={100_000} {...input('bodyMarkdown')} />
        </div>
        <div className={`${styles.card} ${styles.actions}`}>
          {failure && (
            <SaveFailure failure={failure} saveLabel={saveLabel} authUrl={authUrl} onRetry={save} />
          )}
          <button type="button" className={styles.button} onClick={save}>
            {saveLabel}
          </button>
          <p className={styles.hint}>
            {status === 'published'
              ? '自动保存和“保存修改”都不会让读者看到'
              : '停止打字几秒后会自动保存'}
          </p>
        </div>
      </div>
    </div>
  )
}
