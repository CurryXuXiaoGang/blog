import { readText } from '@/features/post-reactions/readMessages'
import type { Lang } from '@/lib/i18n/lang'
import styles from './follow.module.css'
import FollowLoader from './FollowLoader'
import { followText } from './followText'

/**
 * The follow button as the first screen shows it. It is drawn here, on the server, in both
 * languages, so that the browser does not download what only draws it; what it does comes in a
 * chunk of its own (design D9).
 */
export default function FollowButton({ handle }: { handle: string }) {
  // Until its script is here the button cannot be used.
  const shell = (lang: Lang) => ({
    button: (
      <button type="button" className={styles.button} aria-pressed={false} aria-disabled>
        {followText[lang].follow}
      </button>
    ),
    lost: <span>{readText[lang].readFailed}</span>,
    retry: readText[lang].retry,
  })
  return (
    <FollowLoader
      handle={handle}
      look={styles.follow!}
      lostLook={styles.lost!}
      retryLook={styles.retry!}
      shells={{ zh: shell('zh'), en: shell('en') }}
    />
  )
}
