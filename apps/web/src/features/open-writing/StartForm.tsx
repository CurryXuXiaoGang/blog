'use client'

import { useRouter } from 'next/navigation'
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import {
  AuthNotice,
  Field,
  fieldProblem,
  isIdentityFailure,
  tooFastProblem,
  useHeading,
  useWriteText,
  writeStyles,
} from '@/features/post-authoring'
import { createAdminApi, type AdminFailure } from '@/lib/admin-api'
import type { FieldError } from '@/lib/api-client'
import { useDocumentTitle } from '@/lib/i18n/DocumentTitle'
import { useI18n } from '@/lib/i18n/LanguageProvider'
import { openWritingText, type OpenWritingKey } from './messages'
import styles from './open-writing.module.css'

const LINKS: Record<string, { key: OpenWritingKey; href: string }> = {
  guidelines: { key: 'linkGuidelines', href: '/write/guidelines' },
  terms: { key: 'linkTerms', href: 'https://curryxu.com/legal/terms' },
  privacy: { key: 'linkPrivacy', href: 'https://curryxu.com/legal/privacy' },
}

/** The refusals this page words itself; the others are worded as on the writing pages. */
const OWN: Record<string, OpenWritingKey> = {
  agreement_required: 'agreementRequired',
  handle_invalid: 'handleInvalid',
  handle_taken: 'handleTaken',
  handle_retired: 'handleRetired',
}

const HANDLE = /^[a-z0-9-]{2,30}$/
const FIELDS = new Set(['name', 'handle', 'bio', 'agreed'])

const wrong = (field: string, code: string): FieldError => ({ field, code, message: '' })

/** Whether the account may fill in the form: it has not started yet. */
type Standing = 'asking' | 'form' | 'owner' | { failure: AdminFailure }

type Props = {
  authUrl: string
  /** The date of the guidelines as they were when the page was asked for. */
  version: string
}

/**
 * The first step of writing: a pen name, a page address, a bio and the agreement. No control has
 * a `name`: submitted before the script runs, nothing typed would go into the address (D24).
 */
