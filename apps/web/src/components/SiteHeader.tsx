import Link from 'next/link'
import { NAV } from './nav'
import styles from './SiteHeader.module.css'

const HOME_URL = 'https://curryxu.com/'

export default function SiteHeader() {
  return (
    <header className={styles.header}>
      <div className={styles.inner}>
        <a href={HOME_URL} className={styles.siteName}>
          curryxu
        </a>
        <nav aria-label="主导航">
          <ul className={styles.navList}>
            {NAV.map((item) => {
              if (item.kind !== 'link') return null
              const className = `${styles.navLink} tap-target`
              return (
                <li key={item.label}>
                  {/* 「博客」 is this site: no full page load. */}
                  {item.href === '/' ? (
                    <Link href={item.href} className={className}>
                      {item.label}
                    </Link>
                  ) : (
                    <a href={item.href} className={className}>
                      {item.label}
                    </a>
                  )}
                </li>
              )
            })}
          </ul>
        </nav>
      </div>
    </header>
  )
}
