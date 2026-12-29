import { T } from '@/lib/i18n/T'
import styles from './HomeLayout.module.css'

export default function AuthorCard() {
  return (
    <div className={`${styles.card} ${styles.author}`}>
      {/* Not a <p>: the introduction stays the first paragraph of the page. */}
      <div className={styles.name}>curry</div>
      <p className={styles.intro}>
        <T k="authorIntro" />
      </p>
    </div>
  )
}
