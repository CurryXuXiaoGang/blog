/**
 * What the reader has done with one post, and what they want. A click shows at once; requests for
 * one button go out one at a time, and the last click decides how it ends.
 */
import {
  favoritePost,
  getMyReactions,
  likePost,
  unfavoritePost,
  unlikePost,
} from '@/lib/api-client'
import { callReader, type ReaderFailure } from '@/lib/reader-api'

export type Kind = 'like' | 'favorite'

export interface Snapshot {
  /** As last saved; null until it has been read. */
  saved: Record<Kind, boolean> | null
  /** What the clicks still being sent ask for. */
  want: Partial<Record<Kind, boolean>>
  /** The likes; once `saved` is known, only those of other readers. */
  likes: number
  problem: { kind: Kind; target: boolean; failure: ReaderFailure } | null
}

const add = { like: likePost, favorite: favoritePost }
const cancel = { like: unlikePost, favorite: unfavoritePost }

export function createReactions(slug: string, authUrl: string, likes: number) {
  let state: Snapshot = { saved: null, want: {}, likes, problem: null }
  const listeners = new Set<() => void>()
  const sending = new Set<Kind>()
  // Whose last request got no usable answer: it may have been carried out all the same, so what
  // `saved` says is not certain until a later one succeeds.
  const unsure = new Set<Kind>()
  let reading: Promise<ReaderFailure | null> | null = null

  /** The limit counts both buttons together. The notice takes `problem` away once it is over. */
  const limited = () => state.problem?.failure.kind === 'rate_limited'

  function set(patch: Partial<Snapshot>): void {
    state = { ...state, ...patch }
    listeners.forEach((listen) => listen())
  }

  /** Reads what is saved, once; both buttons and the page wait for the same answer. */
  function load(): Promise<ReaderFailure | null> {
    if (state.saved) return Promise.resolve(null)
    reading ??= callReader(authUrl, (options) =>
      getMyReactions({ ...options, path: { slug } }),
    ).then((result) => {
      reading = null
      if (!result.ok) return result.failure
      const { liked, favorited } = result.data
      // The likes were read earlier, and may not have this reader's in them yet.
      set({
        saved: { like: liked, favorite: favorited },
        likes: Math.max(0, likes - (liked ? 1 : 0)),
      })
      return null
    })
    return reading
  }

  async function settle(kind: Kind): Promise<ReaderFailure | null> {
    const unread = await load()
    if (unread) return unread
    while (unsure.has(kind) || state.saved![kind] !== state.want[kind]) {
      const target: boolean = state.want[kind]!
      const result = await callReader(authUrl, (options) =>
        (target ? add : cancel)[kind]({ ...options, path: { slug } }),
      )
      if (result.ok) {
        unsure.delete(kind)
        set({ saved: { ...state.saved!, [kind]: target } })
        continue
      }
      const { failure } = result
      if (failure.kind === 'network' || failure.kind === 'server') unsure.add(kind)
      // Whatever is wanted by now, asking again would be refused as well.
      if (failure.kind === 'rate_limited' || state.want[kind] === target) return failure
    }
    return null
  }

  async function send(kind: Kind): Promise<void> {
    if (sending.has(kind)) return
    sending.add(kind)
    const failure = await settle(kind)
    sending.delete(kind)
    const { [kind]: target = false, ...want } = state.want
    // Without the wish, what is shown goes back to what is saved.
    // Having to wait is said until the wait is over, whatever else fails meanwhile.
    const tell = failure && (failure.kind === 'rate_limited' || !limited())
    set({ want, ...(tell && { problem: { kind, target, failure } }) })
  }

  return {
    snapshot: () => state,
    subscribe(listen: () => void) {
      listeners.add(listen)
      return () => void listeners.delete(listen)
    },
    load,
    ask(kind: Kind, target: boolean): void {
      if (limited()) return
      set({ want: { ...state.want, [kind]: target }, problem: null })
      void send(kind)
    },
    dismiss: () => set({ problem: null }),
  }
}
