import type { PostFields } from '@/lib/admin-api'
import type { AdminPost } from '@/lib/api-client'
import { formatDateTime } from '@/lib/dates'
import { FIELD_LABELS } from './SaveStatus'
import styles from './write.module.css'

type Props = { mine: PostFields; theirs: AdminPost; onMine(): void; onTheirs(): void }

const NAMES = ['title', 'summary', 'slug', 'bodyMarkdown'] as const

/** The post was changed elsewhere: both contents where they differ, and the choice (design D8). */
export default function ConflictPanel({ mine, theirs, onMine, onTheirs }: Props) {
  return (
    <div className={styles.tip}>
      {/* Not around the contents: they change as the author types and would be read out each time. */}
      <p role="alert" className={styles.text}>
        内容已在别处改过。别处版本上次保存 {formatDateTime(theirs.savedAt)}。
      </p>
      <div className={styles.choices}>
        <button type="button" className={styles.button} onClick={onMine}>
          用本机内容覆盖
        </button>
        <button type="button" className={styles.button} onClick={onTheirs}>
          改用别处的版本
        </button>
      </div>
      {NAMES.filter((name) => mine[name] !== theirs[name]).map((name) => (
        <div key={name}>
          <h2 className={styles.differing}>{FIELD_LABELS[name]}</h2>
          <dl className={styles.versions}>
            <dt>别处版本</dt>
            <dd className={styles.version}>{theirs[name]}</dd>
            <dt>本机内容</dt>
            <dd className={styles.version}>{mine[name]}</dd>
          </dl>
        </div>
      ))}
    </div>
  )
}
