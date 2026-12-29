import remarkGfm from 'remark-gfm'
import remarkParse from 'remark-parse'
import { unified } from 'unified'
import { describe, expect, it, vi } from 'vitest'
import { getAlt, insertImage, removeImage, replaceBody, setAlt, shifted } from './imageMarkdown'

const URL = '/media/00000000000040008000000000000001-800x600.jpg'
const OTHER = '/media/00000000000040008000000000000002-800x600.png'

function textarea(value: string, at = value.length, end = at) {
  const input = document.createElement('textarea')
  input.value = value
  input.setSelectionRange(at, end)
  return input
}

describe('在写作页插入图片 / 插入语法', () => {
  const IMAGE = `![](${URL})`

  it.each([
    ['', 0, `${IMAGE}\n\n`],
    ['甲', 1, `甲\n\n${IMAGE}\n\n`],
    ['甲\n', 2, `甲\n\n${IMAGE}\n\n`],
    ['甲\n\n', 3, `甲\n\n${IMAGE}\n\n`],
    ['甲乙', 1, `甲\n\n${IMAGE}\n\n乙`],
    ['甲\n乙', 1, `甲\n\n${IMAGE}\n\n乙`],
    ['甲\n乙', 2, `甲\n\n${IMAGE}\n\n乙`],
    ['甲\n\n乙', 2, `甲\n\n${IMAGE}\n\n乙`],
    ['甲\n\n乙', 3, `甲\n\n${IMAGE}\n\n乙`],
    ['甲\n \n乙', 1, `甲\n\n${IMAGE}\n \n乙`],
  ])('%j 在 %i 处插入：前后各一个空行，光标停在空行后面', (before, at, after) => {
    const input = textarea(before, at)
    const typed = vi.fn()
    input.addEventListener('input', typed)

    expect(insertImage(input, URL)).not.toBeNull()

    expect(input.value).toBe(after)
    const image = after.indexOf(IMAGE) + IMAGE.length
    const skipped = /^\n[ \t]*\n/.exec(after.slice(image))![0]
    expect(input.selectionStart).toBe(image + skipped.length)
    expect(typed).toHaveBeenCalledOnce()
  })

  it('选中的文字不会被替换掉', () => {
    const input = textarea('甲乙丙', 0, 2)
    insertImage(input, URL)
    expect(input.value).toBe(`甲乙\n\n${IMAGE}\n\n丙`)
  })

  it('插入后超过 100 000 个字符时不插入，补的空行也算', () => {
    const room = 100_000 - `\n\n${IMAGE}\n\n`.length
    // 按字符数算，表情算一个
    const fits = textarea('🌲'.repeat(room))
    expect(insertImage(fits, URL)).not.toBeNull()

    const full = textarea('字'.repeat(room + 1))
    expect(insertImage(full, URL)).toBeNull()
    expect(full.value).toBe('字'.repeat(room + 1))
  })
})

