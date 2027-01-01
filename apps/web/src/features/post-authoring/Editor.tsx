'use client'

import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useReducer,
  useRef,
  useState,
  type ComponentProps,
  type RefObject,
} from 'react'
import {
  createAdminApi,
  type AdminApi,
  type AdminFailure,
  type AdminPost,
  type AdminResult,
  type PostFields,
} from '@/lib/admin-api'
import type { AdminMe } from '@/lib/api-client'
import { formatDateTime } from '@/lib/dates'
import type { Lang } from '@/lib/i18n/lang'
import Actions from './Actions'
import AuthNotice, { isIdentityFailure } from './AuthNotice'
import {
  applyScope,
  awaitBackupScope,
  backupsOf,
  discardBackup,
  isOwnerOnlyApi,
  keepBackup,
  type StoredBackup,
} from './backup'
import BylineNote, { penNameOf, type ProfileRead } from './BylineNote'
import ConflictPanel from './ConflictPanel'
import DeletedPanel from './DeletedPanel'
import DiscardButton from './DiscardButton'
import Field from './Field'
import ImagePanel from './ImagePanel'
import { IsOwner } from './isOwner'
import LanguageField from './LanguageField'
import { installLeaveGuard } from './leaveGuard'
import { fieldProblem } from './reasons'
import PreviewPane from './PreviewPane'
import ReviewNote from './ReviewNote'
import {
  actionErrors,
  BLANK,
  createSaveController,
  fillFrom,
  isBlank,
  isDeleted,
  isPending,
  OPTIONAL,
  same,
  type SaveController,
  type SaveState,
} from './saveController'
import SaveStatus, { Notice, SaveFailure } from './SaveStatus'
import StatusBadge from './StatusBadge'
import TagField from './TagField'
import { focusHeading, useHeading, type Heading } from './useHeading'
import { useWide } from './useWide'
import { useWriteText } from './useWriteText'
import styles from './write.module.css'

type View =
  | { kind: 'loading' }
  | { kind: 'failed'; failure: AdminFailure }
  | {
      kind: 'editing'
      controller: SaveController
      state: SaveState
      /** Unsaved content from before; until the author chooses, nothing can be changed. */
      found: FoundBackup[]
      /** Goes back to the list with nothing kept, once the draft is deleted or given up. */
      leave(): void
    }

type FoundBackup = {
  key: string
  title: string
  /** The backup's, else the post's, which restoring it would keep. */
  language?: Lang
  changedAt: string
  restore(): void
  discard(): void
}

/**
 * The post named in the address. Read from the window, not passed by the page: after going back
 * to this page, Next shows it as it was first served, before the address got its id.
 */
function readAddress() {
  const query = new URLSearchParams(window.location.search)
  return { id: query.get('id'), isNew: query.get('new') === '1', copy: query.get('copy') }
}

/**
 * `new=1` says the post is not on the server yet; reloading keeps the id either way. `copy` is the
 * backup the author picked in the list, until they have chosen what to do with it.
 */
function setAddress(id: string, isNew: boolean, copy: string | null = null) {
  const query = `id=${id}${isNew ? '&new=1' : ''}${copy ? `&copy=${encodeURIComponent(copy)}` : ''}`
  window.history.replaceState(null, '', `/write/edit?${query}`)
}

