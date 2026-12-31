import Link from 'next/link'
import type { TagCount } from '@/lib/api-client'
import { T } from '@/lib/i18n/T'
import styles from './browse.module.css'
import ReadFailed from './ReadFailed'

/** Every tag readers can open; no `tags` means they could not be read. */
export default function TagIndex({ tags }: { tags?: TagCount[] }) {
  return (
    <div className={styles.page}>
      <h1 className={styles.title}>
        <T k="tags" />
      </h1>
      <div className={`${styles.card} ${styles.index}`}>
        {!tags ? (
          <ReadFailed href="/tags" />
        ) : tags.length === 0 ? (
          <div className={styles.notice}>
            <p className={`${styles.status} ${styles.empty}`}>
              <T k="noTags" />
            </p>
            <Link className={styles.action} href="/">
              <T k="backHome" />
            </Link>
          </div>
        ) : (
          <ul className={styles.tags}>
            {tags.map(({ name, count }) => (
              <li key={name}>
                <a className={styles.tag} href={`/tags?${new URLSearchParams({ name })}`}>
                  {/* One child, so that the space before the count survives the flex box. */}
                  <span>
                    <span lang="zh-CN">{name}</span>{' '}
                    <T k={count === 1 ? 'onePost' : 'postCount'} v={{ n: count }} />
                  </span>
                </a>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}