describe('上传进度与失败 / 从正文删掉时收掉插入时多出来的空行', () => {
  /** 插一张图，记下删它时要用的 */
  function put(input: HTMLTextAreaElement, url: string, at?: number) {
    return { url, added: insertImage(input, url, at)!.added }
  }

  /** 像面板那样删：别的图的记录要改时换上返回的那份 */
  function remove(body: string, url: string, records: ReturnType<typeof put>[]) {
    return removeImage(body, url, records, (other, added) => {
      records.find((each) => each.url === other)!.added = added
    })
  }

  const IMG = `![](${URL})`

  it.each([
    ['删了图上面的空行', '甲\n\n乙', 2, `甲\n${IMG}\n\n乙`, '甲\n\n乙'],
    ['删了图下面的空行', '甲\n\n乙', 2, `甲\n\n${IMG}\n乙`, '甲\n\n乙'],
    ['在图上面写了一段', '甲\n乙', 1, `甲\n\n新\n${IMG}\n\n乙`, '甲\n\n新\n\n乙'],
    ['在开头的图上一行打字', '乙', 0, `前\n${IMG}\n\n乙`, '前\n\n乙'],
    ['上面两个空行，一个没动', '甲\n\n\n乙', 2, `甲\n${IMG}\n\n乙`, '甲\n\n\n乙'],
  ])('插入后作者%s：不删作者的空行，段落不并到一起', (_, before, at, edited, after) => {
    const input = textarea(before, at)
    const one = put(input, URL)
    expect(remove(edited, URL, [one])).toBe(after)
  })

  it('删一张不改另一张原来的记录', () => {
    const input = textarea('甲\n乙', 1)
    const both = [put(input, URL), put(input, OTHER)]
    const second = both[1]!.added
    const was = { ...second }

    remove(input.value, URL, both)

    expect(second).toEqual(was)
    expect(both[1]!.added).not.toEqual(was)
  })

  it('作者把这张图另抄了一行在前面：收空行的是插进来的那一张', () => {
    const input = textarea('甲\n乙', 1)
    const one = put(input, URL)
    const edited = `${IMG}\n\n丙\n\n${input.value}`
    expect(remove(edited, URL, [one])).toBe('\n丙\n\n甲\n乙')
  })

  it.each([
    ['', 0, ''],
    ['甲', 1, '甲'],
    ['甲', 0, '甲'],
    ['甲\n', 2, '甲\n'],
    ['甲\n\n', 3, '甲\n\n'],
    ['甲乙', 1, '甲\n乙'],
    ['甲\n乙', 1, '甲\n乙'],
    ['甲\n\n乙', 2, '甲\n\n乙'],
    ['甲\n\n乙', 3, '甲\n\n乙'],
    ['甲\n\n\n\n乙', 3, '甲\n\n\n\n乙'],
  ])('%j 在 %i 处插入再删掉：得到 %j', (before, at, after) => {
    const input = textarea(before, at)
    const one = put(input, URL)
    expect(removeImage(input.value, URL, [one])).toBe(after)
  })

  it.each([
    ['甲', 1, '甲\n\n乙'],
    ['', 0, '乙'],
  ])('%j 末尾插入后接着写：删掉图片，写下的文字还在、段落不并到一起', (before, at, after) => {
    const input = textarea(before, at)
    const one = put(input, URL)
    expect(removeImage(`${input.value}乙`, URL, [one])).toBe(after)
  })

  it.each([
    ['甲', 1, '甲'],
    ['甲\n乙', 1, '甲\n乙'],
    ['甲\n\n乙', 2, '甲\n\n乙'],
  ])('%j 连插两张，不论先删哪一张，两张删完都回到 %j', (before, at, after) => {
    for (const order of [
      [URL, OTHER],
      [OTHER, URL],
    ]) {
      const input = textarea(before, at)
      const both = [put(input, URL), put(input, OTHER)]
      let body = input.value
      for (const url of order) body = remove(body, url, both)
      expect(body).toBe(after)
    }
  })

  it('两张删掉一张：另一张仍独占一段', () => {
    const input = textarea('甲\n乙', 1)
    const both = [put(input, URL), put(input, OTHER)]
    expect(remove(input.value, URL, both)).toBe(`甲\n\n![](${OTHER})\n\n乙`)
  })
})

describe('填写描述文字 / 改语法里的替代文字', () => {
  it('只改这一张的方括号', () => {
    const body = `甲\n![](${OTHER})\n![旧](${URL})\n乙`
    expect(setAlt(body, URL, '示例树林')).toBe(`甲\n![](${OTHER})\n![示例树林](${URL})\n乙`)
    expect(getAlt(body, URL)).toBe('旧')
  })

  it('剔除方括号和换行', () => {
    expect(setAlt(`![](${URL})`, URL, '[一]\r\n二\n')).toBe(`![一二](${URL})`)
  })

  it('反斜杠不会吃掉右方括号，读回来是原样', () => {
    const body = setAlt(`![](${URL})`, URL, 'a\\')
    expect(body).toBe(`![a\\\\](${URL})`)
    expect(getAlt(body, URL)).toBe('a\\')
  })

  it('语法已经不在时原样返回', () => {
    expect(setAlt('甲', URL, '树')).toBe('甲')
    expect(getAlt('甲', URL)).toBeNull()
  })
})

describe('上传进度与失败 / 从正文删掉', () => {
  it.each([
    [`甲\n![](${URL})\n乙`, '甲\n乙'],
    [`![树](${URL})\n乙`, '乙'],
    [`甲\n![](${URL})`, '甲'],
    [`甲\n![](${URL})\n`, '甲\n'],
    [`甲![](${URL})乙`, '甲乙'],
    [`![](${OTHER})\n![](${URL} "题")\n`, `![](${OTHER})\n`],
    ['甲', '甲'],
  ])('%j 只删那一段', (before, after) => {
    expect(removeImage(before, URL)).toBe(after)
  })
})

describe('在写作页插入图片 / 改动经输入框写回', () => {
  it('只改变化的那一段，光标不跳到末尾', () => {
    const input = textarea(`甲\n![](${URL})\n乙`, 1)
    const typed = vi.fn()
    input.addEventListener('input', typed)

    replaceBody(input, `甲\n![树](${URL})\n乙`)

    expect(input.value).toBe(`甲\n![树](${URL})\n乙`)
    expect(input.selectionStart).toBe(1)
    expect(typed).toHaveBeenCalledOnce()
  })
})

