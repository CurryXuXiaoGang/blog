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
}

/** One term of a profile that waits, the same wherever the site owner reads it. */
export default function ProfileField({ label, next, now }: Props) {
  const t = useAdminText()
  return (
    <>
      <dt>{t(label)}</dt>
      <dd className={own.words}>
        {next ? <bdi>{next}</bdi> : t('notFilledIn')}
        {now !== undefined && now !== next && (
          <span className={own.before}>
            {now ? withAuthored(t, 'publicNow', { text: now }) : t('publicNowEmpty')}
          </span>
        )}
      </dd>
    </>
  )
}
