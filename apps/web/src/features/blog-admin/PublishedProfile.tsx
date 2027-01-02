import { writeStyles as styles } from '@/features/post-authoring'
import type { ReviewedProfile } from '@/lib/api-client'
import own from './blog-admin.module.css'
import type { AdminKey } from './messages'
import { useAdminText } from './useAdminText'
import { withAuthored } from './withAuthored'

/** Whether approving the post makes something of its writer's profile public too. */
export const isPublishedToo = (
  profile: ReviewedProfile | null | undefined,
): profile is ReviewedProfile => !!profile && (profile.first || profile.changed)

/**
 * What approving the post makes public besides it: the site owner approves only what stands here.
 * All of it is a stranger's words, shown as text and set apart.
 */
export default function PublishedProfile({ profile }: { profile: ReviewedProfile }) {
  const t = useAdminText()
  const { current } = profile
  // One line at most: letters of two alphabets say more about the name than rare ones.
  const odd = profile.mixedScripts
    ? 'mixedScripts'
    : profile.uncommonLetters
      ? 'uncommonLetters'
      : null

  function row(label: AdminKey, text: string, now: string | undefined) {
    return (
      <>
        <dt>{t(label)}</dt>
        <dd className={own.words}>
          {text ? <bdi>{text}</bdi> : t('notFilledIn')}
          {now !== undefined && now !== text && (
            <span className={own.before}>
              {now ? withAuthored(t, 'publicNow', { text: now }) : t('publicNowEmpty')}
            </span>
          )}
        </dd>
      </>
    )
  }

  return (
    <section className={`${styles.card} ${own.panel}`} aria-labelledby="published-too">
      <h2 id="published-too" className={styles.subtitle}>
        {t('profileTitle')}
      </h2>
      <dl className={own.details}>
        {row('penName', profile.name, current?.name)}
        <dt>{t('pageAddress')}</dt>
        <dd>{`/authors/${profile.handle}/`}</dd>
        {row('bio', profile.bio, current?.bio)}
      </dl>
      {odd && <p className={styles.tip}>{t(odd)}</p>}
    </section>
  )
}