describe('填写描述文字 / 手写的方括号与记号', () => {
  it('描述里有成对的嵌套方括号：读得出、改得了、删得掉', () => {
    const body = `甲\n![一 [二 [三]] 四](${URL})\n乙`
    expect(getAlt(body, URL)).toBe('一 [二 [三]] 四')
    expect(setAlt(body, URL, '树')).toBe(`甲\n![树](${URL})\n乙`)
    expect(removeImage(body, URL)).toBe('甲\n乙')
  })

  it('前面别的方括号不会被一起删掉', () => {
    expect(removeImage(`[注] ![a](${URL})`, URL)).toBe('[注] ')
    expect(removeImage(`![未闭合 ![a](${URL})`, URL)).toBe('![未闭合 ')
    expect(removeImage(`a](${URL})`, URL)).toBe(`a](${URL})`)
  })

  type Node = { type: string; alt?: string; url?: string; children?: Node[] }
  const imagesOf = (node: Node): Node[] => [
    ...(node.type === 'image' ? [node] : []),
    ...(node.children ?? []).flatMap(imagesOf),
  ]

  it.each([
    'a`b`c',
    '`',
    '*斜* **粗**',
    '_下划线_ __两个__',
    '~~删~~ ~一~',
    '<b>x</b> <https://example.com>',
    '&amp; &lt; &#1234;',
    'a\\*b\\',
    'www.example.com a@example.com',
  ])('描述 %j：渲染器解析出的替代文字与输入的一致', (typed) => {
    const body = setAlt(`![](${URL})\n后文 \` 与 * 收尾`, URL, typed)
    const tree = unified().use(remarkParse).use(remarkGfm).parse(body) as Node

    expect(imagesOf(tree)).toMatchObject([{ url: URL, alt: typed }])
    expect(getAlt(body, URL)).toBe(typed)
  })
})

describe('在写作页插入图片 / 插在指定位置', () => {
  it('不在光标处插入时，光标留在原处，返回下一张该插的位置', () => {
    const input = textarea('甲\n乙', 0)

    expect(insertImage(input, URL, 3)?.end).toBe(input.value.length)

    expect(input.value).toBe(`甲\n乙\n\n![](${URL})\n\n`)
    expect(input.selectionStart).toBe(0)
  })

  it.each([
    ['甲乙', '甲乙丙', 2, 2],
    ['甲乙', '前甲乙', 2, 3],
    ['前甲乙', '甲乙', 2, 1],
    ['甲乙丙', '甲', 2, 1],
  ])('%j 改成 %j 后，原来的位置 %i 移到 %i', (before, after, at, moved) => {
    expect(shifted(before, after, at)).toBe(moved)
  })
})

describe('同一张图有几处语法', () => {
  const body = `![一](${URL})\n甲\n![二](${URL})\n![](${OTHER})`

  it('描述框显示第一处的，改的时候每一处都改', () => {
    expect(getAlt(body, URL)).toBe('一')
    expect(setAlt(body, URL, '树')).toBe(`![树](${URL})\n甲\n![树](${URL})\n![](${OTHER})`)
  })

  it('从正文删掉删掉每一处', () => {
    expect(removeImage(body, URL)).toBe(`甲\n![](${OTHER})`)
  })
})

describe('拖入的落点：等处理时正文前后都改过', () => {
  it.each([
    ['ABCD', 'xxABCDyyy', 2, 4],
    ['ABCD', 'AB新CD旧', 2, 2],
    ['前文\n落点后', '新的前文\n落点后\n新的后文', 3, 5],
  ])('%j 改成 %j：位置 %i 移到 %i', (before, after, at, moved) => {
    expect(shifted(before, after, at)).toBe(moved)
  })

  it('不落在图片语法中间', () => {
    const body = `甲![树](${URL})乙`
    expect(shifted(body, body, 8)).toBe(body.length - 1)
    expect(shifted(body, body, 2)).toBe(body.length - 1)
    expect(shifted(body, body, 1)).toBe(1)
    expect(shifted('甲乙', `前![](${URL})甲乙后`, 1)).toBe(`前![](${URL})甲`.length)
  })

  it('落在选区开头：图片不进选区', () => {
    const input = textarea('甲\n选中\n乙', 2, 4)

    insertImage(input, URL, 2)

    expect(input.value.slice(input.selectionStart, input.selectionEnd)).toBe('选中')
  })
})

