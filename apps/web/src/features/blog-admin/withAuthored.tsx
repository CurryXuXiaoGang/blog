import { Fragment, type ReactNode } from 'react'
import type { AdminKey } from './messages'
import type { AdminTranslate } from './useAdminText'

/**
 * A sentence of the site's with a writer's words in it. What they wrote is set apart, so that a
 * character that turns text around cannot turn the sentence around with it.
 */
export function withAuthored(
  t: AdminTranslate,
  key: AdminKey,
  authored: Record<string, string>,
  values: Record<string, string | number> = {},
  /** The language of what they wrote, where it is not that of the sentence around it. */
  lang?: string,
): ReactNode {
  // Holes with no value stay in the sentence; the odd parts are their names.
  return t(key, values)
    .split(/\{(\w+)\}/)
    .map((part, index) =>
      index % 2 === 0 ? (
        <Fragment key={index}>{part}</Fragment>
      ) : (
        <bdi key={index} lang={lang}>
          {authored[part]}
        </bdi>
      ),
    )
}
