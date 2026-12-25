'use client'

import type { Ref } from 'react'
import styles from './form.module.css'

interface TextFieldProps {
  id: string
  /** Form field name for FormData collection; defaults to `id` when omitted */
  name?: string
  label: string
  type?: 'text' | 'email'
  value: string
  onChange(v: string): void
  error?: string
  autoComplete?: string
  inputRef?: Ref<HTMLInputElement>
}

export function TextField({
  id,
  name,
  label,
  type = 'text',
  value,
  onChange,
  error,
  autoComplete,
  inputRef,
}: TextFieldProps) {
  const errorId = error ? `${id}-error` : undefined

  return (
    <div className={styles.field}>
      <label htmlFor={id} className={styles.label}>
        {label}
      </label>
      <input
        ref={inputRef}
        id={id}
        name={name ?? id}
        type={type}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={styles.input}
        autoComplete={autoComplete}
        aria-invalid={error ? true : undefined}
        aria-describedby={errorId}
      />
      {error && (
        <span id={errorId} className={styles.error}>
          {error}
        </span>
      )}
    </div>
  )
}
