import type { ReactNode } from 'react'
import { shortCount } from '@/lib/count'
import { T } from '@/lib/i18n/T'
import styles from './post.module.css'

export type CardAuthor = {
  name: string
  handle: string | null
  departed?: boolean
  bio: string
  /** Stands in for a picture. Absent for someone who left. */
  initial?: string
  /** Null or absent when it cannot be told; then it is not shown. */
  postCount?: number | null
  views?: number | null
  /** The reader can be offered to follow this author. */
  followable?: boolean
}

/** A plain anchor, like the other links of an article; the pen name is never translated. */
export function AuthorName({ author }: { author: CardAuthor }) {
  // Someone who left has no pen name and no page: the site says so.
  if (author.departed) return <T k="formerAuthor" />
  return (
    <a className={`${styles.author} author-target`} href={`/authors/${author.handle}/`}>
      {author.name}
    </a>
  )
}

function Figure({ n, children }: { n: number; children: ReactNode }) {
  return (
    <p className={styles.figure}>
      <b>{shortCount(n)}</b> {children}
    </p>
  )
}

type Props = {
  author: CardAuthor
  id: string
  className?: string
  /** The follow button; absent when the author cannot be followed, and in the preview. */
  follow?: ReactNode
}

/** Who wrote the article. `id` names the card's heading: the page holds two copies. */
export function AuthorCard({ author, id, className = '', follow }: Props) {
  const { bio, initial, postCount = null, views = null } = author
  return (
    <section className={`${styles.card} ${styles.authorCard} ${className}`} aria-labelledby={id}>
      <h2 id={id} className={styles.srOnly}>
        <T k="aboutAuthor" />
      </h2>
      <div className={styles.who}>
        {initial && (
          <span className={styles.initial} aria-hidden="true">
            {initial}
          </span>
        )}
        <div className={styles.whoText}>
          <p className={styles.whoName}>
            <AuthorName author={author} />
          </p>
          {bio && <p className={styles.bio}>{bio}</p>}
        </div>
      </div>
      {(postCount !== null || views !== null) && (
        <div className={styles.figures}>
          {postCount !== null && (
            <Figure n={postCount}>
              <T k={postCount === 1 ? 'authorPost' : 'authorPosts'} />
            </Figure>
          )}
          {views !== null && (
            <Figure n={views}>
              <T k={views === 1 ? 'authorView' : 'authorViews'} />
            </Figure>
          )}
        </div>
      )}
      {follow && (
        <div className={styles.follow} data-card-follow="">
          {follow}
        </div>
      )}
    </section>
  )
}
