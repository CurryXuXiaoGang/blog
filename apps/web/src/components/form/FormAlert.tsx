'use client'

import type { ReactNode } from 'react'
import styles from './form.module.css'

interface FormAlertProps {
  tone: 'danger' | 'success'
  children: ReactNode
}

export function FormAlert({ tone, children }: FormAlertProps) {
  const toneClass = tone === 'danger' ? styles.alertDanger : styles.alertSuccess

  return (
    <div role="alert" className={`${styles.alert} ${toneClass}`}>
      <span className={styles.alertIcon} aria-hidden="true">
        {tone === 'danger' ? '⚠' : '✓'}
      </span>
      {children}
    </div>
  )
}
