import type { AdminFailure } from '@/lib/admin-api'
import type { AdminKey } from './messages'

/** Why a decision was not carried out, for the reasons that have words of their own. */
export function failureKey(failure: AdminFailure, otherwise: AdminKey): AdminKey {
  if (failure.kind === 'writer_leaving') return 'writerLeaving'
  if (failure.kind === 'review_busy') return 'reviewBusy'
  if (failure.kind === 'writer_busy') return 'writerBusy'
  if (failure.kind === 'profile_changed') return 'profileChanged'
  if (failure.kind === 'profile_missing') return 'profileMissing'
  if (failure.kind === 'validation') {
    const codes = failure.errors.map((error) => error.code)
    if (codes.includes('slug_taken')) return 'slugTaken'
    if (codes.includes('missing_image')) return 'missingImage'
    if (codes.includes('name_taken')) return 'nameTaken'
  }
  return otherwise
}

/** What the server says is wrong with a typed reason. */
export function reasonProblem(failure: AdminFailure): AdminKey | null {
  if (failure.kind !== 'validation') return null
  const code = failure.errors.find((error) => error.field === 'reason')?.code
  if (code === 'required') return 'reasonRequired'
  if (code === 'too_long') return 'reasonTooLong'
  return code ? 'reasonForbidden' : null
}
