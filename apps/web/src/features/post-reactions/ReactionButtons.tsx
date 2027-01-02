'use client'

import { useEffect, useEffectEvent, useId, useRef, useState, useSyncExternalStore } from 'react'
import { useAccountEntry } from '@/lib/account/AccountEntryProvider'
import { getPostLikes } from '@/lib/api-client'
import { shortCount } from '@/lib/count'
import { useI18n } from '@/lib/i18n/LanguageProvider'
import Notice from './Notice'
import notice from './notice.module.css'
import styles from './rail.module.css'
import RailButton, { type RailIcons } from './RailButton'
import RailTip from './RailTip'
import { createReactions, type Kind } from './reactions'
import { readText } from './readMessages'
import { useReactionText } from './useReactionText'
import { useRestored } from './useRestored'

/**
 * `reading` and `failed`: after a back-forward restore, before the likes are read again. `gone`:
 * likes are switched off, or the post is no longer there.
 */
type Status = 'ready' | 'reading' | 'failed' | 'gone'

/** Stands for the link to the favorites, which a closed notice remembers like a problem. */
const LINK = {}

/** The posts whose buttons this document has shown. */
export const opened = new Set<string>()

/** The like and favorite buttons of the rail; `likes` is the number the page came with. */
export default function ReactionButtons(props: { slug: string; likes: number; icons: RailIcons }) {
  const { slug, likes, icons } = props
  const { entry, authUrl } = useAccountEntry()
  const { lang } = useI18n()
  const words = readText[lang]
  const t = useReactionText()
  const [view, setView] = useState<{
    store: ReturnType<typeof createReactions>
    status: Status
  }>(() => ({
    store: createReactions(slug, authUrl, likes),
    status: opened.has(slug) ? 'reading' : 'ready',
  }))
  const { store, status } = view
  const { saved, want, problem, ...shown } = useSyncExternalStore(
    store.subscribe,
    store.snapshot,
    store.snapshot,
  )
  /** The reader has just made it a favorite (design D17). */
  const [asked, setAsked] = useState(false)
  const [closed, setClosed] = useState<object | null>(null)
  const [retrying, setRetrying] = useState(false)
  const latest = useRef(0)
  const part = useRef<HTMLDivElement>(null)
  /** The button a notice came from. */
  const [last, setLast] = useState<Kind>('like')
  const noticeId = useId()
  const ready = status === 'ready'
  const mustWait = ready && problem?.failure.kind === 'rate_limited'
  const signedIn = entry === 'signed-in'

  // Only for a reader known to be signed in (design D50). Failing is not worth a word yet: a
  // click reads it again.
  useEffect(() => {
    if (signedIn) void store.load()
  }, [signedIn, store])

  async function read(): Promise<void> {
    const turn = ++latest.current
    const { data, response } = await getPostLikes({
      path: { slug },
      signal: AbortSignal.timeout(10_000),
    })
    if (turn !== latest.current) return
    setRetrying(false)
    setView((before) => {
      if (data) return { store: createReactions(slug, authUrl, data.likes), status: 'ready' }
      if (response?.status === 404) return { ...before, status: 'gone' }
      // Where likes are switched off a failure is not told: the reader may be missing nothing.
      return { ...before, status: before.status === 'gone' ? 'gone' : 'failed' }
    })
  }
  useRestored(() => {
    // What is pressed is that of whoever was signed in before (design D7).
    setView((before) => (before.status === 'gone' ? before : { ...before, status: 'reading' }))
    setAsked(false)
    setRetrying(false)
    void read()
  })
  // Back by a link or the back button within the site, the page comes with the number it first
  // had, which may or may not count this reader (design D29).
  const catchUp = useEffectEvent(() => {
    opened.add(slug)
    if (status === 'reading') void read()
  })
  useEffect(() => catchUp(), [])

  if (status === 'gone') return null

  // A wish shows before it is saved, but not while it is unclear whether anyone is signed in.
  const on = (kind: Kind) => (saved || signedIn ? want[kind] : undefined) ?? saved?.[kind] ?? false
  const own = ready ? saved !== null && on('like') : (saved?.like ?? false)
  const count = shown.likes + Number(own)
  const linked = asked && !!saved?.favorite && on('favorite')
  const content = status === 'failed' ? view : ready ? (problem ?? (linked ? LINK : null)) : null

  const focus = (kind: Kind) =>
    part.current?.querySelector<HTMLElement>(`[data-action="${kind}"]`)?.focus()

  const button = (kind: Kind) => ({
    action: kind,
    icon: icons[kind],
    pressed: ready ? on(kind) : undefined,
    waiting: !ready || mustWait,
    describedBy: mustWait ? noticeId : undefined,
    onClick: () => {
      setLast(kind)
      // A click on a button that cannot be used, or for a new favorite, shows the notice again.
      if (!ready || mustWait || kind === 'favorite') setClosed(null)
      if (!ready) return
      if (kind === 'favorite' && !mustWait) setAsked(!on(kind))
      store.ask(kind, !on(kind))
    },
  })

  return (
    <div ref={part} className={styles.part}>
      <RailButton
        {...button('like')}
        label={`${words.like} ${count.toLocaleString('en-US')}`}
        count={shortCount(count)}
      />
      <RailButton {...button('favorite')} label={words.favorite} />
      <RailTip
        id={noticeId}
        owner={part}
        open={content !== null && closed !== content}
        onClose={(back) => {
          if (back) focus(last)
          setClosed(content)
        }}
      >
        {content !== null && (
          <>
            {status === 'failed' && (
              <>
                <span>{words.readFailed}</span>
                <button
                  type="button"
                  className={notice.tipButton}
                  aria-disabled={retrying}
                  onClick={() => {
                    if (retrying) return
                    // The button goes once the likes are read; the keyboard goes on from here.
                    focus('like')
                    setRetrying(true)
                    void read()
                  }}
                >
                  {words.retry}
                </button>
              </>
            )}
            {ready && problem && (
              <Notice
                failure={problem.failure}
                authUrl={authUrl}
                signInKey="signInToReact"
                other={t('notSaved')}
                onRetry={() => {
                  // The retry button is about to go.
                  focus(problem.kind)
                  store.ask(problem.kind, problem.target)
                }}
                onExpire={store.dismiss}
              />
            )}
            {ready && linked && <a href="/me">{t('viewFavorites')}</a>}
          </>
        )}
      </RailTip>
    </div>
  )
}
