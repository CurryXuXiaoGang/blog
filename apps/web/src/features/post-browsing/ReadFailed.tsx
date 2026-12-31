import { T } from '@/lib/i18n/T'
import styles from './browse.module.css'

/** The data could not be read; `href` is the address being looked at. */
export default function ReadFailed({ href }: { href: string }) {
  return (
    <div className={styles.notice}>
      <p className={styles.status}>
        <T k="readFailed" />
      </p>
      <a className={styles.action} href={href}>
        <T k="retry" />
      </a>
    </div>
  )
}
