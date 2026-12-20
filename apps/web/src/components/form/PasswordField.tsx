'use client'

import { useState } from 'react'
import styles from './form.module.css'

interface PasswordFieldProps {
  id: string
  /** Form field name for FormData collection; defaults to `id` when omitted */
  name?: string
  label: string
  value: string
  onChange(v: string): void
  error?: string
  autoComplete: 'current-password' | 'new-password'
}

export function PasswordField({
  id,
  name,
  label,
  value,
  onChange,
  error,
  autoComplete,
}: PasswordFieldProps) {
  const [visible, setVisible] = useState(false)
  const errorId = error ? `${id}-error` : undefined

  return (
    <div className={styles.field}>
      <label htmlFor={id} className={styles.label}>
        {label}
      </label>
      <div className={styles.passwordWrapper}>
        <input
          id={id}
          name={name ?? id}
          type={visible ? 'text' : 'password'}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className={`${styles.input} ${styles.passwordInput}`}
          autoComplete={autoComplete}
          aria-invalid={error ? true : undefined}
          aria-describedby={errorId}
        />
        <button type="button" className={styles.toggleButton} onClick={() => setVisible((v) => !v)}>
          {visible ? '隐藏密码' : '显示密码'}
        </button>
      </div>
      {error && (
        <span id={errorId} className={styles.error}>
          {error}
        </span>
      )}
    </div>
  )
}
