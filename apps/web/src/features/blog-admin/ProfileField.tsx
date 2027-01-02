import own from './blog-admin.module.css'
import type { AdminKey } from './messages'
import { useAdminText } from './useAdminText'
import { withAuthored } from './withAuthored'

type Props = {
  label: AdminKey
  /** What will be public. */
  next: string
  /** What is public now; undefined when readers see nothing of this writer yet. */
  now: string | undefined
  /** Put on what says the public value, wherever that stands, for a button to be described by. */
  nowId?: string
}

/** One term of a profile that waits, the same wherever the site owner reads it. */
export default function ProfileField({ label, next, now, nowId }: Props) {
  const t = useAdminText()
  const differs = now !== undefined && now !== next
  return (
    <>
      <dt>{t(label)}</dt>
      <dd className={own.words} id={differs ? undefined : nowId}>
        {next ? <bdi>{next}</bdi> : t('notFilledIn')}
        {differs && (
          <span className={own.before} id={nowId}>
            {now ? withAuthored(t, 'publicNow', { text: now }) : t('publicNowEmpty')}
          </span>
        )}
      </dd>
    </>
  )
}
