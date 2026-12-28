/**
 * The authoring API refuses a whole save over one character it cannot store, and the author could
 * not see which. So the inputs never hold such a character (design D19).
 */

const LINE_BREAK_OR_TAB = /\r\n|[\t\n\v\f\r\x85\u2028\u2029]/g
// With the u flag a pair of surrogates is one character, so only lone ones match.
const NOT_IN_A_LINE = /[\x00-\x1f\x7f-\x9f]|\p{Surrogate}/gu
const NOT_IN_A_BODY = /\x00|\p{Surrogate}/gu

/** For the title, summary and address. */
export function cleanLine(text: string): string {
  return text.replace(LINE_BREAK_OR_TAB, ' ').replace(NOT_IN_A_LINE, '')
}

export function cleanBody(text: string): string {
  return text.replace(NOT_IN_A_BODY, '')
}
