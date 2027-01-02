/**
 * Whether the reader follows one author, and what they want. All buttons for an author share one
 * store, so that a page with two of them asks once and shows the same. As with likes, a click shows
 * at once, requests go out one at a time, and the last click decides how it ends.
 */
import { getFollowState, setFollow, type FollowState } from '@/lib/api-client'
import { callReader, type ReaderFailure } from '@/lib/reader-api'

export interface FollowSnapshot {
  /** As last saved; null until it has been read. */
  saved: FollowState | null
  /** What the clicks still being sent ask for. */
  want?: boolean
  /** The last read failed; a click reads again. */
  unread: boolean
  problem: { target: boolean; failure: ReaderFailure } | null
}

export type FollowStore = ReturnType<typeof create>

const stores = new Map<string, FollowStore>()

/** The one store of this author, made when there is none. */
export function followStore(handle: string, authUrl: string): FollowStore {
  const found = stores.get(handle)
  if (found) return found
  const made = create(handle, authUrl)
  stores.set(handle, made)
  return made
}

/**
 * For a restore from the back-forward cache only: lets the next `followStore` read anew, and stops
 * this one from writing. Someone else may be signed in by now, and what is still queued was the
 * wish of the reader before.
 */
export function forget(handle: string, store: FollowStore): void {
  store.discard()
  // Not one made since, by the other button of the same author.
  if (stores.get(handle) === store) stores.delete(handle)
}

function create(handle: string, authUrl: string) {
  let state: FollowSnapshot = { saved: null, unread: false, problem: null }
  const listeners = new Set<() => void>()
  let sending = false
  let discarded = false
  // The last request got no usable answer: it may have been carried out all the same.
  let unsure = false
  let reading: Promise<ReaderFailure | null> | null = null

  const limited = () => state.problem?.failure.kind === 'rate_limited'

  function set(patch: Partial<FollowSnapshot>): void {
    state = { ...state, ...patch }
    listeners.forEach((listen) => listen())
  }

  /** Reads what is saved, once; everyone waits for the same answer. */
  function load(): Promise<ReaderFailure | null> {
    if (state.saved) return Promise.resolve(null)
    reading ??= callReader(authUrl, (options) =>
      getFollowState({ ...options, body: { handle } }),
    ).then((result) => {
      reading = null
      set(result.ok ? { saved: result.data, unread: false } : { unread: true })
      return result.ok ? null : result.failure
    })
    return reading
  }

  async function settle(): Promise<ReaderFailure | null> {
    const unread = await load()
    if (discarded) return null
    if (unread) return unread
    while (!state.saved!.self && (unsure || state.saved!.following !== state.want)) {
      const following = state.want!
      // Asked in here too: after renewing a login the request is sent a second time.
      const result = await callReader(authUrl, async (options) =>
        discarded ? {} : setFollow({ ...options, body: { handle, following } }),
      )
      if (discarded) return null
      if (result.ok) {
        unsure = false
        // Only `following`: the answer to a cancellation never says that this is oneself.
        set({ saved: { ...state.saved!, following } })
        continue
      }
      const { failure } = result
      if (failure.kind === 'network' || failure.kind === 'server') unsure = true
      // Whatever is wanted by now, asking again would be refused as well.
      if (failure.kind === 'rate_limited' || state.want === following) return failure
    }
    return null
  }

  // On the way into the back-forward cache, where the next reader may be someone else: an answer
  // can arrive before pageshow does. Heard here because the button may have left the page.
  function leave(event: PageTransitionEvent): void {
    if (event.persisted) forget(handle, store)
  }

  /** With no button showing it and nothing left to send, the next visit reads anew. */
  function release(): void {
    if (listeners.size === 0 && !sending && stores.get(handle) === store) stores.delete(handle)
  }

  async function send(): Promise<void> {
    if (sending) return
    sending = true
    window.addEventListener('pagehide', leave)
    const failure = await settle()
    window.removeEventListener('pagehide', leave)
    sending = false
    const target = state.want!
    // Without the wish, what is shown goes back to what is saved.
    set({ want: undefined, ...(failure && { problem: { target, failure } }) })
    release()
  }

  const store = {
    snapshot: () => state,
    subscribe(listen: () => void) {
      listeners.add(listen)
      // React may unsubscribe and subscribe again at once (Strict Mode).
      if (!stores.has(handle)) stores.set(handle, store)
      return () => {
        listeners.delete(listen)
        // Left with the page: what is saved may have changed by the next visit. What is still
        // being sent goes on, so that the last click decides.
        release()
      }
    },
    load,
    discard: () => void (discarded = true),
    ask(target: boolean): void {
      if (limited()) return
      set({ want: target, problem: null })
      void send()
    },
    dismiss: () => set({ problem: null }),
  }
  return store
}