/** Reads the post, or starts a new one, and then saves what is typed into it. */
export default function Editor({ authUrl }: { authUrl: string }) {
  const api = useMemo(() => createAdminApi(authUrl), [authUrl])
  const [view, setView] = useState<View>({ kind: 'loading' })
  const [slow, setSlow] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [backupFailed, setBackupFailed] = useState(false)
  /** Known before the form is there. An API from before other writers knows only the owner. */
  const [isOwner, setIsOwner] = useState(true)
  const [headingRef, heading] = useHeading()
  const t = useWriteText()
  /** Whether images are still on their way, or failed and are waiting for the author. */
  const pendingUploadsRef = useRef(() => false)
  /** Whether a tag is typed and not added yet. */
  const pendingTagRef = useRef(() => false)
  // Through a ref: the guard is installed with the controller, which a new language must not remake.
  const leaveQuestionRef = useRef('')
  const leaveQuestion = t('leaveQuestion')
  useEffect(() => {
    leaveQuestionRef.current = leaveQuestion
  }, [leaveQuestion])

  useEffect(() => {
    let current = true
    let close = () => {}
    // Shown only past one second (design.md §6).
    const timer = setTimeout(() => setSlow(true), 1001)

    function edit(
      postId: string,
      post: AdminPost | null,
      backups: StoredBackup[] = [],
      gone = false,
    ) {
      let marked = !post
      let touched = false
      let left = false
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
          setView({ kind: 'editing', controller: opened, state, found: [], leave })
        },
      })
      function leave() {
        // The post is given up, and its images with it.
        left = true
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
      const removeGuard = installLeaveGuard(
        () =>
          opened.state.dirty || (!left && (pendingUploadsRef.current() || pendingTagRef.current())),
        () => leaveQuestionRef.current,
      )
      close = () => {
        removeGuard()
        keeper.close()
        opened.dispose()
      }
      function restore(backup: StoredBackup) {
        keeper.adopt(backup)
        opened.restore(backup.data)
      }
      const picked = backups.find(({ copy }) => copy === readAddress().copy)
      const first = picked ?? backups[0]
      if (gone && first) {
        // Not a choice to make: there is nothing else to show. Another one stays for the next time.
        restore(first)
        return { untouched: () => false, keep: () => keeper.changed() }
      }
      /** About the one picked in the list, or else about each there is. */
      function ask(stored: StoredBackup[]) {
        const asked = picked ? stored.filter(({ copy }) => copy === picked.copy) : stored
        const found = asked.map((backup) => ({
          key: backup.copy,
          title: backup.data.title,
          language: backup.data.language ?? post?.language,
          changedAt: backup.data.changedAt,
          restore() {
            setAddress(postId, marked)
            restore(backup)
          },
          discard() {
            discardBackup(backup)
            const left = unsaved(postId, post)
            // Still there if its page has written on meanwhile: then it asks about that.
            if (!left.some(({ copy }) => copy === backup.copy)) setAddress(postId, marked)
            ask(left)
          },
        }))
        setView({ kind: 'editing', controller: opened, state: opened.state, found, leave })
      }
      ask(backups)
      return { untouched: () => !touched, keep: () => keeper.changed() }
    }

    /** What is kept of this post on this device, unless the server has just that. */
    function unsaved(id: string, post: AdminPost | null) {
      return backupsOf(id).filter((backup) => {
        // What the server did not report cannot be called the same as in the backup.
        if (post && OPTIONAL.some((name) => backup.data[name] && post[name] === undefined)) {
          return true
        }
        if (!same(fillFrom(backup.data, post), post ?? BLANK)) return true
        discardBackup(backup)
        return false
      })
    }

    /**
     * Nobody writes before it is known who they are: what is typed is then kept under their own
     * account, or not at all. False, with the reason on the page, when that cannot be told.
     */
    function confirmed(account: AdminResult<AdminMe>) {
      applyScope(account)
      setIsOwner(!account.ok || account.data.isOwner)
      if (account.ok || isOwnerOnlyApi(account.failure)) return true
      const { failure } = account
      setView({
        kind: 'failed',
        failure: isIdentityFailure(failure) ? failure : { kind: 'auth_unavailable' },
      })
      return false
    }

    async function start(newId: string) {
      const account = await api.me()
      if (!current || !confirmed(account)) return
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
      const { id, isNew, copy } = readAddress()
      awaitBackupScope()
      if (!id) {
        const newId = crypto.randomUUID()
        setAddress(newId, true)
        return start(newId)
      }
      const [account, result] = await Promise.all([api.me(), api.get(id)])
      if (!current || !confirmed(account)) return
      if (result.ok) {
        if (isNew) setAddress(id, false, copy)
        edit(id, result.data, unsaved(id, result.data))
      } else if (isNew && result.failure.kind === 'not_found') {
        edit(id, null, unsaved(id, null))
      } else if (result.failure.kind === 'not_found' && backupsOf(id).length > 0) {
        edit(id, null, backupsOf(id), true)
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
    heading.focus()
  }, [heading])

  // The form comes with a title of its own, in the place of the one that has the focus.
  const editing = view.kind === 'editing'
  useEffect(() => {
    if (editing && attempt > 0) focusHeading(headingRef.current, true)
  }, [editing, attempt, headingRef])

  if (view.kind === 'editing') {
    const { controller, state, found, leave } = view
    return (
      <IsOwner value={isOwner}>
        <EditForm
          controller={controller}
          state={state}
          found={found}
          leave={leave}
          backupFailed={backupFailed}
          authUrl={authUrl}
          api={api}
          pendingUploadsRef={pendingUploadsRef}
          pendingTagRef={pendingTagRef}
          headingRef={headingRef}
          heading={heading}
        />
      </IsOwner>
    )
  }
  return (
    <div className={styles.write}>
      <div className={styles.head}>
        <h1 ref={headingRef} tabIndex={-1} className={styles.title}>
          {t('editPost')}
        </h1>
      </div>
      <div role="status">
        {view.kind === 'loading' && slow && <p className={styles.text}>{t('loading')}</p>}
        {view.kind === 'failed' && (
          <LoadFailure failure={view.failure} authUrl={authUrl} onRetry={reload} />
        )}
      </div>
    </div>
  )
}

