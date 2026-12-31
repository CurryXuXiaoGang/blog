'use client'

import { Fragment, useId } from 'react'
import type { AdminPost, PostInputFields } from '@/lib/admin-api'
import { formatDateTime } from '@/lib/dates'
import { CONTENT_LANG, htmlLang } from '@/lib/i18n/lang'
import { LANGUAGE_NAMES } from './messages'
import { sameField } from './saveController'
import { FIELD_KEYS } from './SaveStatus'
import { useWriteText } from './useWriteText'
import styles from './write.module.css'

type Props = {
  /** Without a language when none is known here, as `theirs` may be. */
  mine: PostInputFields
  theirs: AdminPost
  onMine(): void
  onTheirs(): void
}

const NAMES = ['language', 'title', 'summary', 'tags', 'slug', 'bodyMarkdown'] as const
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
  const differs = (name: (typeof NAMES)[number]) => {
    if (name === 'tags') return !sameField('tags', mine, theirs)
    // Not by `sameField`, which takes a language nothing was said about for 中文.
    if (name === 'language') return mine.language !== undefined && mine.language !== theirs.language
    return mine[name] !== theirs[name]
  }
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
              const { language, tags = [] } = contents[side]
              const text =
                name === 'tags'
                  ? tags.join(t('listSeparator'))
                  : name === 'language'
                    ? language && LANGUAGE_NAMES[language]
                    : contents[side][name]
              // The name of a language is in that language, a tag belongs to no one post, and the
              // rest is in that side's language.
              const written = htmlLang(language ?? 'zh')
              const lang = name === 'tags' ? CONTENT_LANG : written
              const whoseId = `${id}-${name}-${side}`
              return (
                <Fragment key={side}>
                  <dt id={whoseId}>{t(whose)}</dt>
                  <dd className={styles.version} lang={text ? lang : undefined}>
                    {name === 'bodyMarkdown' && text ? (
                      // Long, so it scrolls by itself; as a textarea also by the keyboard.
                      <textarea
                        className={styles.longText}
                        aria-labelledby={`${id}-${name} ${whoseId}`}
                        lang={written}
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
