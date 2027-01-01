/**
 * The reasons the API gives, worded here from their codes so that they follow the language
 * (design D7, D8). A code not known here gets the general line, never the API's own sentence.
 */
import type { FieldError } from '@/lib/api-client'
import { zh, type Problem, type WriteKey } from './messages'
import { limitText, wholeSize } from './usage'

const UNKNOWN: Problem = { key: 'serverBroke' }
// the only limit an API from before `limitBytes` had
const FORMER_LIMIT_BYTES = 2 * 1024 ** 3

const REFUSALS = new Map<string, WriteKey>([
  ['unsupported_type', 'unsupportedType'],
  ['animated', 'animatedNotGif'],
  ['too_large_dimensions', 'dimensionsTooLarge'],
  ['corrupt', 'incompleteFile'],
  ['too_large', 'tooLarge'],
  ['id_in_use', 'idInUse'],
  ['media_gone', 'mediaGone'],
  ['site_full', 'siteFull'],
  ['upload_busy', 'uploadBusy'],
  ['upload_timeout', 'slowTimeout'],
  ['storage_unavailable', 'storageUnavailable'],
  ['slug_taken', 'slugTaken'],
  ['missing_image', 'missingImage'],
  // what the site owner is told when deciding on a submission
  ['writer_leaving', 'writerLeaving'],
  ['review_busy', 'reviewBusy'],
  // approving only: a writer's own missing profile is a kind of its own, worded by ProfileForm
  ['profile_missing', 'writerNoPenName'],
  ['profile_changed', 'profileChanged'],
  ['profile_busy', 'profileBusy'],
  ['name_taken', 'nameTaken'],
  ['name_reserved', 'nameReserved'],
  ['name_invalid', 'forbiddenChars'],
  ['bio_invalid', 'forbiddenChars'],
])

const TOO_LONG = new Map<string, Problem>([
  ['title', { key: 'maxChars', values: { n: 120 } }],
  ['summary', { key: 'maxChars', values: { n: 300 } }],
  ['slug', { key: 'maxChars', values: { n: 200 } }],
  ['bodyMarkdown', { key: 'maxBodyChars' }],
  ['tags', { key: 'maxChars', values: { n: 30 } }],
])

/** Why an upload or restore was refused. An API from before `params` sends none. */
export function refusalProblem(code: string, params?: Record<string, number>): Problem {
  // always over 1 MB when storage is full, so the size reads the same in both languages
  if (code === 'storage_full' && params?.usedBytes !== undefined) {
    const limit = limitText(params.limitBytes ?? FORMER_LIMIT_BYTES)
    return { key: 'storageFull', values: { used: wholeSize(params.usedBytes), limit } }
  }
  if (code === 'daily_limit' && params?.limit !== undefined) {
    return { key: 'dailyLimit', values: { n: params.limit } }
  }
  const key = REFUSALS.get(code)
  return key ? { key } : UNKNOWN
}

/** Too many writes in a minute; `saving` where the page saves again by itself. */
export function tooFastProblem(seconds: number, saving = false): Problem {
  // Never "in 0 s": this page waits a second at least.
  return { key: saving ? 'tooFastSaving' : 'tooFast', values: { n: Math.max(1, seconds) } }
}

export function fieldProblem({ field, code, message }: FieldError): Problem {
  if (code === 'required') return { key: 'requiredToPublish' }
  if (code === 'name_length') return { key: 'nameLength', values: { n: 30 } }
  if (code === 'bio_length') return { key: 'maxChars', values: { n: 100 } }
  if (code === 'too_long') return TOO_LONG.get(field) ?? UNKNOWN
  if (code === 'invalid_format') {
    // The API has this one code for both: only its sentence tells them apart (design D8).
    const address = field === 'slug' && message !== zh.forbiddenChars
    return { key: address ? 'slugRule' : 'forbiddenChars' }
  }
  if (code === 'too_many' && field === 'tags') return { key: 'tagLimit', values: { n: 5 } }
  return refusalProblem(code)
}
