'use client'

import { useRef, useState } from 'react'
import { MyFollows } from '@/features/author-follows'
import { Favorites, Notice, OfflineReactions, useRestored } from '@/features/post-reactions'
import styles from '@/features/post-reactions/reactions.module.css'
import { DataSection } from '@/features/reader-data'
import { useAccountEntry } from '@/lib/account/AccountEntryProvider'
import { fetchSignedIn } from '@/lib/account/signedIn'

/** Everything on /me about the reader, or one notice that nobody is signed in. */
export default function MySections({ page }: { page: number }) {
  const [visit, setVisit] = useState(0)
  // Someone else may be signed in by now, so nothing of what was shown or asked stays.
  useRestored(() => setVisit((n) => n + 1))
  return <Visit key={visit} page={page} />
}

function Visit({ page }: { page: number }) {
  const { authUrl } = useAccountEntry()
  const [reader, setReader] = useState<'unknown' | 'signed-in' | 'signed-out'>('unknown')
  const [erased, setErased] = useState(0)
  // Goes up when a favorite's post was found to be offline.
  const [moved, setMoved] = useState(0)
  // Only a list of follows that was read says that they are switched on.
  const [follows, setFollows] = useState(false)
  const notice = useRef<HTMLDivElement>(null)
  const sections = useRef<HTMLDivElement>(null)

  function signedOut(): void {
    // What has the focus is about to go.
    if (sections.current?.contains(document.activeElement)) notice.current?.focus()
    setReader('signed-out')
  }

  async function read(on: boolean): Promise<void> {
    // Switched off, the favorites say nothing about the reader; the login service does. Without
    // an answer the reader may well be signed in, and the data section says what goes wrong.
    if (!on && (await fetchSignedIn(authUrl))?.signedIn === false) return signedOut()
    setReader('signed-in')
  }

  return (
    <>
      <div ref={notice} tabIndex={-1} className={styles.notice} role="status">
        {reader === 'signed-out' && (
          <Notice failure={{ kind: 'login_required' }} authUrl={authUrl} />
        )}
      </div>
      {reader !== 'signed-out' && (
        <div ref={sections} className={styles.sections}>
          {/* Read anew once the data is erased. */}
          <Favorites
            key={`${page} ${erased}`}
            page={page}
            onRead={(on) => void read(on)}
            onSignedOut={signedOut}
            onWentOffline={() => setMoved((n) => n + 1)}
          />
          {reader === 'signed-in' && (
            <>
              {/* Prefixed: the numbers alone can equal the favorites' key. */}
              <OfflineReactions key={`offline ${erased} ${moved}`} onSignedOut={signedOut} />
              <MyFollows
                key={`follows ${erased}`}
                on={follows}
                onRead={setFollows}
                // On to what comes next, the reader's data, which is always last.
                onGone={() =>
                  sections.current?.querySelector<HTMLElement>(':scope > :last-child h2')?.focus()
                }
                onSignedOut={signedOut}
              />
              <DataSection
                follows={follows}
                onErased={() => setErased((n) => n + 1)}
                onSignedOut={signedOut}
              />
            </>
          )}
        </div>
      )}
    </>
  )
}
