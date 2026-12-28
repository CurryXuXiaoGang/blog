import type { AdminPost } from '@/lib/api-client'
import styles from './write.module.css'

const STATUS = {
  draft: { label: '草稿', tone: undefined },
  published: { label: '已发布', tone: styles.live },
  unpublished: { label: '已下线', tone: styles.changed },
}

/** The status of a post in words, the same in the list and on the edit page. */
export default function StatusBadge({ status }: { status: AdminPost['status'] }) {
  const { label, tone } = STATUS[status]
  return <span className={`${styles.badge} ${tone ?? ''}`}>{label}</span>
}
