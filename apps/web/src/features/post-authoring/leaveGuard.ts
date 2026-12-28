/** Asks before the author leaves something unsaved behind (design D7). */

const QUESTION = '有还没保存的内容，确定离开？'

/** Whether following the link takes this tab away from the page. */
function leaves(event: MouseEvent, link: HTMLAnchorElement): boolean {
  if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) {
    return false
  }
  if ((link.target && link.target !== '_self') || link.hasAttribute('download')) return false
  if (link.protocol !== 'http:' && link.protocol !== 'https:') return false
  const samePage = link.href.split('#')[0] === window.location.href.split('#')[0]
  return !(samePage && link.hash)
}

/** Returns what takes the guard away again. */
export function installLeaveGuard(isDirty: () => boolean): () => void {
  /** The author has just agreed to leave, so the browser need not ask as well. */
  let agreed = false

  function click(event: MouseEvent) {
    const link = event.target instanceof Element ? event.target.closest('a') : null
    if (!link || !leaves(event, link) || !isDirty()) return
    agreed = window.confirm(QUESTION)
    if (!agreed) event.preventDefault()
  }

  function unload(event: BeforeUnloadEvent) {
    if (isDirty() && !agreed) event.preventDefault()
    agreed = false
  }

  // Capturing, to come before the links of the header: those never unload the page.
  window.addEventListener('click', click, true)
  window.addEventListener('beforeunload', unload)
  return () => {
    window.removeEventListener('click', click, true)
    window.removeEventListener('beforeunload', unload)
  }
}