type LoadFailureProps = { failure: AdminFailure; authUrl: string; onRetry(): void }

function LoadFailure({ failure, authUrl, onRetry }: LoadFailureProps) {
  const t = useWriteText()
  if (isIdentityFailure(failure)) {
    return <AuthNotice failure={failure} authUrl={authUrl} onRetry={onRetry} />
  }
  // An id the API does not even accept names no post either.
  const missing = failure.kind === 'not_found' || failure.kind === 'validation'
  return (
    <div className={`${styles.card} ${styles.notice}`}>
      <p className={styles.text}>{t(missing ? 'postMissing' : 'postFailed')}</p>
      {missing ? (
        <a className={styles.textLink} href="/write">
          {t('backToList')}
        </a>
      ) : (
        <button type="button" className={styles.button} onClick={onRetry}>
          {t('retry')}
        </button>
      )}
    </div>
  )
}

/** Asks what to do with unsaved content from before, once for each that is stored. */
function BackupPrompt(props: Omit<FoundBackup, 'key'>) {
  const { title, language, changedAt, restore, discard } = props
  const textId = useId()
  const t = useWriteText()
  return (
    <div className={styles.tip}>
      <p id={textId} role="alert" className={styles.text}>
        {t('backupFound', { time: formatDateTime(changedAt) })}
      </p>
      <div className={styles.choices}>
        <button type="button" className={styles.button} aria-describedby={textId} onClick={restore}>
          {t('restore')}
        </button>
        <DiscardButton title={title} language={language} describedBy={textId} onDiscard={discard}>
          {t('discard')}
        </DiscardButton>
      </div>
    </div>
  )
}

type FormProps = {
  controller: SaveController
  state: SaveState
  found: FoundBackup[]
  leave(): void
  backupFailed: boolean
  authUrl: string
  api: AdminApi
  pendingUploadsRef: ComponentProps<typeof ImagePanel>['pendingRef']
  pendingTagRef: ComponentProps<typeof TagField>['pendingRef']
  headingRef: RefObject<HTMLHeadingElement | null>
  heading: Heading
}

/** The tags to pick from, read once; null when they could not be. None are offered meanwhile. */
function useUsedTags(api: AdminApi) {
  const [used, setUsed] = useState<string[] | null>([])
  useEffect(() => {
    let current = true
    void api.tags().then((result) => {
      if (current) setUsed(result.ok ? result.data.items : null)
    })
    return () => {
      current = false
    }
  }, [api])
  return used
}

/** The author's profile, read once for all that depends on it. */
function useProfile(api: AdminApi) {
  const [profile, setProfile] = useState<ProfileRead>(null)
  useEffect(() => {
    let current = true
    void api.profile().then((read) => {
      if (current) setProfile(read)
    })
    return () => {
      current = false
    }
  }, [api])
  return profile
}

