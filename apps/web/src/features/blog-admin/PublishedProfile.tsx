import { writeStyles as styles } from '@/features/post-authoring'
import type { ReviewedProfile } from '@/lib/api-client'
import own from './blog-admin.module.css'
import ProfileField from './ProfileField'
import { useAdminText } from './useAdminText'

/** Whether approving the post makes something of its writer's profile public too. */
export const isPublishedToo = (
  profile: ReviewedProfile | null | undefined,
): profile is ReviewedProfile => !!profile && (profile.first || profile.changed)

/** What to point out about a pen name: one line at most, as mixed alphabets say more than rare
 * letters do (design D33 of add-profile-review). */
export const nameNote = (profile: { mixedScripts: boolean; uncommonLetters: boolean }) =>
  profile.mixedScripts ? 'mixedScripts' : profile.uncommonLetters ? 'uncommonLetters' : null

/**
 * What approving the post makes public besides it: the site owner approves only what stands here.
 * All of it is a stranger's words, shown as text and set apart.
 */
export default function PublishedProfile({ profile }: { profile: ReviewedProfile }) {
  const t = useAdminText()
  const { current } = profile
  const odd = nameNote(profile)

  return (
    <section className={`${styles.card} ${own.panel}`} aria-labelledby="published-too">
      <h2 id="published-too" className={styles.subtitle}>
        {t('profileTitle')}
      </h2>
      <dl className={own.details}>
        <ProfileField label="penName" next={profile.name} now={current?.name} />
        <dt>{t('pageAddress')}</dt>
        <dd>{`/authors/${profile.handle}/`}</dd>
        <ProfileField label="bio" next={profile.bio} now={current?.bio} />
      </dl>
      {odd && <p className={styles.tip}>{t(odd)}</p>}
    </section>
  )
}
