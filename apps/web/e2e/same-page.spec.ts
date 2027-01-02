/**
 * The comparison behind the "signed in or not, the same page" specs: the numbers Next gives the
 * rows of its data may differ between two renders, nothing they say may.
 */
import { expect, test } from '@playwright/test'
import { expectSamePage } from './same-page'

const script = (call: unknown) => `<script>self.__next_f.push(${JSON.stringify(call)})</script>`

/** A document with `data` as the data Next appends for React, in two pieces. */
function page(data: string, markup = '<main>正文</main>'): string {
  const half = Math.floor(data.length / 2)
  return [
    `<html><body>${markup}`,
    script([0]),
    script([1, data.slice(0, half)]),
    script([1, data.slice(half)]),
    '</body></html>',
  ].join('')
}

const lines = (...rows: string[]) => rows.map((row) => `${row}\n`).join('')
const link = (href: string, text: string) =>
  `["$","a",null,{"href":"${href}","children":"${text}"}]`
/** A text row says its length in bytes and has no line break after it. */
const text = (id: string, value: string) =>
  `${id}:T${Buffer.byteLength(value).toString(16)},${value}`

const HINT = ':HL["/a.css","style"]'
const ROOT = '0:{"tree":["$L1","$L2","$3"],"body":"$4"}'
const ONE = '1:I[100,["$5"],"IconMark"]'
const TWO = '2:I[200,["$5"],"DocumentTitle"]'
const THREE = `3:["$","div",null,{"title":"甲","children":[${link('/', '首页')},"$3:props:title"]}]`
const FIVE = '5:"/chunk.js"'
const BODY = text('4', '长段落\n第二行')
const BASE = lines(HINT, ROOT, ONE, TWO, THREE, FIVE) + BODY

/** BASE with every row but the first numbered and ordered differently. */
const RENUMBERED =
  text('a', '长段落\n第二行') +
  lines(
    '1f:"/chunk.js"',
    '2:I[100,["$1f"],"IconMark"]',
    '1:I[200,["$1f"],"DocumentTitle"]',
    `b:["$","div",null,{"title":"甲","children":[${link('/', '首页')},"$b:props:title"]}]`,
    '0:{"tree":["$L2","$L1","$b"],"body":"$a"}',
    HINT,
  )

/** BASE with one piece replaced; the piece has to be there. */
function changed(from: string, to: string): string {
  expect(BASE).toContain(from)
  return BASE.replace(from, () => to)
}

/** The comparison said no, as opposed to falling over on data it could not read. */
function expectDifferent(actual: string, expected: string): void {
  let failure: unknown
  try {
    expectSamePage(actual, expected)
  } catch (error) {
    failure = error
  }
  expect(failure).toHaveProperty('matcherResult')
}

test.describe('公开页面不依赖登录状态 / 页面比较不看行编号', () => {
  test('同样的内容、行编号和次序不同：相同', () => {
    expectSamePage(page(RENUMBERED), page(BASE))
  })

  const differences: [string, string][] = [
    ['某行的文字变了', changed('首页', '写作')],
    ['长文本行变了', changed(BODY, text('4', '长段落\n另一行'))],
    [
      '内容里多一个「写作」链接',
      changed(link('/', '首页'), `${link('/', '首页')},${link('/write', '写作')}`),
    ],
    ['多一行', BASE + lines(`6:${link('/write', '写作')}`)],
    ['多一行与已有行一样的', BASE + lines('6:"/chunk.js"')],
    ['少一行', changed(`${TWO}\n`, '')],
    ['少一行资源提示', changed(`${HINT}\n`, '')],
    ['引用指向另一行', changed('"$L2","$3"', '"$L1","$3"')],
    ['两个引用指向对调', changed('"$L1","$L2"', '"$L2","$L1"')],
    ['两行内容互换', changed(`${ONE}\n${TWO}`, `1${TWO.slice(1)}\n2${ONE.slice(1)}`)],
    ['路径引用指向另一处', changed('$3:props:title', '$3:props:children:0:props:href')],
    ['引用方式变了', changed('"$L1"', '"$1"')],
  ]
  for (const [name, data] of differences) {
    test(`${name}：不同`, () => {
      expectDifferent(page(data), page(BASE))
      expectDifferent(page(BASE), page(data))
    })
  }

  /** A stream takes several rows under one number: opened, its values, closed with no value. */
  const stream = (id: string, ...values: string[]) =>
    lines(`${id}:X`, ...values.map((value) => `${id}:"${value}"`), `${id}:C`)
  const streamed = (id: string, ...values: string[]) =>
    page(lines(`0:{"v":"$${id}"}`) + stream(id, ...values))

  test('一个编号占几行：换了编号仍相同', () => {
    expectSamePage(streamed('a', '甲', '乙'), streamed('7', '甲', '乙'))
  })

  test('一个编号占几行：少一个值、次序换了都不同', () => {
    for (const other of [streamed('7', '甲'), streamed('7', '乙', '甲')]) {
      expectDifferent(other, streamed('7', '甲', '乙'))
    }
  })

  test('路径引用中途经过另一个引用：路径不同就不同', () => {
    const through = (part: string) =>
      page(lines(`0:["$1","$2:link:${part}"]`, '1:{"title":"甲","href":"/"}', '2:{"link":"$1"}'))
    expectDifferent(through('title'), through('href'))
  })

  const unreadable: [string, string][] = [
    ['长文本行的长度不是数', lines('0:"$1"') + '1:Tzz,甲\n'],
    ['长文本行没写完', lines('0:"$1"') + '1:Tff,甲'],
    ['末行没有换行', '0:"甲"'],
  ]
  for (const [name, data] of unreadable) {
    test(`${name}：报错`, () => {
      expect(() => expectSamePage(page(data), page(data))).toThrow('读不懂')
    })
  }

  test('长文本行是原文，不当引用展开', () => {
    const literal = (value: string) =>
      page(lines('0:["$1","$2"]', '2:{"甲":1,"乙":1}') + text('1', value))
    expectDifferent(literal('$2:甲'), literal('$2:乙'))
  })

  test('成环的引用改指：不同', () => {
    const cycle = (next: string) =>
      page(lines('0:["$1","$2"]', '1:{"next":"$2"}', `2:{"next":"${next}"}`))
    expectDifferent(cycle('$2'), cycle('$1'))
  })

  test('指向两个不存在的部分：不同', () => {
    const missing = (part: string) => page(lines(`0:"$1:${part}"`, '1:{}'))
    expectDifferent(missing('甲'), missing('乙'))
  })

  test('引用落在一样的两行里的哪一行：不同', () => {
    const three = (middle: string) => page(lines(`0:["$1","${middle}","$2"]`, '1:"甲"', '2:"甲"'))
    expectDifferent(three('$1'), three('$2'))
  })

  test('HTML 标记不同：不同', () => {
    const other = page(BASE, '<main>正文<a href="/write">写作</a></main>')
    expectDifferent(other, page(BASE))
  })
})
