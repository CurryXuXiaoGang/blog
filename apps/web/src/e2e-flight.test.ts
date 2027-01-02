// @vitest-environment node
/**
 * The comparison of two answers in e2e/follows.spec.ts (e2e/flight.ts): the order in which Next
 * numbered the rows must not count, and everything else must. It lives here because Vitest only
 * collects tests under src/.
 */
import { describe, expect, it } from 'vitest'
import { asAnswered } from '../e2e/flight'

/** A page whose data arrives in these pieces, as Next writes them. */
const page = (...pieces: string[]) =>
  `<main>same</main>${pieces
    .map((piece) => `<script>self.__next_f.push([1,${JSON.stringify(piece)}])</script>`)
    .join('')}`

const rows = (list: string[]) => list.map((row) => `${row}\n`).join('')

// The shape of the two answers of the failed run: 22 and 23 the other way round.
const FIRST = [
  '1:"$Sreact.fragment"',
  '4:"/_next/static/chunks/a.js"',
  '0:{"t":["$","$1","c",{"children":["$L22","$L23"]}],"q":"$Q3","m":"$22:props:children"}',
  ':HL["/_next/static/chunks/b.css","style"]',
  '3:[["k","$23:props:name"]]',
  '22:["$","article",null,{"children":"$$23 costs $22, $$L22","n":"$n22"}]',
  '23:I[5545,["$4"],"IconMark"]',
]
const SECOND = [
  '1:"$Sreact.fragment"',
  ':HL["/_next/static/chunks/b.css","style"]',
  '4:"/_next/static/chunks/a.js"',
  '0:{"t":["$","$1","c",{"children":["$L23","$L22"]}],"q":"$Q3","m":"$23:props:children"}',
  '3:[["k","$22:props:name"]]',
  '22:I[5545,["$4"],"IconMark"]',
  '23:["$","article",null,{"children":"$$23 costs $22, $$L22","n":"$n22"}]',
]

/** SECOND with one part of it changed. */
const changed = (from: string, to: string) => {
  const altered = SECOND.map((row) => row.replace(from, to))
  expect(altered).not.toEqual(SECOND)
  return asAnswered(page(rows(altered)))
}

describe('关注只有本人知道 / 初始页面：带与不带登录 Cookie 的 HTML 相同（比较本身）', () => {
  const first = asAnswered(page(rows(FIRST)))

  it('rows numbered in another order are the same page', () => {
    expect(asAnswered(page(rows(SECOND)))).toEqual(first)
  })

  it('a text that looks like a reference stays as written', () => {
    expect(first.join('\n')).toContain('"$$23 costs $22, $$L22"')
    expect(first.join('\n')).toContain('"$n22"')
  })

  it('one character changed in a row is another page', () => {
    expect(changed('costs', 'costz')).not.toEqual(first)
  })

  it('one more row is another page, referenced or not', () => {
    expect(asAnswered(page(rows([...SECOND, '30:"extra"'])))).not.toEqual(first)
    expect(asAnswered(page(rows([...SECOND, ':HL["/c.css","style"]'])))).not.toEqual(first)
  })

  it('a reference to another row is another page', () => {
    expect(changed('$22:props:name', '$23:props:name')).not.toEqual(first)
    expect(changed('"$L23","$L22"', '"$L23","$L23"')).not.toEqual(first)
    expect(changed('"$Q3"', '"$Q4"')).not.toEqual(first)
  })

  it('a row sent as a length and a text is read by its length, and nothing in it is renamed', () => {
    // 12 bytes: the text has a line break and characters of three bytes each.
    const long = (id: string) => `${id}:Tc,"$22"\n中文${'0:{"a":"$' + id}"}\n`
    const answer = asAnswered(page(long('5'), '6:null\n'))
    expect(answer.join('\n')).toContain('"$22"\n中文')
    expect(asAnswered(page(long('5'), '6:null\n'))).toEqual(answer)
    expect(asAnswered(page('5:Tc,"$23"\n中文0:{"a":"$5"}\n', '6:null\n'))).not.toEqual(answer)
  })

  it('a row cut between two scripts is one row, and a nonce does not count', () => {
    const whole = rows(SECOND)
    expect(asAnswered(page(whole.slice(0, 40), whole.slice(40)))).toEqual(first)
    const nonce = (value: string) => `<i nonce="${value}"></i>${page(whole)}`
    expect(asAnswered(nonce('a'))).toEqual(asAnswered(nonce('b')))
  })
})
