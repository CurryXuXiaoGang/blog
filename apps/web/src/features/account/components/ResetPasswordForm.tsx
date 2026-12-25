'use client'

import { useState, useRef, useCallback, useEffect, useTransition } from 'react'
import { TextField } from '@/components/form/TextField'
import { PasswordField } from '@/components/form/PasswordField'
import { FormAlert } from '@/components/form/FormAlert'
import { isValidEmail, validateReset, normalizeCode } from '@/features/account/validation'
import { sendResetCodeAction } from '@/features/account/actions/send-reset-code'
import { resetPasswordAction } from '@/features/account/actions/reset-password'
import { RESET_CODE_SENT_MESSAGE } from '@/features/account/reset-copy'
import { useCooldown } from './useCooldown'
import styles from './account-form.module.css'

interface ResetPasswordFormProps {
  next?: string
}

export function ResetPasswordForm({ next }: ResetPasswordFormProps) {
  const { secondsLeft, label: cooldownLabel, start: startCooldown } = useCooldown()

  const [email, setEmail] = useState('')
  const [code, setCode] = useState('')
  const [newPassword, setNewPassword] = useState('')

  const [fieldErrors, setFieldErrors] = useState<Partial<Record<string, string>>>({})

  const [codeSuccessMsg, setCodeSuccessMsg] = useState<string | null>(null)
  const [codeFailureMsg, setCodeFailureMsg] = useState<string | null>(null)

  const [resetFailureMsg, setResetFailureMsg] = useState<string | null>(null)

  const codeGroupRef = useRef<HTMLDivElement>(null)
  const submitGroupRef = useRef<HTMLDivElement>(null)

  // Prompt-sequence counters: incrementing triggers the scroll effect even when
  // the message string hasn't changed (same error appearing twice in a row).
  const [codePromptSeq, setCodePromptSeq] = useState(0)
  const [submitPromptSeq, setSubmitPromptSeq] = useState(0)

  const submittingRef = useRef(false)
  const [isPending, startTransition] = useTransition()

  useEffect(() => {
    if (!isPending) {
      submittingRef.current = false
    }
  }, [isPending])

  // Scroll runs after render so the prompt insertion is already in the DOM.
  // Focus is intentionally left on the clicked button (no focus() call here).
  useEffect(() => {
    if (codePromptSeq === 0) return
    const behavior = window.matchMedia('(prefers-reduced-motion: reduce)').matches
      ? 'auto'
      : 'smooth'
    codeGroupRef.current?.scrollIntoView({ block: 'nearest', behavior })
  }, [codePromptSeq])

  useEffect(() => {
    if (submitPromptSeq === 0) return
    const behavior = window.matchMedia('(prefers-reduced-motion: reduce)').matches
      ? 'auto'
      : 'smooth'
    submitGroupRef.current?.scrollIntoView({ block: 'nearest', behavior })
  }, [submitPromptSeq])

  const [liveMessage, setLiveMessage] = useState('')
  const wasCountingRef = useRef(false)

  // When countdown ends: clear live region so a repeat send produces a fresh DOM mutation
  useEffect(() => {
    if (wasCountingRef.current && secondsLeft === 0) {
      setLiveMessage('')
      wasCountingRef.current = false
    }
  }, [secondsLeft])

  const sendingRef = useRef(false)
  const [isSending, setIsSending] = useState(false)

  // Login link preserves next so users can return to their destination after resetting
  const loginHref = next ? `/login?next=${encodeURIComponent(next)}` : '/login'

  const handleSendCode = useCallback(async () => {
    setFieldErrors({})
    setCodeSuccessMsg(null)
    setCodeFailureMsg(null)
    setResetFailureMsg(null)

    if (!isValidEmail(email)) {
      setFieldErrors({ email: '请输入正确的邮箱地址' })
      const el = document.getElementById('reset-email') as HTMLInputElement | null
      el?.focus()
      return
    }

    if (sendingRef.current) return
    sendingRef.current = true
    setIsSending(true)

    try {
      const result = await sendResetCodeAction({ email })

      if (result.ok) {
        setCodeSuccessMsg(RESET_CODE_SENT_MESSAGE)
        setCodePromptSeq((s) => s + 1)
        setLiveMessage('验证码已发送')
        wasCountingRef.current = true
        startCooldown(result.resendAfterSeconds)
      } else {
        setCodeFailureMsg(result.message)
        setCodePromptSeq((s) => s + 1)
        if (result.retryAfterSeconds !== undefined) {
          startCooldown(result.retryAfterSeconds)
        }
      }
    } finally {
      setIsSending(false)
      sendingRef.current = false
    }
  }, [email, startCooldown])

  function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (submittingRef.current) return

    const normalizedCode = normalizeCode(code)
    const validationError = validateReset({ email, code: normalizedCode, newPassword })
    if (validationError) {
      setFieldErrors({ [validationError.field]: validationError.message })
      if (validationError.field === 'email') {
        document.getElementById('reset-email')?.focus()
      } else if (validationError.field === 'code') {
        document.getElementById('code')?.focus()
      } else if (validationError.field === 'password') {
        document.getElementById('newPassword')?.focus()
      }
      return
    }

    submittingRef.current = true

    setCodeSuccessMsg(null)
    setCodeFailureMsg(null)
    setResetFailureMsg(null)
    setFieldErrors({})

    startTransition(async () => {
      const result = await resetPasswordAction({
        email,
        code: normalizedCode,
        newPassword,
        next,
      })
      // On success, server redirects (throws NEXT_REDIRECT) — this code
      // only runs when the action returns a FormFailure.
      if (result.field) {
        setFieldErrors({ [result.field]: result.message ?? '' })
        if (result.field === 'email') {
          document.getElementById('reset-email')?.focus()
        } else if (result.field === 'code') {
          document.getElementById('code')?.focus()
        } else if (result.field === 'password') {
          document.getElementById('newPassword')?.focus()
        }
      } else {
        setResetFailureMsg(result.message ?? '重置失败，请重试')
        setSubmitPromptSeq((s) => s + 1)
      }
    })
  }

  const emailError = fieldErrors['email']
  const codeError = fieldErrors['code']
  const passwordError = fieldErrors['password']

  return (
    <div className={styles.container}>
      {/* Always-present live region: announces code sent and countdown end */}
      <div role="status" aria-live="polite" aria-atomic="true" className={styles.srOnly}>
        {liveMessage}
      </div>

      <form className={styles.form} onSubmit={handleSubmit} noValidate>
        <TextField
          id="reset-email"
          label="邮箱"
          type="email"
          value={email}
          onChange={setEmail}
          error={emailError}
          autoComplete="email"
        />

        <div ref={codeGroupRef} className={styles.actionGroup}>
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
            {/* aria-disabled, not disabled: a disabled button drops focus to BODY in Chromium (design D5) */}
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

          {/* Prompt slot: failure takes precedence, only one shown at a time */}
          {codeFailureMsg && <FormAlert tone="danger">{codeFailureMsg}</FormAlert>}
          {!codeFailureMsg && codeSuccessMsg && (
            <p className={styles.successNotice}>{codeSuccessMsg}</p>
          )}
        </div>

        <PasswordField
          id="newPassword"
          label="新密码"
          value={newPassword}
          onChange={setNewPassword}
          error={passwordError}
          autoComplete="new-password"
        />

        <div ref={submitGroupRef} className={styles.actionGroup}>
          {resetFailureMsg && <FormAlert tone="danger">{resetFailureMsg}</FormAlert>}
          {/* aria-disabled for the same reason; clicks and Enter still reach handleSubmit, which guards re-entry */}
          <button
            type="submit"
            className={styles.submitButton}
            aria-disabled={isPending || undefined}
          >
            重置密码
          </button>
        </div>
      </form>

      <a href={loginHref} className={styles.forgotEntry}>
        返回登录
      </a>
    </div>
  )
}
