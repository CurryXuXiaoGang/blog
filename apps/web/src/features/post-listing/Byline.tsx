import type { PostListItem } from '@/lib/api-client'
import { T } from '@/lib/i18n/T'
import styles from './PostList.module.css'

type Props = { author: NonNullable<PostListItem['author']>; className?: string }

/** Who wrote a listed post. */
export default function Byline({ author, className }: Props) {
  // Someone who left has no pen name and no page: the site says so.
  if (author.departed) {
    return (
      <span className={styles.former}>
        <T k="formerAuthor" />
      </span>
    )
  }
  // The pen name as written: never translated, and in no known language.
  return (
    <a
      className={className ? `${styles.byline} ${className}` : styles.byline}
      href={`/authors/${author.handle}/`}
    >
      {author.name}
    </a>
  )
}
