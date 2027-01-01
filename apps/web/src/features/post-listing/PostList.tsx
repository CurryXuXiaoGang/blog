import type { PostListItem } from '@/lib/api-client'
import { formatDate } from '@/lib/dates'
import { htmlLang } from '@/lib/i18n/lang'
import { T } from '@/lib/i18n/T'
import Cover from './Cover'
import ItemStats from './ItemStats'
import styles from './PostList.module.css'

type Props = {
  posts: PostListItem[]
  /** The level of the titles: one below the heading above the list. */
  heading?: 'h2' | 'h3'
  /** Only the archive, which is read by month, says when each post was published. */
  withDate?: boolean
  /** Off where the addresses of the pictures would tell too much, as they reach access logs. */
  withCovers?: boolean
}

export default function PostList({
  posts,
  heading: Heading = 'h3',
  withDate,
  withCovers = true,
}: Props) {
  return (
    <ul className={styles.list}>
      {posts.map((post) => {
        // An API from before tags and numbers sends none of the three.
        const tags = post.tags ?? []
        const hasMeta =
          post.author || withDate || post.views != null || post.likes != null || tags.length > 0
        const words = (
          <>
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
            {/* No box at all when there is nothing to put in it. */}
            {hasMeta && (
              <div className={styles.meta}>
                {post.author &&
                  (post.author.departed ? (
                    // Someone who left has no pen name and no page: the site says so.
                    <span className={styles.former}>
                      <T k="formerAuthor" />
                    </span>
                  ) : (
                    // The pen name as written: never translated, and in no known language.
                    <a className={styles.byline} href={`/authors/${post.author.handle}/`}>
                      {post.author.name}
                    </a>
                  ))}
                {withDate && (
                  <time dateTime={post.publishedAt}>{formatDate(post.publishedAt)}</time>
                )}
                <ItemStats views={post.views} likes={post.likes} />
                {tags.length > 0 && (
                  // Plain links, not a list: a list inside a list is read out twice over.
                  <span className={styles.tags}>
                    {tags.map((name) => (
                      <a
                        key={name}
                        className={styles.tag}
                        href={`/tags?${new URLSearchParams({ name })}`}
                        lang="zh-CN"
                      >
                        <span className={styles.ground}>{name}</span>
                      </a>
                    ))}
                  </span>
                )}
              </div>
            )}
          </>
        )
        // Only the path: the picture comes from the site the page is on.
        const cover = withCovers && post.coverImageUrl ? new URL(post.coverImageUrl).pathname : null
        return (
          <li key={post.slug} className={cover ? `${styles.item} ${styles.covered}` : styles.item}>
            {cover ? (
              <>
                <div className={styles.words}>{words}</div>
                <Cover src={cover} />
              </>
            ) : (
              words
            )}
          </li>
        )
      })}
    </ul>
  )
}
