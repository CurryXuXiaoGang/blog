import Link from 'next/link'
import { PostCardBody } from '@/features/post-browsing'
import type { PostPage, PublicAuthor } from '@/lib/api-client'
import { T } from '@/lib/i18n/T'
import styles from './author.module.css'

type Props = {
  /** Absent when the author could not be read. */
  author?: PublicAuthor
  /** The address of the first page. */
  base: string
  /** The address being looked at. */
  here: string
  page: number
  /** The articles on this page; absent when they could not be read. */
  posts?: PostPage
  /** The follow button; absent when the author cannot be followed. */
  follow?: React.ReactNode
}

export default function AuthorPage({ author, base, here, page, posts, follow }: Props) {
  return (
    <div className={styles.page}>
      {/* Pen name and introduction are the author's words: never translated. */}
      <h1 className={styles.title}>{author ? author.name : <T k="authors" />}</h1>
      {author?.bio && <p className={styles.bio}>{author.bio}</p>}
      {author && (
        <p className={styles.count}>
          <T k={author.postCount === 1 ? 'onePost' : 'postCount'} v={{ n: author.postCount }} />
        </p>
      )}
      {follow && <div className={styles.follow}>{follow}</div>}
      <div className={styles.card}>
        {posts?.total === 0 ? (
          <div className={styles.empty}>
            <p className={styles.status}>
              <T k="noAuthorPosts" />
            </p>
            <Link className={styles.home} href="/">
              <T k="backHome" />
            </Link>
          </div>
        ) : (
          <PostCardBody posts={posts} heading="h2" page={page} base={base} here={here} />
        )}
      </div>
    </div>
  )
}