describe('在写作页插入图片 / 光标在列表或代码块里', () => {
  const IMAGE = `![](${URL})`

  /** `|` 是光标 */
  function insert(marked: string) {
    const at = marked.indexOf('|')
    const input = textarea(marked.slice(0, at) + marked.slice(at + 1), at)
    insertImage(input, URL)
    const caret = input.selectionStart
    return `${input.value.slice(0, caret)}|${input.value.slice(caret)}`
  }

  it.each([
    ['第一项的末尾', '- 一|\n- 二\n\n后文', `- 一\n- 二\n\n${IMAGE}\n\n|后文`],
    ['一项的中间', '1. 一|二\n2. 三', `1. 一二\n2. 三\n\n${IMAGE}\n\n|`],
    ['后一项的行首', '- 一\n|- 二', `- 一\n- 二\n\n${IMAGE}\n\n|`],
    ['子列表里', '- 一\n  - 子|项\n- 二', `- 一\n  - 子项\n- 二\n\n${IMAGE}\n\n|`],
    ['项的续行', '- 一\n  续|行\n- 二', `- 一\n  续行\n- 二\n\n${IMAGE}\n\n|`],
    ['项之间的空行', '- 一\n|\n- 二', `- 一\n\n- 二\n\n${IMAGE}\n\n|`],
    ['带表情的列表', '- 🌲🌲|\n- 二\n\n后', `- 🌲🌲\n- 二\n\n${IMAGE}\n\n|后`],
  ])('列表：光标在%s，图放在整个列表后面', (_, before, after) => {
    expect(insert(before)).toBe(after)
  })

  it.each([
    [
      '中间',
      '```js\nconst a|b = 1\n```\n后文',
      `\`\`\`js\nconst ab = 1\n\`\`\`\n\n${IMAGE}\n\n|后文`,
    ],
    ['开头那行', '``|`\ncode\n```', `\`\`\`\ncode\n\`\`\`\n\n${IMAGE}\n\n|`],
    ['~~~ 围栏里', '~~~\n|x\n~~~', `~~~\nx\n~~~\n\n${IMAGE}\n\n|`],
    ['引用里的围栏', '> ```\n> a|\n> ```\n\n后', `> \`\`\`\n> a\n> \`\`\`\n\n${IMAGE}\n\n|后`],
    ['列表里的围栏', '- ```\n  a|\n  ```\n- 二', `- \`\`\`\n  a\n  \`\`\`\n- 二\n\n${IMAGE}\n\n|`],
  ])('代码块：光标在%s，图放在代码块后面', (_, before, after) => {
    expect(insert(before)).toBe(after)
  })

  it.each([
    ['中间', '前\n\n```\nab|c\n\nd', `前\n\n${IMAGE}\n\n|\`\`\`\nabc\n\nd`],
    ['最后', '前\n\n```\nabc\n|', `前\n\n${IMAGE}\n\n|\`\`\`\nabc\n`],
    ['和开头同一行', '```|', `${IMAGE}\n\n|\`\`\``],
  ])('没写完的代码块：光标在%s，后面没有地方，图放在它前面', (_, before, after) => {
    expect(insert(before)).toBe(after)
  })

  it.each([
    ['代码块开头之前', '|```\na\n```', `${IMAGE}\n\n|\`\`\`\na\n\`\`\``],
    ['代码块收尾之后', '```\na\n```|', `\`\`\`\na\n\`\`\`\n\n${IMAGE}\n\n|`],
    ['列表开头之前', '|- 一\n- 二', `${IMAGE}\n\n|- 一\n- 二`],
    ['列表后面的段落里', '- 一\n\n后|文', `- 一\n\n后\n\n${IMAGE}\n\n|文`],
  ])('不在里面（%s）时照原来插在光标处', (_, before, after) => {
    expect(insert(before)).toBe(after)
  })

  it('两张依次插在同一个列表里：顺序不倒，删掉后回到原样', () => {
    const input = textarea('- 一\n- 二\n\n后', 3)
    const one = insertImage(input, URL)!
    insertImage(input, OTHER)

    expect(input.value).toBe(`- 一\n- 二\n\n${IMAGE}\n\n![](${OTHER})\n\n后`)
    const records = [
      { url: URL, added: one.added },
      { url: OTHER, added: undefined },
    ]
    expect(removeImage(`- 一\n- 二\n\n${IMAGE}\n\n后`, URL, records)).toBe('- 一\n- 二\n\n后')
  })

  it('拖进代码块里也放到后面', () => {
    const input = textarea('甲\n\n```\na\n```', 0)
    insertImage(input, URL, 8)
    expect(input.value).toBe(`甲\n\n\`\`\`\na\n\`\`\`\n\n${IMAGE}\n\n`)
    expect(input.selectionStart).toBe(0)
  })
})
