import type { AdminApi } from '@/lib/admin-api'
import { useWriteText } from './useWriteText'
import styles from './write.module.css'

/** What came back when the profile was read; null until it has. */
export type ProfileRead = Awaited<ReturnType<AdminApi['profile']>> | null

/**
 * The name a post of this author will show, once it is known that it will show one: a new one that
 * waits for the site owner is accepted along with the post.
 */
export function penNameOf(profile: ProfileRead) {
  if (!profile?.ok) return undefined
  // An API from before has no `proposal`.
  const { name, proposal } = profile.data
  return proposal?.state === 'pending' ? proposal.name : name
}

/**
 * Under which name the post will appear, and who can read drafts. A failure here says nothing about
 * the draft, so only the name is left out; saving reports its own.
 */
export default function BylineNote({ profile }: { profile: ProfileRead }) {
  const t = useWriteText()
  // Nothing until it is known that author profiles are on.
  if (!profile || (!profile.ok && profile.failure.kind === 'profiles_off')) return null
  const name = penNameOf(profile)
  return (
    <div>
      {name !== undefined && <p className={styles.hint}>{t('bylineName', { name })}</p>}
      <p className={styles.hint}>{t('draftPrivacy')}</p>
    </div>
  )
}
