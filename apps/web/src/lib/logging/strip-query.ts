// Next logs these two itself, with the whole address of the request.
const NEXT_PREFIXES = ['Failed to proxy ', 'Failed to handle request for ']

/** Cuts from the first '?' so that a query string never reaches the site's logs. */
export function stripQuery(arg: unknown): unknown {
  if (typeof arg !== 'string' || !NEXT_PREFIXES.some((prefix) => arg.startsWith(prefix))) {
    return arg
  }
  const query = arg.indexOf('?')
  return query === -1 ? arg : arg.slice(0, query)
}