export default function StartForm({ authUrl, version }: Props) {
  const api = useMemo(() => createAdminApi(authUrl), [authUrl])
  const router = useRouter()
  const { lang } = useI18n()
  const write = useWriteText()
  const t = (key: OpenWritingKey, values?: Record<string, string | number>) =>
    openWritingText(lang, key, values)
  useDocumentTitle(t('start'))

  const [standing, setStanding] = useState<Standing>('asking')
  const [name, setName] = useState('')
  const [handle, setHandle] = useState('')
  const [bio, setBio] = useState('')
  const [agreed, setAgreed] = useState(false)
  const [shown, setShown] = useState(version)
  const [errors, setErrors] = useState<FieldError[]>([])
  const [failure, setFailure] = useState<AdminFailure | null>(null)
  const [sending, setSending] = useState(false)
  const [slow, setSlow] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [refusals, setRefusals] = useState(0)
  const form = useRef<HTMLFormElement>(null)
  const [headingRef, heading] = useHeading()

  useEffect(() => {
    let current = true
    // Shown only past one second (design.md §6).
    const timer = setTimeout(() => setSlow(true), 1001)
    void api.me().then((result) => {
      if (!current) return
      clearTimeout(timer)
      if (result.ok) {
        if (result.data.isOwner) return setStanding('owner')
        return router.replace('/write')
      }
      const { failure } = result
      setStanding(failure.kind === 'not_started' ? 'form' : { failure })
    })
    return () => {
      current = false
      clearTimeout(timer)
    }
  }, [api, router, attempt])

  // The first field that was refused takes the focus, so that a screen reader says why.
  useEffect(() => {
    if (refusals) form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus()
  }, [refusals])

  function reload() {
    heading.focus()
    setSlow(false)
    setStanding('asking')
    setAttempt((n) => n + 1)
  }

  function refuse(found: FieldError[]) {
    setErrors(found)
    setRefusals((n) => n + 1)
  }

  async function start() {
    if (sending) return
    setFailure(null)
    // What can be seen to be missing without asking; the API judges everything again.
    const missing = [
      ...(name.trim() === '' ? [wrong('name', 'name_length')] : []),
      ...(HANDLE.test(handle) ? [] : [wrong('handle', 'handle_invalid')]),
      ...(agreed ? [] : [wrong('agreed', 'agreement_required')]),
    ]
    if (!agreed) return refuse(missing)
    setErrors([])
    setSending(true)
    const result = await api.startWriting({ name, handle, bio, guidelinesVersion: shown, agreed })
    if (result.ok) return router.replace('/write')
    const refused = result.failure
    if (refused.kind === 'guidelines_changed') {
      // To be read again before it is agreed to; what is sent then is the date of that text.
      setAgreed(false)
      const now = await api.openWriting()
      if (now.ok) setShown(now.data.guidelinesVersion)
    }
    setSending(false)
    // An error about nothing on the form is said like any other failure.
    if (refused.kind === 'validation' && refused.errors.some(({ field }) => FIELDS.has(field))) {
      return refuse(refused.errors)
    }
    if (refused.kind === 'owner_writes') {
      heading.focus()
      return setStanding('owner')
    }
    if (refused.kind === 'writing_stopped') {
      heading.focus()
      return setStanding({ failure: refused })
    }
    setFailure(refused)
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    void start()
  }

  const errorOf = (field: string) => {
    const error = errors.find((each) => each.field === field)
    if (!error) return undefined
    const own = OWN[error.code]
    if (own) return t(own)
    const { key, values } = fieldProblem(error)
    return write(key, values)
  }

  const input = (field: string, value: string, set: (value: string) => void) => {
    const error = errorOf(field)
    return {
      value,
      onEdit: (next: string) => {
        // What was refused is no longer what is in the form.
        setErrors((now) => now.filter((each) => each.field !== field))
        set(next)
      },
      onComposing: () => {},
      ...(error && { error }),
    }
  }

  function said(refused: AdminFailure): string {
    switch (refused.kind) {
      case 'guidelines_changed':
        return t('guidelinesChanged')
      case 'writers_full':
        return t('writersFull')
      case 'start_limit':
        return t('startLimit', { n: Math.max(1, Math.ceil(refused.seconds / 3600)) })
      case 'too_fast': {
        const { key, values } = tooFastProblem(refused.seconds)
        return write(key, values)
      }
      default:
        return t('startFailed')
    }
  }

  const agreementError = errorOf('agreed')
  const unread =
    typeof standing === 'object' && !isIdentityFailure(standing.failure) ? standing : null

  return (
    <div className={`${writeStyles.write} ${styles.page}`}>
      <h1 ref={headingRef} tabIndex={-1} className={styles.title}>
        {t('start')}
      </h1>
      <div role="status">
        {standing === 'asking' && slow && <p className={writeStyles.text}>{write('loading')}</p>}
        {typeof standing === 'object' && (
          <AuthNotice failure={standing.failure} authUrl={authUrl} onRetry={reload} />
        )}
        {unread && (
          <div className={`${writeStyles.card} ${writeStyles.notice}`}>
            <p className={writeStyles.text}>{write('dataFailed')}</p>
            <button type="button" className={writeStyles.button} onClick={reload}>
              {write('retry')}
            </button>
          </div>
        )}
        {standing === 'owner' && (
          <div className={`${writeStyles.card} ${writeStyles.notice}`}>
            <p className={writeStyles.text}>{t('ownerWrites')}</p>
            <a className={writeStyles.textLink} href="/write">
              {t('goWrite')}
            </a>
          </div>
        )}
      </div>
      {standing === 'form' && (
        <form ref={form} className={writeStyles.fields} onSubmit={submit} noValidate>
          <p className={writeStyles.text}>{t('note')}</p>
          <Field label={t('penName')} kind="title" limit={30} {...input('name', name, setName)} />
          <Field
            label={t('pageAddress')}
            kind="slug"
            limit={30}
            hint={t('pageAddressHint')}
            {...input('handle', handle, setHandle)}
          />
          <Field label={t('bio')} kind="summary" limit={100} {...input('bio', bio, setBio)} />
          <div>
            <label className={styles.agree}>
              <input
                type="checkbox"
                checked={agreed}
                aria-invalid={agreementError ? true : undefined}
                aria-describedby={agreementError ? 'agreement-error' : undefined}
                onChange={(event) => {
                  setErrors((now) => now.filter((each) => each.field !== 'agreed'))
                  setAgreed(event.target.checked)
                }}
              />
              <span>
                {t('agreement')
                  .split(/\{(\w+)\}/)
                  .map((part, at) => {
                    const link = at % 2 ? LINKS[part] : undefined
                    // Beside the form, so that what is typed stays.
                    return link ? (
                      <a key={part} href={link.href} target="_blank" rel="noopener">
                        {t(link.key)}
                      </a>
                    ) : (
                      part
                    )
                  })}
              </span>
            </label>
            {agreementError && (
              <p id="agreement-error" className={`${writeStyles.hint} ${writeStyles.error}`}>
                {agreementError}
              </p>
            )}
          </div>
          {failure &&
            (isIdentityFailure(failure) ? (
              <div role="alert">
                <AuthNotice
                  failure={failure}
                  authUrl={authUrl}
                  onRetry={() => void start()}
                  newTab
                />
              </div>
            ) : (
              <div role="alert" className={writeStyles.failure}>
                <p className={writeStyles.text}>{said(failure)}</p>
              </div>
            ))}
          <div>
            <button type="submit" className={writeStyles.primary} aria-disabled={sending}>
              {t('start')}
            </button>
          </div>
        </form>
      )}
    </div>
  )
}
