import type { ReactNode } from 'react'
import Link from 'next/link'
import styles from './SiteHeader.module.css'

// Expose the nav-link class so app/layout.tsx can pass it to AccountEntry without
// importing features/ from components/ (arch.md §3, D11).
export const navLinkClassName: string = styles.navLink

export default function SiteHeader({ children }: { children?: ReactNode }) {
  return (
    <header className={styles.header}>
      <div className={styles.inner}>
        <Link href="/" className={styles.siteName}>
          curryxu
        </Link>
        <nav aria-label="主导航" className={styles.nav}>
          <Link href="/" className={styles.navLink}>
            首页
          </Link>
          {children}
        </nav>
      </div>
    </header>
  )
}
