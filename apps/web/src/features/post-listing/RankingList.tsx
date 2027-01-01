import type { PostPage } from '@/lib/api-client'
import { htmlLang } from '@/lib/i18n/lang'
import Byline from './Byline'
import ItemStats from './ItemStats'
import list from './PostList.module.css'
import styles from './RankingList.module.css'

type Props = {
  posts: PostPage['items']
  /** The rank of the first post of the page. */
  first: number
}

export default function RankingList({ posts, first }: Props) {
  return (
    <ol className={styles.list} start={first}>
      {posts.map((post, i) => (
        <li key={post.slug} className={styles.item}>
          {/* The number is text: it is read out, and the top three are not told by colour only. */}
          <span className={first + i <= 3 ? `${styles.rank} ${styles.top}` : styles.rank}>
            {first + i}
          </span>
          <div className={styles.body}>
            {/* The author's words, never translated. */}
            <h3 className={list.heading} lang={htmlLang(post.language)}>
              {/* A plain anchor: every visit asks the server, so unpublishing shows at once. */}
              <a className={list.titleLink} href={`/posts/${post.slug}/`}>
                {post.title}
              </a>
            </h3>
            <div className={`${list.meta} ${styles.meta}`}>
              {post.author && <Byline author={post.author} className="tap-target" />}
              <ItemStats views={post.views} />
            </div>
          </div>
        </li>
      ))}
    </ol>
  )
}
