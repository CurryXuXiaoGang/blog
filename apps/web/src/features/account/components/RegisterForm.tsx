'use client'

import { useState, useRef, useEffect, useTransition, useCallback } from 'react'
import { TextField } from '@/components/form/TextField'
import { PasswordField } from '@/components/form/PasswordField'
import { FormAlert } from '@/components/form/FormAlert'
import { validateRegister, AGREEMENT_REQUIRED_MESSAGE } from '@/features/account/validation'
import { sendCodeAction } from '@/features/account/actions/send-code'
import { registerAction } from '@/features/account/actions/register'
import { useCooldown } from './useCooldown'
import styles from './account-form.module.css'

type AgreementHint = { anchor: 'code' | 'submit' }

interface RegisterFormProps {
  next?: string
}

export function RegisterForm({ next }: RegisterFormProps) {
  const { secondsLeft, label: cooldownLabel, start: startCooldown } = useCooldown()

  const [email, setEmail] = useState('')
  const [code, setCode] = useState('')
  const [nickname, setNickname] = useState('')
  const [password, setPassword] = useState('')
  const [agreed, setAgreed] = useState(false)

  // Per-field errors from client-side validation
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<string, string>>>({})

  // Agreement hint: shown directly below the button row ('code') or below the
  // label row ('submit'). A new object on every failure keeps future effects fresh.
  const [agreementHint, setAgreementHint] = useState<AgreementHint | null>(null)

  // Server-side email error from sendCode (409 → field:'email')
  const [emailServerError, setEmailServerError] = useState<{
    message: string
    suggestLogin?: boolean
  } | null>(null)

  // Form-level error from register or sendCode non-field failures
  const [formError, setFormError] = useState<string | null>(null)

  // Success notice shown after code is sent
  const [codeSentMessage, setCodeSentMessage] = useState<string | null>(null)

  // Live region: only changes twice per send cycle (start + end of countdown)
  const [liveMessage, setLiveMessage] = useState('')
  const wasCountingRef = useRef(false)

  // Double-click guard for register (ref-only; button stays enabled per spec)
  const submittingRef = useRef(false)
  const [isPending, startTransition] = useTransition()

  // Guard against concurrent sendCode calls; button stays enabled per spec
  const sendingRef = useRef(false)
  const [isSending, setIsSending] = useState(false)

  // Ref for checkbox focus
  const checkboxRef = useRef<HTMLInputElement>(null)

  // Ref for the agree row; needed by the post-render scroll effect
  const agreeRowRef = useRef<HTMLDivElement>(null)

  // When countdown ends: update live region (second and final change)
  useEffect(() => {
    if (wasCountingRef.current && secondsLeft === 0) {
      setLiveMessage('')
      wasCountingRef.current = false
    }
  }, [secondsLeft])

  // Reset double-click guard when transition ends
  useEffect(() => {
    if (!isPending) {
      submittingRef.current = false
    }
  }, [isPending])

  // Scroll runs after render so the hint insertion (≈40 px) is already in the DOM.
  useEffect(() => {
    if (!agreementHint) return
    const behavior = window.matchMedia('(prefers-reduced-motion: reduce)').matches
      ? 'auto'
      : 'smooth'
    checkboxRef.current?.focus({ preventScroll: true })
    agreeRowRef.current?.scrollIntoView({ block: 'nearest', behavior })
  }, [agreementHint])

  const handleSendCode = useCallback(async () => {
    // Clear previous state
    setFieldErrors({})
    setEmailServerError(null)
    setFormError(null)
    setCodeSentMessage(null)
    setAgreementHint(null)

    // Client-side: agreed must be checked first (no network call involved)
    if (!agreed) {
      setAgreementHint({ anchor: 'code' })
      return
    }

    // Guard concurrent network calls (button remains enabled per spec)
    if (sendingRef.current) return
    sendingRef.current = true

    setIsSending(true)
    try {
      const result = await sendCodeAction({ email, agreed })

      if (result.ok) {
        setCodeSentMessage('验证码已发送，请查收邮件（可能在垃圾邮件里）')
        // First live region change: announce code sent (concise for screen readers)
        setLiveMessage('验证码已发送')
        wasCountingRef.current = true
        startCooldown(result.resendAfterSeconds)
      } else {
        if (result.field === 'agreed') {
          setAgreementHint({ anchor: 'code' })
        } else if (result.field === 'email') {
          setEmailServerError({ message: result.message, suggestLogin: result.suggestLogin })
        } else {
          setFormError(result.message)
        }

        // Enter cooldown if retryAfterSeconds is in 1–60 range
        if (result.retryAfterSeconds !== undefined) {
          startCooldown(result.retryAfterSeconds)
        }
      }
    } finally {
      setIsSending(false)
      sendingRef.current = false
    }
  }, [agreed, email, startCooldown])

  function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()

    // Clear previous state
    setFieldErrors({})
    setEmailServerError(null)
    setFormError(null)
    setAgreementHint(null)

    // Client-side validation (agreed first per validateRegister ordering)
    if (!agreed) {
      setAgreementHint({ anchor: 'submit' })
      return
    }

    const validationError = validateRegister({ agreed, email, code, nickname, password })
    if (validationError) {
      // Why: 'agreed' is handled via agreementHint, not fieldErrors
      if (validationError.field !== 'agreed') {
        setFieldErrors({ [validationError.field]: validationError.message })
      }
      // Focus the errored field
      switch (validationError.field) {
        case 'email': {
          const el = document.getElementById('email') as HTMLInputElement | null
          el?.focus()
          break
        }
        case 'code': {
          const el = document.getElementById('code') as HTMLInputElement | null
          el?.focus()
          break
        }
        case 'nickname': {
          const el = document.getElementById('nickname') as HTMLInputElement | null
          el?.focus()
          break
        }
        case 'password': {
          const el = document.getElementById('password') as HTMLInputElement | null
          el?.focus()
          break
        }
      }
      return
    }

    // Double-click guard
    if (submittingRef.current) return
    submittingRef.current = true

    startTransition(async () => {
      const result = await registerAction({ email, code, nickname, password, agreed, next })
      if (result?.ok === false) {
        if (result.field === 'nickname') {
          setFieldErrors({ nickname: result.message })
          const el = document.getElementById('nickname') as HTMLInputElement | null
          el?.focus()
        } else {
          setFormError(result.message)
        }
        submittingRef.current = false
      }
    })
  }

  // Build computed error values
  const emailError = emailServerError?.message ?? fieldErrors['email']
  const codeError = fieldErrors['code']
  const nicknameError = fieldErrors['nickname']
  const passwordError = fieldErrors['password']

  // "去登录" link href respects the next param
  const loginHref = next ? `/login?next=${encodeURIComponent(next)}` : '/login'

  return (
    <div className={styles.container}>
      {/* Live region: announces only twice (send start + countdown end) */}
      <div role="status" aria-live="polite" aria-atomic="true" className={styles.srOnly}>
        {liveMessage}
      </div>

      {formError && <FormAlert tone="danger">{formError}</FormAlert>}

      {codeSentMessage && !formError && <p className={styles.successNotice}>{codeSentMessage}</p>}

      <form className={styles.form} onSubmit={handleSubmit}>
        <TextField
          id="email"
          label="邮箱"
          type="email"
          value={email}
          onChange={setEmail}
          error={emailError}
          autoComplete="email"
        />

        {emailServerError?.suggestLogin && (
          <a href={loginHref} className={styles.suggestLoginLink}>
            去登录
          </a>
        )}

        <div className={styles.codeRow}>
          <div className={styles.codeField}>
            <TextField
              id="code"
              label="验证码"
              type="text"
              value={code}
              onChange={setCode}
              error={codeError}
              autoComplete="one-time-code"
            />
          </div>
          {/* aria-disabled, not disabled: a disabled button drops focus to BODY in Chromium */}
          <button
            type="button"
            onClick={() => {
              if (secondsLeft > 0) return
              void handleSendCode()
            }}
            aria-disabled={secondsLeft > 0 || undefined}
            className={styles.getCodeButton}
          >
            {isSending ? '发送中…' : cooldownLabel}
          </button>
        </div>

        {agreementHint?.anchor === 'code' && (
          <div id="agreement-hint">
            <FormAlert tone="danger">{AGREEMENT_REQUIRED_MESSAGE}</FormAlert>
          </div>
        )}

        <TextField
          id="nickname"
          label="昵称"
          value={nickname}
          onChange={setNickname}
          error={nicknameError}
          autoComplete="nickname"
        />

        <PasswordField
          id="password"
          label="密码"
          value={password}
          onChange={setPassword}
          error={passwordError}
          autoComplete="new-password"
        />

        <div ref={agreeRowRef} className={styles.agreeRow}>
          <label className={styles.agreeLabel} data-invalid={agreementHint ? 'true' : undefined}>
            <input
              ref={checkboxRef}
              type="checkbox"
              checked={agreed}
              onChange={(e) => {
                setAgreed(e.target.checked)
                if (e.target.checked) setAgreementHint(null)
              }}
              aria-invalid={agreementHint ? true : undefined}
              aria-describedby={agreementHint ? 'agreement-hint' : undefined}
            />
            <span>
              我已阅读并同意
              <a href="/legal/terms" target="_blank" rel="noopener noreferrer">
                《用户协议》
              </a>
              和
              <a href="/legal/privacy" target="_blank" rel="noopener noreferrer">
                《隐私政策》
              </a>
            </span>
          </label>
          {agreementHint?.anchor === 'submit' && (
            <div id="agreement-hint">
              <FormAlert tone="danger">{AGREEMENT_REQUIRED_MESSAGE}</FormAlert>
            </div>
          )}
        </div>

        <button type="submit" className={styles.submitButton}>
          注册并登录
        </button>
      </form>
    </div>
  )
}
