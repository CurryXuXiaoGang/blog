import type { SearchPage, Segment } from '@/lib/api-client'
import { formatDate } from '@/lib/dates'
import { htmlLang } from '@/lib/i18n/lang'
import { T } from '@/lib/i18n/T'
import styles from './search.module.css'

/** How many posts the page lists; the messages name the same number. */
export const MOST_RESULTS = 20

function Marked({ segments }: { segments: Segment[] }) {
  return segments.map(({ text, hit }, i) => (hit ? <mark key={i}>{text}</mark> : text))
}

export default function SearchResults({ page: { items, total } }: { page: SearchPage }) {
  if (total === 0) {
    return (
      <div className={styles.notice}>
        <p className={`${styles.status} ${styles.empty}`}>
          <T k="noMatches" />
        </p>
      </div>
    )
  }
  return (
    <>
      <p className={styles.count}>
        <T k={total > MOST_RESULTS ? 'foundFirst' : 'found'} v={{ n: total }} />
      </p>
      <ul className={styles.list}>
        {items.map((post) => (
          <li key={post.slug} className={styles.item}>
            {/* The author's words, never translated. */}
            <h2 className={styles.heading} lang={htmlLang(post.language)}>
              {/* A plain anchor: every visit asks the server, so unpublishing shows at once. */}
              <a className={styles.title} href={`/posts/${post.slug}/`}>
                {/* One element: the anchor is a flex box on a phone, and would split the words. */}
                <span>
                  <Marked segments={post.title} />
                </span>
              </a>
            </h2>
            <p className={post.author ? `${styles.meta} ${styles.byline}` : styles.meta}>
              {post.author ? (
                <>
                  {post.author.departed ? (
                    <T k="formerAuthor" />
                  ) : (
                    // The pen name as written: never translated, and in no known language.
                    <a className="author-target" href={`/authors/${post.author.handle}/`}>
                      {post.author.name}
                    </a>
                  )}
                  {' · '}
                  <time dateTime={post.publishedAt}>{formatDate(post.publishedAt)}</time>
                </>
              ) : (
                // Alone, not after an empty slot: the page's inlined data would carry that too.
                <time dateTime={post.publishedAt}>{formatDate(post.publishedAt)}</time>
              )}
            </p>
            <p className={styles.snippet} lang={htmlLang(post.language)}>
              <Marked segments={post.snippet} />
            </p>
          </li>
        ))}
      </ul>
    </>
  )
}