function EditForm(props: FormProps) {
  const { controller, state, found, leave, backupFailed, authUrl, headingRef, heading } = props
  const { api, pendingUploadsRef, pendingTagRef } = props
  const bodyRef = useRef<HTMLTextAreaElement>(null)
  const { fields, dirty, failure, post, conflict, gone } = state
  const [previewing, setPreviewing] = useState(false)
  const [refusedBlank, setRefusedBlank] = useState(false)
  /** A confirmation about what readers get is open: the body stays as it is meanwhile. */
  const [confirming, setConfirming] = useState(false)
  const wide = useWide()
  const t = useWriteText()
  const usedTags = useUsedTags(api)
  const profile = useProfile(api)
  /** Typed tag text would add a tag: there is something to publish. */
  const [tagPending, setTagPending] = useState(false)
  /** The author has to choose about unsaved content first. */
  const asking = found.length > 0
  const published = post?.status === 'published'
  /** The site owner decides on what is here, so it stays as it was submitted. */
  const pending = isPending(post)
  const readOnly = asking || state.deleting || pending
  const errors = [...(failure?.kind === 'validation' ? failure.errors : []), ...actionErrors(state)]
  const slug = fields.slug.trim()
  const moving = published && slug && post.publicSlug && slug !== post.publicSlug

  const blank = isBlank(fields)

  function saveAsNew() {
    setRefusedBlank(blank)
    void controller.saveAsNew()
  }

  /** Shown at once and as it is here; the save only adds the reading time. */
  function preview() {
    // While it waits it takes no save.
    if (!pending) void controller.flush()
    setPreviewing(true)
  }
  const edit = () => setPreviewing(false)

  /** On a wide screen; there the button that led to the preview gets the focus back. */
  const previewButton = useRef<HTMLButtonElement>(null)
  const [returned, giveBack] = useReducer((n: number) => n + 1, 0)
  useEffect(() => {
    if (returned) previewButton.current?.focus()
  }, [returned])
  function back() {
    edit()
    giveBack()
  }

  /** Submitting came upon a return not seen here, or upon the post waiting already. */
  const noteRef = useRef<HTMLDivElement>(null)
  const [stopped, goToNote] = useReducer((n: number) => n + 1, 0)
  // Once the dialog is closed, which gives the focus back to the button.
  useEffect(() => {
    if (stopped) noteRef.current?.focus()
  }, [stopped])

  type TextField = Exclude<keyof PostFields, 'tags' | 'language'>
  const errorOf = (name: keyof PostFields) => {
    const error = errors.find(({ field }) => field === name)
    if (!error) return undefined
    // Nothing the author typed is wrong: the radios hold only values the page put there.
    if (name === 'language') return t('serverBroke')
    const { key, values } = fieldProblem(error)
    return t(key, values)
  }

  const input = (name: TextField) => ({
    value: fields[name],
    language: fields.language,
    error: errorOf(name),
    readOnly,
    // The controller's fields, not those of this render: two events can come before the next one.
    onEdit: (value: string) => controller.edit({ ...controller.state.fields, [name]: value }),
    onComposing: controller.setComposing,
  })

  // Like everything else but the choice the author has to make first.
  const canPreview = !asking && !gone

  return (
    <>
      <div className={styles.write}>
        {/* First in both views, so that it stays where it is. */}
        <div className={`${styles.choices} ${styles.tabs}`}>
          <button type="button" className={styles.button} aria-pressed={!previewing} onClick={edit}>
            {t('edit')}
          </button>
          <button
            type="button"
            className={styles.button}
            aria-pressed={previewing}
            disabled={!canPreview}
            onClick={preview}
          >
            {t('preview')}
          </button>
        </div>
        {/* In the preview, the title of the article is the only h1. */}
        {!previewing && (
          <div className={styles.head}>
            <div className={styles.titleLine}>
              <h1 ref={headingRef} tabIndex={-1} className={styles.title}>
                {t(published ? 'editPublished' : 'editPost')}
              </h1>
              {post?.status === 'unpublished' && <StatusBadge status={post.status} />}
            </div>
            {/* On a narrow screen it is by the buttons at the bottom. */}
            {wide && <SaveStatus state={state} />}
          </div>
        )}
        {/* Hidden, not taken away: the inputs keep their caret and what can be undone. */}
        <div hidden={previewing}>
          <ReviewNote
            ref={noteRef}
            // While the author has to choose, about the version they have not seen.
            review={(conflict?.theirs ?? post)?.review}
            stopped={state.withheld === 'returned' && !gone}
            // In the preview it is hidden, which is not shown.
            onShown={previewing ? undefined : controller.reasonShown}
          />
          {found.map(({ key, title, language, changedAt, restore, discard }) => (
            <BackupPrompt
              key={key}
              title={title}
              language={language}
              changedAt={changedAt}
              restore={() => {
                heading.focus()
                restore()
              }}
              discard={() => {
                discard()
                heading.rescue()
              }}
            />
          ))}
          {gone && (
            <DeletedPanel
              title={fields.title}
              language={fields.language}
              onSaveAsNew={saveAsNew}
              onAbandon={() => {
                controller.abandon()
                leave()
              }}
            />
          )}
          {gone && blank && refusedBlank && (
            <div className={styles.recreating}>
              <Notice>{t('writeBeforeSaving')}</Notice>
            </div>
          )}
          {gone && failure && !isDeleted(failure) && (
            <div className={styles.recreating}>
              <SaveFailure
                failure={failure}
                // Not the autosave wording: a deleted draft is not saved again by itself.
                what="saveFailed"
                button={t('saveAsNew')}
                authUrl={authUrl}
                onRetry={() => {
                  heading.focus()
                  saveAsNew()
                }}
              />
            </div>
          )}
          {conflict && (
            <ConflictPanel
              mine={state.languageNeverSeen ? { ...fields, language: undefined } : fields}
              theirs={conflict.theirs}
              onMine={() => {
                heading.focus()
                void controller.resolveMine()
              }}
              onTheirs={() => {
                heading.focus()
                controller.resolveTheirs()
              }}
            />
          )}
          {published && (dirty || post.hasUnpublishedChanges) && (
            <div className={styles.tip}>
              <p className={styles.text}>{t('oldContentShown')}</p>
            </div>
          )}
          <div className={styles.edit}>
            <div className={styles.fields}>
              <LanguageField
                // A stand-in is in the fields while none was ever reported (design D19).
                value={state.languageNeverSeen ? undefined : fields.language}
                disabled={readOnly}
                {...(errorOf('language') && { error: errorOf('language')! })}
                // Said to be picked: over an unknown value, 中文 is a choice too (design D20).
                onChange={(language) =>
                  controller.edit({ ...controller.state.fields, language }, 'language')
                }
              />
              <Field label={t('fieldTitle')} kind="title" limit={120} {...input('title')} />
              <Field label={t('fieldSummary')} kind="summary" limit={300} {...input('summary')} />
              <TagField
                value={fields.tags}
                current={() => controller.state.fields.tags}
                onPending={setTagPending}
                pendingRef={pendingTagRef}
                used={usedTags}
                readOnly={readOnly}
                {...(errorOf('tags') && { error: errorOf('tags')! })}
                onEdit={(tags) => controller.edit({ ...controller.state.fields, tags })}
              />
              <Field
                label={t('fieldSlug')}
                kind="slug"
                limit={200}
                hint={
                  moving
                    ? t('addressMoves', { slug: post.publicSlug! })
                    : t('addressHint', { slug: slug || t('yourAddress') })
                }
                {...input('slug')}
              />
              <Field
                label={t('bodyLabel')}
                kind="body"
                limit={100_000}
                inputRef={bodyRef}
                {...input('bodyMarkdown')}
                tools={
                  <ImagePanel
                    api={api}
                    authUrl={authUrl}
                    inputRef={bodyRef}
                    body={fields.bodyMarkdown}
                    language={fields.language}
                    currentBody={() => controller.state.fields.bodyMarkdown}
                    readOnly={readOnly}
                    waiting={pending}
                    held={confirming}
                    pendingRef={pendingUploadsRef}
                    onComposing={controller.setComposing}
                  />
                }
              />
              <BylineNote profile={profile} />
            </div>
            <Actions
              controller={controller}
              state={state}
              blocked={asking}
              tagPending={tagPending}
              penName={penNameOf(profile)}
              backupFailed={backupFailed}
              authUrl={authUrl}
              onDeleted={leave}
              heading={heading}
              onConfirming={setConfirming}
              onActed={() => {
                if (controller.state.withheld) goToNote()
              }}
            >
              <button
                ref={previewButton}
                type="button"
                className={`${styles.button} ${styles.wideOnly}`}
                disabled={!canPreview}
                onClick={preview}
              >
                {t('preview')}
              </button>
            </Actions>
          </div>
        </div>
      </div>
      {/* Outside, so that the article does not take over the text styles of this page. */}
      {previewing && <PreviewPane state={state} authUrl={authUrl} onBack={back} />}
    </>
  )
}
