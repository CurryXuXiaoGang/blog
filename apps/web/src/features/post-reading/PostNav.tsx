import type { PostLink } from '@/lib/api-client'
import { htmlLang } from '@/lib/i18n/lang'
import { LabelledNav } from '@/lib/i18n/LabelledNav'
import type { MessageKey } from '@/lib/i18n/messages'
import { T } from '@/lib/i18n/T'
import styles from './post.module.css'

type Props = { previous: PostLink | null; next: PostLink | null }

type NeighbourProps = { label: MessageKey; post: PostLink | null; none: MessageKey }

function Neighbour({ label, post, none }: NeighbourProps) {
  return (
    <p className={post ? undefined : styles.navNone}>
      <span className={styles.navLabel}>
        <T k={label} />
      </span>
      {/* A plain anchor: every visit asks the server, so unpublishing shows at once. */}
      {post ? (
        <a href={`/posts/${post.slug}/`} lang={htmlLang(post.language)}>
          {post.title}
        </a>
      ) : (
        <T k={none} />
      )}
    </p>
  )
}

export default function PostNav({ previous, next }: Props) {
  return (
    <LabelledNav k="postNav" className={styles.postNav}>
      <Neighbour label="previousPost" post={previous} none="noEarlier" />
      <Neighbour label="nextPost" post={next} none="noNewer" />
    </LabelledNav>
  )
}
