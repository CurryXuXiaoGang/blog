// Next logs these two itself, with the whole address of the request.
const NEXT_MARKERS = ['Failed to proxy ', 'Failed to handle request for ']

/** Cuts from the first '?' of the address so that a query string never reaches the site's logs. */
export function stripQuery(arg: unknown): unknown {
  if (typeof arg !== 'string') return arg
  // Not only at the start: Next's logger glues its icon onto the front of the message.
  const marker = NEXT_MARKERS.find((text) => arg.includes(text))
  if (marker === undefined) return arg
  const query = arg.indexOf('?', arg.indexOf(marker) + marker.length)
  return query === -1 ? arg : arg.slice(0, query)
}
