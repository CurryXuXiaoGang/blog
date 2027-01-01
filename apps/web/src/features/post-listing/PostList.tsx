import type { PostListItem } from '@/lib/api-client'
import { formatDate } from '@/lib/dates'
import { htmlLang } from '@/lib/i18n/lang'
import { T } from '@/lib/i18n/T'
import styles from './PostList.module.css'

type Props = {
  posts: PostListItem[]
  /** The level of the titles: one below the heading above the list. */
  heading?: 'h2' | 'h3'
}

export default function PostList({ posts, heading: Heading = 'h3' }: Props) {
  return (
    <ul className={styles.list}>
      {posts.map((post) => (
        <li key={post.slug} className={styles.item}>
          {/* The author's words, never translated. */}
          <Heading className={styles.heading} lang={htmlLang(post.language)}>
            {/* A plain anchor: every visit asks the server, so unpublishing shows at once. */}
            <a className={styles.titleLink} href={`/posts/${post.slug}/`}>
              {post.title}
            </a>
          </Heading>
          <p className={styles.summary} lang={htmlLang(post.language)}>
            {post.summary}
          </p>
          <p className={styles.meta}>
            {post.author && (
              <>
                {post.author.departed ? (
                  // Someone who left has no pen name and no page: the site says so.
                  <T k="formerAuthor" />
                ) : (
                  // The pen name as written: never translated, and in no known language.
                  <a className="tap-target" href={`/authors/${post.author.handle}/`}>
                    {post.author.name}
                  </a>
                )}
                {' · '}
              </>
            )}
            <time dateTime={post.publishedAt}>{formatDate(post.publishedAt)}</time>
            {' · '}
            <T k="readingMinutes" v={{ n: post.readingMinutes }} />
          </p>
        </li>
      ))}
    </ul>
  )
}
