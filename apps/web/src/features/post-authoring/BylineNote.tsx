import type { AdminApi } from '@/lib/admin-api'
import { useWriteText } from './useWriteText'
import styles from './write.module.css'

/** What came back when the profile was read; null until it has. */
export type ProfileRead = Awaited<ReturnType<AdminApi['profile']>> | null

/** Posts are signed unless author profiles are known to be off. */
export const isUnsigned = (profile: ProfileRead) =>
  profile !== null && !profile.ok && profile.failure.kind === 'profiles_off'

/**
 * Under which name the post will appear, and who can read drafts. A failure here says nothing about
 * the draft, so only the name is left out; saving reports its own.
 */
export default function BylineNote({ profile }: { profile: ProfileRead }) {
  const t = useWriteText()
  // Nothing until it is known that author profiles are on.
  if (!profile || isUnsigned(profile)) return null
  return (
    <div>
      {profile.ok && <p className={styles.hint}>{t('bylineName', { name: profile.data.name })}</p>}
      <p className={styles.hint}>{t('draftPrivacy')}</p>
    </div>
  )
}
