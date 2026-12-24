'use client'

import { useActionState, useEffect, useRef, useState } from 'react'
import { TextField } from '@/components/form/TextField'
import { PasswordField } from '@/components/form/PasswordField'
import { FormAlert } from '@/components/form/FormAlert'
import { validateLogin } from '@/features/account/validation'
import { loginAction } from '@/features/account/actions/login'
import { RESET_DONE_MESSAGE } from '@/features/account/reset-copy'
import type { FormFailure } from '@/features/account/types'
import styles from './account-form.module.css'

interface LoginFormProps {
  next?: string
  notice?: 'login-required' | 'password-reset'
}

type LoginState = FormFailure | null

export function LoginForm({ next, notice }: LoginFormProps) {
  const [state, dispatch, isPending] = useActionState<LoginState, FormData>(loginAction, null)

  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [fieldErrors, setFieldErrors] = useState<{ email?: string; password?: string }>({})

  // Double-click guard: prevent re-submission while action is in-flight
  const submittingRef = useRef(false)

  useEffect(() => {
    if (!isPending) {
      submittingRef.current = false
    }
  }, [isPending])

  function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    // Client-side validation
    const errors = validateLogin({ email, password })
    if (errors.email || errors.password) {
      e.preventDefault()
      setFieldErrors(errors)
      // Focus first errored field
      if (errors.email) {
        const el = e.currentTarget.elements.namedItem('email') as HTMLInputElement | null
        el?.focus()
      } else if (errors.password) {
        const el = e.currentTarget.elements.namedItem('password') as HTMLInputElement | null
        el?.focus()
      }
      return
    }

    // Double-click guard
    if (submittingRef.current) {
      e.preventDefault()
      return
    }
    submittingRef.current = true
    setFieldErrors({})
  }

  const serverError = state?.ok === false ? state : null

  // Register link preserves a valid next param so users return to their destination after signup
  const registerHref = next ? `/register?next=${encodeURIComponent(next)}` : '/register'

  // Forgot-password link preserves the same next so the reset flow can return users properly
  const forgotHref = next ? `/forgot-password?next=${encodeURIComponent(next)}` : '/forgot-password'

  return (
    <div className={styles.container}>
      {notice === 'password-reset' && (
        <p role="status" className={styles.successNotice}>
          {RESET_DONE_MESSAGE}
        </p>
      )}
      {notice === 'login-required' && <p className={styles.notice}>需要登录后才能访问该页面</p>}

      {serverError && <FormAlert tone="danger">{serverError.message}</FormAlert>}

      <form action={dispatch} onSubmit={handleSubmit} className={styles.form}>
        {next && <input type="hidden" name="next" value={next} />}

        <TextField
          id="email"
          label="邮箱"
          type="email"
          value={email}
          onChange={setEmail}
          error={fieldErrors.email}
          autoComplete="email"
        />

        <PasswordField
          id="password"
          label="密码"
          value={password}
          onChange={setPassword}
          error={fieldErrors.password}
          autoComplete="current-password"
        />

        <button type="submit" className={styles.submitButton}>
          登录
        </button>
      </form>

      <a href={forgotHref} className={styles.forgotEntry}>
        忘记密码？
      </a>

      <p className={styles.registerEntry}>
        还没有账号？
        <a href={registerHref} className={styles.suggestLoginLink}>
          去注册
        </a>
      </p>
    </div>
  )
}
