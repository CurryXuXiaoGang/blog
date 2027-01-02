'use client'

import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { createAdminApi, type AdminFailure } from '@/lib/admin-api'
import type { OwnProfile, ProfileInput } from '@/lib/api-client'
import AuthNotice, { isIdentityFailure } from './AuthNotice'
import Field from './Field'
import { installLeaveGuard } from './leaveGuard'
import type { WriteKey } from './messages'
import { fieldProblem } from './reasons'
import { SaveFailure } from './SaveStatus'
import { useHeading } from './useHeading'
import { useWriteText } from './useWriteText'
import styles from './write.module.css'

/** Reading it failed for a reason that trying again does not change. */
const NOTHING_TO_EDIT: Partial<Record<AdminFailure['kind'], WriteKey>> = {
  profiles_off: 'pageMissing',
  profile_missing: 'profileMissing',
}

const same = (a: ProfileInput, b: ProfileInput) => a.name === b.name && a.bio === b.bio

/** What the author filled in last: what waits or was returned, or else what readers see. */
const filled = ({ name, bio, proposal }: OwnProfile): ProfileInput =>
  proposal ? { name: proposal.name, bio: proposal.bio } : { name, bio }

/**
 * Whether readers see what is in the form, if not: nothing for the site owner, nor with an API from
 * before these fields. Announced when a save changes it.
 */
function Standing({ profile }: { profile: OwnProfile }) {
  const t = useWriteText()
  const { name, proposal, isPublic, awaitsFirstPost } = profile
  const waiting = () => {
    if (!isPublic) return t('changeWaiting')
    return proposal?.name === name ? t('bioWaiting') : t('nameWaiting', { name })
  }
  return (
    <div aria-live="polite">
      {proposal?.state === 'returned' ? (
        <div className={styles.tip}>
          <h2 className={styles.noteTitle}>{t('reviewReturned')}</h2>
          <p className={`${styles.text} ${styles.reason}`}>{proposal.reason}</p>
        </div>
      ) : (
        (proposal || awaitsFirstPost) && (
          <div className={styles.tip}>
            <p className={styles.text}>{proposal ? waiting() : t('awaitsFirstPost')}</p>
          </div>
        )
      )}
    </div>
  )
}

/**
 * The author's pen name and bio as they filled them in, and whether readers see them. Saved on
 * request, not while typing.
 */
export default function ProfileForm({ authUrl }: { authUrl: string }) {
  const api = useMemo(() => createAdminApi(authUrl), [authUrl])
  const [saved, setSaved] = useState<OwnProfile | null>(null)
  const [fields, setFields] = useState<ProfileInput>({ name: '', bio: '' })
  const [unread, setUnread] = useState<AdminFailure | null>(null)
  const [failure, setFailure] = useState<AdminFailure | null>(null)
  const [saving, setSaving] = useState(false)
  const [slow, setSlow] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [headingRef, heading] = useHeading()
  const t = useWriteText()
  const dirty = saved !== null && !same(fields, filled(saved))

  useEffect(() => {
    let current = true
    // Shown only past one second (design.md §6).
    const timer = setTimeout(() => setSlow(true), 1001)
    void api.profile().then((result) => {
      if (!current) return
      clearTimeout(timer)
      if (!result.ok) return setUnread(result.failure)
      setSaved(result.data)
      setFields(filled(result.data))
    })
    return () => {
      current = false
      clearTimeout(timer)
    }
  }, [api, attempt])

  // Through a ref: the guard stays in place while what it asks about changes.
  const leaving = useRef({ dirty: false, question: '' })
  const question = t('leaveQuestion')
  useEffect(() => {
    leaving.current = { dirty, question }
  }, [dirty, question])
  useEffect(
    () =>
      installLeaveGuard(
        () => leaving.current.dirty,
        () => leaving.current.question,
      ),
    [],
  )

  function reload() {
    heading.focus()
    setUnread(null)
    setSlow(false)
    setAttempt((n) => n + 1)
  }

  async function save() {
    if (saving) return
    const sent = fields
    setSaving(true)
    setFailure(null)
    const result = await api.saveProfile(sent)
    setSaving(false)
    if (!result.ok) return setFailure(result.failure)
    setSaved(result.data)
    // The server trims and composes; what was typed meanwhile stays.
    setFields((now) => (same(now, sent) ? filled(result.data) : now))
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    void save()
  }

  const errorOf = (name: keyof ProfileInput) => {
    const error =
      failure?.kind === 'validation' && failure.errors.find(({ field }) => field === name)
    if (!error) return {}
    const { key, values } = fieldProblem(error)
    return { error: t(key, values) }
  }

  const input = (name: keyof ProfileInput) => ({
    value: fields[name],
    onEdit: (value: string) => {
      // What was refused is no longer what is in the form.
      setFailure(null)
      setFields((now) => ({ ...now, [name]: value }))
    },
    onComposing: () => {},
    ...errorOf(name),
  })

  const missing = unread && NOTHING_TO_EDIT[unread.kind]
  const address = `/authors/${saved?.handle}/`

  return (
    <div className={styles.write}>
      <div className={styles.head}>
        <h1 ref={headingRef} tabIndex={-1} className={styles.title}>
          {t('myPage')}
        </h1>
        <a className={styles.button} href="/write">
          {t('backToList')}
        </a>
      </div>
      <div role={saved ? undefined : 'status'}>
        {!saved && !unread && slow && <p className={styles.text}>{t('loading')}</p>}
        {unread && <AuthNotice failure={unread} authUrl={authUrl} onRetry={reload} />}
        {unread && !isIdentityFailure(unread) && (
          <div className={`${styles.card} ${styles.notice}`}>
            <p className={styles.text}>{t(missing ?? 'profileFailed')}</p>
            {!missing && (
              <button type="button" className={styles.button} onClick={reload}>
                {t('retry')}
              </button>
            )}
          </div>
        )}
      </div>
      {saved && saved.isPublic !== undefined && <Standing profile={saved} />}
      {saved && (
        <form className={styles.fields} onSubmit={submit} noValidate>
          <Field
            label={t('fieldName')}
            kind="title"
            limit={30}
            hint={t('nameHint')}
            {...input('name')}
          />
          <Field label={t('fieldBio')} kind="summary" limit={100} {...input('bio')} />
          <div>
            <p className={styles.label}>{t('pageAddress')}</p>
            {saved.isPublic === false ? (
              // Their page answers 404 until a post of theirs is public.
              <p className={styles.text}>blog.curryxu.com{address}</p>
            ) : (
              <a className={styles.textLink} href={address}>
                blog.curryxu.com{address}
              </a>
            )}
          </div>
          {failure &&
            (isIdentityFailure(failure) ? (
              // Beside this tab, so that what is typed here is kept.
              <div role="alert">
                <AuthNotice
                  failure={failure}
                  authUrl={authUrl}
                  onRetry={() => void save()}
                  newTab
                />
              </div>
            ) : (
              <SaveFailure
                failure={failure}
                // Not the autosave wording: nothing here is saved again by itself.
                what="saveFailed"
                button={t('save')}
                authUrl={authUrl}
                onRetry={() => void save()}
              />
            ))}
          <p role="status" className={styles.status}>
            {saving ? t('saving') : failure ? '' : t(dirty ? 'notSaved' : 'allSaved')}
          </p>
          <div>
            <button type="submit" className={styles.primary} aria-disabled={saving}>
              {t('save')}
            </button>
          </div>
        </form>
      )}
    </div>
  )
}
