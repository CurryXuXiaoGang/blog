import { Fragment, useId } from 'react'
import type { PostFields } from '@/lib/admin-api'
import type { AdminPost } from '@/lib/api-client'
import { formatDateTime } from '@/lib/dates'
import { FIELD_LABELS } from './SaveStatus'
import styles from './write.module.css'

type Props = { mine: PostFields; theirs: AdminPost; onMine(): void; onTheirs(): void }

const NAMES = ['title', 'summary', 'slug', 'bodyMarkdown'] as const

/** The post was changed elsewhere: both contents where they differ, and the choice (design D8). */
export default function ConflictPanel({ mine, theirs, onMine, onTheirs }: Props) {
  const id = useId()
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
          <h2 id={`${id}-${name}`} className={styles.differing}>
            {FIELD_LABELS[name]}
          </h2>
          <dl className={styles.versions}>
            {[['别处版本', theirs[name]] as const, ['本机内容', mine[name]] as const].map(
              ([whose, text]) => {
                const whoseId = `${id}-${name}-${whose}`
                return (
                  <Fragment key={whose}>
                    <dt id={whoseId}>{whose}</dt>
                    <dd className={styles.version}>
                      {name === 'bodyMarkdown' && text ? (
                        // Long, so it scrolls by itself; as a textarea also by the keyboard.
                        <textarea
                          className={styles.longText}
                          aria-labelledby={`${id}-${name} ${whoseId}`}
                          rows={8}
                          readOnly
                          value={text}
                        />
                      ) : (
                        text || '（空）'
                      )}
                    </dd>
                  </Fragment>
                )
              },
            )}
          </dl>
        </div>
      ))}
    </div>
  )
}
