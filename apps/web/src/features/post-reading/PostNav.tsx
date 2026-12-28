import type { PostLink } from '@/lib/api-client'
import styles from './post.module.css'

type Props = { previous: PostLink | null; next: PostLink | null }

function Neighbour({ label, post, none }: { label: string; post: PostLink | null; none: string }) {
  return (
    <p className={post ? undefined : styles.navNone}>
      <span className={styles.navLabel}>{label}</span>
      {/* A plain anchor: every visit asks the server, so unpublishing shows at once. */}
      {post ? <a href={`/posts/${post.slug}/`}>{post.title}</a> : none}
    </p>
  )
}

export default function PostNav({ previous, next }: Props) {
  return (
    <nav className={styles.postNav} aria-label="上一篇与下一篇">
      <Neighbour label="上一篇" post={previous} none="没有更早的文章了" />
      <Neighbour label="下一篇" post={next} none="没有更新的文章了" />
    </nav>
  )
}
