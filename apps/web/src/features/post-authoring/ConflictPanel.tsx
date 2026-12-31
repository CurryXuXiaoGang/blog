'use client'

import { Fragment, useId } from 'react'
import type { AdminPost, PostFields } from '@/lib/admin-api'
import { formatDateTime } from '@/lib/dates'
import { CONTENT_LANG } from '@/lib/i18n/lang'
import { sameField } from './saveController'
import { FIELD_KEYS } from './SaveStatus'
import { useWriteText } from './useWriteText'
import styles from './write.module.css'

type Props = { mine: PostFields; theirs: AdminPost; onMine(): void; onTheirs(): void }

const NAMES = ['title', 'summary', 'tags', 'slug', 'bodyMarkdown'] as const
/** Also the keys of the two versions: words would remake them when the language changes. */
const VERSIONS = [
  ['theirs', 'theirVersion'],
  ['mine', 'myVersion'],
] as const

/** The post was changed elsewhere: both contents where they differ, and the choice (design D8). */
export default function ConflictPanel({ mine, theirs, onMine, onTheirs }: Props) {
  const id = useId()
  const t = useWriteText()
  const contents = { theirs, mine }
  const differs = (name: (typeof NAMES)[number]) =>
    name === 'tags' ? !sameField('tags', mine, theirs) : mine[name] !== theirs[name]
  return (
    <div className={styles.tip}>
      {/* Not around the contents: they change as the author types and would be read out each time. */}
      <p role="alert" className={styles.text}>
        {t('conflictFound', { time: formatDateTime(theirs.savedAt) })}
      </p>
      <div className={styles.choices}>
        <button type="button" className={styles.button} onClick={onMine}>
          {t('overwrite')}
        </button>
        <button type="button" className={styles.button} onClick={onTheirs}>
          {t('useTheirs')}
        </button>
      </div>
      {NAMES.filter(differs).map((name) => (
        <div key={name}>
          <h2 id={`${id}-${name}`} className={styles.differing}>
            {t(FIELD_KEYS[name]!)}
          </h2>
          <dl className={styles.versions}>
            {VERSIONS.map(([side, whose]) => {
              const text =
                name === 'tags'
                  ? (contents[side].tags ?? []).join(t('listSeparator'))
                  : contents[side][name]
              const whoseId = `${id}-${name}-${side}`
              return (
                <Fragment key={side}>
                  <dt id={whoseId}>{t(whose)}</dt>
                  <dd className={styles.version} lang={text ? CONTENT_LANG : undefined}>
                    {name === 'bodyMarkdown' && text ? (
                      // Long, so it scrolls by itself; as a textarea also by the keyboard.
                      <textarea
                        className={styles.longText}
                        aria-labelledby={`${id}-${name} ${whoseId}`}
                        lang={CONTENT_LANG}
                        rows={8}
                        readOnly
                        value={text}
                      />
                    ) : (
                      text || t('emptyValue')
                    )}
                  </dd>
                </Fragment>
              )
            })}
          </dl>
        </div>
      ))}
    </div>
  )
}
