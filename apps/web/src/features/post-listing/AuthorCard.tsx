import type { PublicAuthor } from '@/lib/api-client'
import { T } from '@/lib/i18n/T'
import styles from './HomeLayout.module.css'

type Props = {
  /** Those with a published article, in the order to list them; null when that is not known. */
  authors: PublicAuthor[] | null
}

const addressOf = (author: PublicAuthor) => `/authors/${author.handle}/`

export default function AuthorCard({ authors }: Props) {
  if (authors && authors.length > 1) {
    return (
      <div className={`${styles.card} ${styles.author}`}>
        <p className={styles.blogIntro}>
          <T k="blogIntro" />
        </p>
        <h2 className={styles.authorsTitle}>
          <T k="authors" />
        </h2>
        <ul className={styles.authors}>
          {authors.map((author) => (
            <li key={author.handle}>
              {/* Pen names are never translated. */}
              <a className={styles.authorLink} href={addressOf(author)}>
                {author.name}
              </a>
              <span className={styles.count}>
                <T
                  k={author.postCount === 1 ? 'onePost' : 'postCount'}
                  v={{ n: author.postCount }}
                />
              </span>
            </li>
          ))}
        </ul>
      </div>
    )
  }
  const only = authors?.[0]
  return (
    <div className={`${styles.card} ${styles.author}`}>
      {/* Not a <p>: the introduction stays the first paragraph of the page. */}
      <div className={styles.name}>
        {only ? (
          <a className={styles.authorLink} href={addressOf(only)}>
            {only.name}
          </a>
        ) : (
          'curry'
        )}
      </div>
      <p className={styles.intro}>
        <T k="authorIntro" />
      </p>
    </div>
  )
}
