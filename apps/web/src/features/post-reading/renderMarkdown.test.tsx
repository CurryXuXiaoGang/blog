import { fireEvent, render, screen } from '@testing-library/react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { Lang } from '@/lib/i18n/lang'
import { LanguageProvider, useI18n } from '@/lib/i18n/LanguageProvider'
import { renderMarkdown } from './index'

vi.mock('next/navigation', () => ({ usePathname: () => '/posts/a/' }))

async function renderPost(source: string) {
  const { content, toc } = await renderMarkdown(source)
  const { container } = render(<div>{content}</div>)
  return { container, toc }
}

/** Fragment links in the output whose target id does not exist. */
function brokenAnchors(container: HTMLElement): string[] {
  const ids = new Set(Array.from(container.querySelectorAll('[id]'), (el) => el.id))
  return Array.from(container.querySelectorAll('a[href^="#"]'), (a) => a.getAttribute('href')!)
    .map((href) => decodeURIComponent(href.slice(1)))
    .filter((id) => !ids.has(id))
}

/** Event attributes and script-capable URLs anywhere in the output. */
function scriptVectors(container: HTMLElement): string[] {
  const found: string[] = []
  for (const el of container.querySelectorAll('*')) {
    for (const { name, value } of el.attributes) {
      const compact = Array.from(value)
        .filter((c) => c > ' ')
        .join('')
      if (name.startsWith('on') || /(javascript|vbscript|data):/i.test(compact)) {
        found.push(`${el.tagName.toLowerCase()} ${name}=${value}`)
      }
    }
  }
  return found
}

describe('Markdown 呈现', () => {
  it('GFM 元素：表格在可聚焦的横向滚动容器内', async () => {
    const { container } = await renderPost('| 甲 | 乙 |\n| - | :-: |\n| 1 | 2 |')
    const table = screen.getByRole('table')
    const wrapper = table.parentElement!
    expect(wrapper.getAttribute('tabindex')).toBe('0')
    expect(wrapper.getAttribute('role')).toBe('group')
    expect(wrapper.getAttribute('aria-label')).toBe('表格')
    expect(wrapper.style.overflowX).toBe('auto')
    expect(container.querySelectorAll('td')).toHaveLength(2)
  })

  it('GFM 元素：任务项是不可操作且名称为「已完成」「未完成」的复选框', async () => {
    await renderPost('- [x] 做了\n- [ ] 没做')
    const done = screen.getByRole<HTMLInputElement>('checkbox', { name: '已完成' })
    const todo = screen.getByRole<HTMLInputElement>('checkbox', { name: '未完成' })
    expect([done.checked, done.disabled]).toEqual([true, true])
    expect([todo.checked, todo.disabled]).toEqual([false, true])
  })

  it('GFM 元素：删除线', async () => {
    const { container } = await renderPost('~~旧的~~')
    expect(container.querySelector('del')?.textContent).toBe('旧的')
  })

  it('正文里写了一级标题：全部标题降一级', async () => {
    const { container, toc } = await renderPost('# 甲\n\n## 乙\n\n###### 己')
    expect(container.querySelector('h1')).toBeNull()
    expect(container.querySelector('h2')?.textContent).toBe('甲')
    expect(container.querySelector('h3')?.textContent).toBe('乙')
    expect(container.querySelector('h6')?.textContent).toBe('己')
    expect(toc.map(({ text, depth }) => [text, depth])).toEqual([
      ['甲', 2],
      ['乙', 3],
    ])
  })

  it('正文里写了一级标题：原始 HTML 的 h1 同样降级', async () => {
    const { container } = await renderPost('<h1>甲</h1>\n\n## 乙')
    expect(container.querySelector('h1')).toBeNull()
    expect(container.querySelector('h3')?.textContent).toBe('乙')
  })

  it('正文里写了一级标题：没有一级标题时级别不变，目录只取二、三级', async () => {
    const { toc } = await renderPost('## 乙\n\n### `丙` 丁\n\n#### 戊')
    expect(toc.map(({ text, depth }) => [text, depth])).toEqual([
      ['乙', 2],
      ['丙 丁', 3],
    ])
  })

  it('Markdown 呈现：标题里手写的换行不进目录文字', async () => {
    const { toc } = await renderPost('## 甲<br>乙')
    expect(toc.map((item) => item.text)).toEqual(['甲乙'])
  })

  it('Markdown 呈现：同名中文标题锚点唯一，目录与之对应', async () => {
    const { container, toc } = await renderPost('## 总结\n\n## 总结\n\n## 纯中文')
    const ids = Array.from(container.querySelectorAll('h2'), (h) => h.id)
    expect(ids.every(Boolean)).toBe(true)
    expect(new Set(ids).size).toBe(3)
    expect(toc.map((item) => item.id)).toEqual(ids)
  })

  it.each([
    ['纯标点与表情的标题', '## !!!\n\n## 🎉\n\n## !!!'],
    ['原始 HTML 已占用同名 id', '<p id="x">占位</p>\n\n## user-content-x\n\n## x'],
    ['原始 HTML 标题之间同名', '<h2 id="y">甲</h2>\n\n<h2 id="y">乙</h2>\n\n## y'],
    ['与页面自身及框架的 id 同名', '## main\n\n## \\_\\_next\\_f'],
    ['与脚注 id 同名', '## footnote-label\n\n## footnote-fn-1\n\n文[^1]\n\n[^1]: 注'],
  ])('Markdown 呈现：标题锚点非空、唯一且带前缀（%s）', async (_, source) => {
    const { container, toc } = await renderPost(source)
    const all = Array.from(container.querySelectorAll('[id]'), (el) => el.id)
    expect(new Set(all).size).toBe(all.length)
    expect(all.filter((id) => !/^user-content-./.test(id))).toEqual([])
    const headings = Array.from(container.querySelectorAll('h2:not(.sr-only)'), (h) => h.id)
    expect(toc.map((item) => item.id)).toEqual(headings)
    expect(brokenAnchors(container)).toEqual([])
  })

  it('Markdown 呈现：脚注引用与返回链接都指向存在的 id，脚注标题不进目录', async () => {
    const { container, toc } = await renderPost(
      '## footnote-label\n\n## fn-1\n\n正文[^1]，再引[^1]，中文[^注]。\n\n[^1]: 说明\n[^注]: 中文说明',
    )
    expect(container.querySelectorAll('a[data-footnote-ref]')).toHaveLength(3)
    expect(container.querySelectorAll('a[data-footnote-backref]')).toHaveLength(3)
    expect(brokenAnchors(container)).toEqual([])
    for (const a of container.querySelectorAll('a[data-footnote-ref]')) {
      const id = decodeURIComponent(a.getAttribute('href')!.slice(1))
      expect(document.getElementById(id)?.tagName).toBe('LI')
      expect(document.getElementById(a.getAttribute('aria-describedby')!)?.textContent).toBe('脚注')
    }
    expect(screen.getByRole('link', { name: '返回引用 2' })).toBeTruthy()
    expect(toc.map((item) => item.text)).toEqual(['footnote-label', 'fn-1'])
  })

  it('Markdown 呈现：页内链接能跳到标题与原始 HTML 锚点', async () => {
    const { container } = await renderPost(
      '[到标题](#小节) [到锚点](#top) [到名称](#旧锚)\n\n## 小节\n\n<a id="top"></a>\n\n<p id="旧锚">段</p>',
    )
    expect(brokenAnchors(container)).toEqual([])
    expect(screen.getByRole('link', { name: '到标题' }).getAttribute('href')).toBe(
      `#user-content-${encodeURIComponent('小节')}`,
    )
    expect(screen.getByRole('link', { name: '到锚点' }).getAttribute('href')).toBe(
      '#user-content-top',
    )
  })

  it('Markdown 呈现：代码块显示语言名并按语言着色', async () => {
    const { container } = await renderPost('```bash\necho "hi"\nexit 0\n```')
    expect(screen.getByText('bash')).toBeTruthy()
    const code = container.querySelector('pre > code')!
    expect(code.classList.contains('language-bash')).toBe(true)
    expect(code.querySelector('[class^="hljs-"]')).not.toBeNull()
    expect(code.textContent).toBe('echo "hi"\nexit 0\n')
    expect(container.querySelector('pre')!.getAttribute('tabindex')).toBe('0')
  })

  it('Markdown 呈现：未知语言不报错，未标注时不显示语言名', async () => {
    const { container } = await renderPost('```nosuchlang\nabc\n```\n\n```\nplain\n```')
    const [unknown, plain] = container.querySelectorAll('pre')
    expect(unknown.textContent).toBe('abc\n')
    expect(unknown.previousElementSibling?.textContent).toBe('nosuchlang复制')
    expect(plain.textContent).toBe('plain\n')
    expect(plain.previousElementSibling?.textContent).toBe('复制')
    for (const pre of [unknown, plain]) {
      const buttons = pre.previousElementSibling!.querySelectorAll('button')
      expect(Array.from(buttons, (button) => button.textContent)).toEqual(['复制'])
    }
  })

  it('Markdown 呈现：代码块是可聚焦的分组，名称含语言名', async () => {
    await renderPost('```bash\nexit 0\n```\n\n```\nplain\n```')
    for (const name of ['代码，bash', '代码']) {
      const pre = screen.getByRole('group', { name })
      expect(pre.tagName).toBe('PRE')
      expect(pre.getAttribute('tabindex')).toBe('0')
    }
  })

  it.each([
    ['围栏', '```text\nabc\n```'],
    ['手写 HTML', '<pre><code class="language-text">abc</code></pre>'],
  ])('代码高亮与复制 / text 代码块换行：不停键盘焦点（%s）', async (_, source) => {
    await renderPost(source)
    const pre = screen.getByRole('group', { name: '代码，text' })
    expect(pre.tagName).toBe('PRE')
    expect(pre.getAttribute('tabindex')).toBeNull()
    expect(pre.getAttribute('lang')).toBe('zh-CN')
  })

  it.each(['', 'bash', 'js', 'plaintext', 'txt', 'Text'])(
    '代码高亮与复制 / text 代码块换行：其他标注仍可聚焦滚动（%j）',
    async (language) => {
      const { container } = await renderPost(`\`\`\`${language}\nabc\n\`\`\``)
      expect(container.querySelector('pre')!.getAttribute('tabindex')).toBe('0')
    },
  )

  it('Markdown 呈现：图片懒加载', async () => {
    await renderPost('![图](https://example.com/a.png)\n\n<img src="/b.png" alt="乙">')
    for (const name of ['图', '乙']) {
      expect(screen.getByRole('img', { name }).getAttribute('loading')).toBe('lazy')
    }
  })
})

describe('正文图片', () => {
  const HEX = '0123456789abcdef0123456789abcdef'
  const local = `/media/${HEX}-1600x1200.jpg`
  const attributes = (name: string) => {
    const image = screen.getByRole('img', { name })
    return ['src', 'width', 'height', 'loading'].map((each) => image.getAttribute(each))
  }

  it('本站图片按地址写上宽高，懒加载', async () => {
    await renderPost(`![甲](${local})\n\n<img src="/media/${HEX}-30x40.webp" alt="乙">`)
    expect(attributes('甲')).toEqual([local, '1600', '1200', 'lazy'])
    expect(attributes('乙')).toEqual([`/media/${HEX}-30x40.webp`, '30', '40', 'lazy'])
  })

  it('外部图片和形状不对的地址不加宽高、不改地址', async () => {
    const others = [
      `https://example.com${local}`,
      '/media/abc-10x10.png',
      `/media/${HEX}-10x10.svg`,
      `/media/${HEX}-10x10.png?x=1`,
    ]
    await renderPost(others.map((src, i) => `![图${i}](${src})`).join('\n\n'))
    others.forEach((src, i) => expect(attributes(`图${i}`)).toEqual([src, null, null, 'lazy']))
  })

  it('作者只写了宽或高的，另一边按地址里的比例补上', async () => {
    await renderPost(
      `<img src="${local}" width="200" alt="甲">\n\n<img src="${local}" height="90" alt="乙">\n\n` +
        `<img src="/media/${HEX}-1600x1067.jpg" width="200" alt="丙">`,
    )
    expect(attributes('甲')).toEqual([local, '200', '150', 'lazy'])
    expect(attributes('乙')).toEqual([local, '120', '90', 'lazy'])
    // Not rounded: the room kept is the room the image takes once it is here.
    expect(attributes('丙')).toEqual([`/media/${HEX}-1600x1067.jpg`, '200', '133.375', 'lazy'])
  })

  it('作者宽高都写了、写的不是像素数、或是外部图片的，照他写的', async () => {
    const other = 'https://example.com/a.png'
    await renderPost(
      `<img src="${local}" width="200" height="200" alt="甲">\n\n` +
        `<img src="${local}" width="50%" alt="乙">\n\n<img src="${other}" width="200" alt="丙">\n\n` +
        `<img src="${local}" width="" alt="丁">`,
    )
    expect(attributes('甲')).toEqual([local, '200', '200', 'lazy'])
    expect(attributes('乙')).toEqual([local, '50%', null, 'lazy'])
    expect(attributes('丙')).toEqual([other, '200', null, 'lazy'])
    expect(attributes('丁')[2]).toBeNull()
  })

  it('imageSrc 换掉图片地址，宽高仍按原地址', async () => {
    const { content } = await renderMarkdown(`![甲](${local})\n\n[链](${local})`, {
      imageSrc: (src) => `/changed${src}`,
    })
    render(<div>{content}</div>)
    expect(attributes('甲')).toEqual([`/changed${local}`, '1600', '1200', 'lazy'])
    expect(screen.getByRole('link', { name: '链' })).toHaveAttribute('href', local)
  })
})

describe('展示前消毒', () => {
  it('危险内容被去掉：脚本、事件属性、样式、框架、表单', async () => {
    const { container } = await renderPost(
      [
        '<script>window.pwned = 1</script>',
        '<img src="x.png" onerror="window.pwned = 1" alt="图">',
        '<iframe src="https://evil.example"></iframe>',
        '<style>body { display: none }</style>',
        '<p style="position:fixed" onclick="window.pwned = 1">段</p>',
        '<form action="https://evil.example"><button formaction="/x">提交</button></form>',
        '<svg onload="window.pwned = 1"><script>window.pwned = 1</script></svg>',
        '<object data="x.swf"></object><embed src="x.swf">',
        '<meta http-equiv="refresh" content="0;url=https://evil.example"><base href="//evil">',
        '<details ontoggle="window.pwned = 1" open><summary>摘</summary></details>',
      ].join('\n\n'),
    )
    expect(
      container.querySelector(
        'script, iframe, style, form, button, svg, object, embed, meta, base, [style]',
      ),
    ).toBeNull()
    expect(scriptVectors(container)).toEqual([])
    expect(container.textContent).not.toContain('pwned')
    expect(container.textContent).not.toContain('display: none')
    expect((window as unknown as { pwned?: number }).pwned).toBeUndefined()
  })

  it('危险内容被去掉：javascript: 与 data: 地址', async () => {
    const { container } = await renderPost(
      [
        '[甲](javascript:alert(1))',
        '[乙](JaVaScRiPt:alert(1))',
        '[丙](data:text/html;base64,PHNjcmlwdD4=)',
        '[丁](vbscript:msgbox)',
        '![戊](javascript:alert(1))',
        '<a href="javascript&#x3A;alert(1)">己</a>',
        '<a href="jav&#x09;ascript:alert(1)">庚</a>',
        '<img src="data:image/svg+xml;base64,PHN2Zz4=" alt="辛">',
        '<picture><source srcset="javascript:alert(1)"><img src="/a.png" alt="壬"></picture>',
        '<blockquote cite="javascript:alert(1)">癸</blockquote>',
        '<picture><source srcset="/a.png 1x, javascript:alert(1) 2x"><img src="/a.png" alt="丑"></picture>',
        '<javascript:alert(1)>',
        '脚注[^a]\n\n[^a]: [子](javascript:alert(1))',
      ].join('\n\n'),
    )
    expect(scriptVectors(container)).toEqual([])
  })

  it('危险内容被去掉：原始 HTML 的 id 与 name 加前缀，不能覆盖页面全局名', async () => {
    const { container } = await renderPost(
      '<p id="location">甲</p>\n\n<a name="cookie">乙</a>\n\n<h2 id="body">丙</h2>',
    )
    expect(container.querySelector('p')!.id).toBe('user-content-location')
    expect(container.querySelector('a')!.getAttribute('name')).toBe('user-content-cookie')
    expect(container.querySelector('h2')!.id).toBe('user-content-body')
  })

  it('危险内容被去掉：段落中间的 style', async () => {
    const { container } = await renderPost('前<style>body { display: none }</style>后')
    expect(container.querySelector('style')).toBeNull()
    expect(container.textContent).toBe('前后')
  })

  it('安全的 HTML 保留：details 与 summary', async () => {
    const { container } = await renderPost(
      '<details>\n<summary>展开</summary>\n\n里面的 **内容**\n\n</details>',
    )
    expect(container.querySelector('details > summary')?.textContent).toBe('展开')
    expect(container.querySelector('details strong')?.textContent).toBe('内容')
  })
})

/** Every C0 and C1 control the API accepts, tab and line breaks aside: pasted text carries them. */
const CONTROLS = String.fromCharCode(
  ...Array.from({ length: 0x9f }, (_, i) => i + 1).filter(
    (code) => ![9, 10, 13].includes(code) && (code < 0x20 || code >= 0x7f),
  ),
)

/**
 * The DOM the browser builds from the server HTML must be the one React expects, or hydration
 * fails (React error 418). Both sides are serialised by the same DOM; only the spelling of
 * inline styles differs between the server and the client.
 */
describe('服务端 HTML 与浏览器解析结果一致', () => {
  const serialised = (element: Element | DocumentFragment) => {
    for (const el of element.querySelectorAll('[style]')) {
      el.setAttribute('style', el.getAttribute('style')!.replace(/:\s+/g, ':').replace(/;$/, ''))
    }
    const holder = document.createElement('div')
    holder.append(...Array.from(element.childNodes, (node) => node.cloneNode(true)))
    return holder.innerHTML
  }

  it.each([
    '<math><mtext><table><mglyph><style>x</style></mglyph></table></mtext></math>',
    '<math><mtext><table><mglyph><style><img src=x onerror=alert(1)>',
    '<svg><desc><table><tr><td>甲</td></tr></table></desc></svg>',
    '<p><math><mtext><div>甲</div></mtext></math></p>',
    '<p>甲<math><mtext><p>乙</p></mtext></math></p>',
    '<pre>\n\nabc<b>x</b></pre>',
    '```\n\n\nabc\n```',
    '```js\n\nconst a = 1\n```',
    `## 甲${CONTROLS}\n\n乙${CONTROLS}丙 [链](/a "题${CONTROLS}")\n\n\`\`\`js\n${CONTROLS}\n\`\`\``,
    `- 甲${CONTROLS}\n\n| 乙${CONTROLS} |\n|--|\n\n<pre>${CONTROLS}x</pre>`,
  ])('Markdown 呈现：服务端与浏览器一致 %j', async (source) => {
    const { content } = await renderMarkdown(source)
    const client = render(<div>{content}</div>).container
    const server = document.createElement('template')
    server.innerHTML = renderToStaticMarkup(<div>{content}</div>)

    expect(serialised(server.content)).toBe(serialised(client))
    expect(scriptVectors(client)).toEqual([])
  })

  it('Markdown 呈现：重整结构不吃掉 pre 开头的空行', async () => {
    const { container } = await renderPost('<pre>\n\nabc</pre>')
    expect(container.querySelector('pre')!.textContent).toBe('\nabc')
  })
})

describe('代码块开头的空行一行都不丢', () => {
  /** What the page shows in the block, and what its copy button puts on the clipboard. */
  async function shownAndCopied(source: string) {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    const { container } = await renderPost(source)
    fireEvent.click(screen.getByRole('button', { name: '复制' }))
    await vi.waitFor(() => expect(writeText).toHaveBeenCalled())
    return {
      shown: container.querySelector('pre')!.textContent,
      copied: writeText.mock.calls[0]![0] as string,
    }
  }

  const indented = (prefix: string, block: string) =>
    block
      .split('\n')
      .map((line) => `${prefix}${line}`)
      .join('\n')

  type Case = [name: string, source: string, shown: string, copied: string]

  const cases = [1, 2, 3].flatMap((n): Case[] => {
    const blank = '\n'.repeat(n)
    // A fence with `n` empty lines and then `abc`.
    const fence = (language: string) => `\`\`\`${language}\n${blank}abc\n\`\`\``
    const kept = `${blank}abc\n`
    const copy = `${blank}abc`
    return [
      [`围栏，有语言 ${n}`, fence('js'), kept, copy],
      [`围栏，没语言 ${n}`, fence(''), kept, copy],
      [`围栏，在列表里 ${n}`, `- 项\n\n${indented('  ', fence(''))}`, kept, copy],
      [`围栏，在引用里 ${n}`, indented('> ', fence('')), kept, copy],
      // remark reads a fence holding one empty line as it reads an empty fence: nothing to show.
      [`围栏，只有空行 ${n}`, `\`\`\`\n${blank}\`\`\``, n === 1 ? '' : blank, '\n'.repeat(n - 1)],
      // HTML itself drops one line break right after <pre>.
      [`手写 pre ${n}`, `<pre>${blank}abc</pre>`, `${blank.slice(1)}abc`, `${blank.slice(1)}abc`],
      [`手写 pre code ${n}`, `<pre><code>${blank}abc</code></pre>`, copy, copy],
      [`手写 pre b ${n}`, `<pre><b>${blank}abc</b></pre>`, copy, copy],
      [`手写 pre br ${n}`, `<pre><br>${blank}abc</pre>`, copy, `\n${copy}`],
    ]
  })

  it.each(cases)('Markdown 呈现：%s 个空行', async (_name, source, shown, copied) => {
    expect(await shownAndCopied(source)).toEqual({ shown, copied })
  })

  it('代码高亮与复制_手写换行的代码块', async () => {
    expect(await shownAndCopied('<pre>甲<br>乙</pre>')).toEqual({
      shown: '甲乙',
      copied: '甲\n乙',
    })
  })

  it('代码高亮与复制：控制字符原样显示、原样复制', async () => {
    const line = `a${CONTROLS}b`
    expect(await shownAndCopied(`\`\`\`\n${line}\n\`\`\``)).toEqual({
      shown: `${line}\n`,
      copied: line,
    })
  })
})

/** The language of the nearest element that names one. */
const langOf = (el: Element) => el.closest('[lang]')?.getAttribute('lang')

function Switch({ to }: { to: Lang }) {
  const { setLang } = useI18n()
  return <button onClick={() => setLang(to)}>switch</button>
}

/** As ArticleView shows it: the interface around, the body marked as Chinese. */
async function renderIn(lang: Lang, source: string) {
  const { content, toc } = await renderMarkdown(source)
  const { container } = render(
    <LanguageProvider initialLang={lang}>
      <Switch to={lang === 'en' ? 'zh' : 'en'} />
      <div data-post-body lang="zh-CN">
        {content}
      </div>
    </LanguageProvider>,
  )
  return { body: container.querySelector<HTMLElement>('[data-post-body]')!, toc }
}

describe('正文里生成的控件跟随界面语言', () => {
  const POST = [
    '```bash\necho one\n```',
    '```\nplain\n```',
    '- [x] 做了\n- [ ] 没做',
    '| 甲 |\n| - |\n| 1 |',
    '正文[^1]，再引[^1]，又[^2]。\n\n[^1]: 说明\n[^2]: 又一条',
  ].join('\n\n')

  const NAMES = {
    zh: {
      htmlLang: 'zh-CN',
      groups: ['代码，bash', '代码', '表格'],
      copy: '复制',
      done: '已完成',
      notDone: '未完成',
      footnotes: '脚注',
      back: ['返回引用 1', '返回引用 1-2', '返回引用 2'],
    },
    en: {
      htmlLang: 'en',
      groups: ['Code, bash', 'Code', 'Table'],
      copy: 'Copy',
      done: 'Completed',
      notDone: 'Not completed',
      footnotes: 'Footnotes',
      back: ['Back to reference 1', 'Back to reference 1-2', 'Back to reference 2'],
    },
  }

  it.each(['zh', 'en'] as const)('英文界面的文字 / 读屏名称 — %s', async (lang) => {
    const { body } = await renderIn(lang, POST)
    const names = NAMES[lang]

    const groups = names.groups.map((name) => screen.getByRole('group', { name }))
    const copies = screen.getAllByRole('button', { name: names.copy })
    expect(copies).toHaveLength(2)
    const done = screen.getByRole<HTMLInputElement>('checkbox', { name: names.done })
    const notDone = screen.getByRole<HTMLInputElement>('checkbox', { name: names.notDone })
    expect([done.checked, notDone.checked]).toEqual([true, false])
    const heading = screen.getByRole('heading', { name: names.footnotes })
    const back = names.back.map((name) => screen.getByRole('link', { name }))
    expect(back.map((a) => a.textContent)).toEqual(['↩', '↩2', '↩'])

    const controls = [...groups, ...copies, done, notDone, heading, ...back]
    for (const el of controls) expect(el.getAttribute('lang'), el.outerHTML).toBe(names.htmlLang)
    for (const el of body.querySelectorAll('[aria-live]')) expect(langOf(el)).toBe(names.htmlLang)
    const content = [...body.querySelectorAll('code, table, td, p')]
    expect(content).toHaveLength(7)
    for (const el of content) expect(langOf(el), el.outerHTML).toBe('zh-CN')
    expect(brokenAnchors(body)).toEqual([])
  })

  it.each([
    [() => Promise.resolve(), 'Copied', '已复制'],
    [() => Promise.reject(new Error('denied')), 'Copy failed', '复制失败'],
  ])('英文界面的文字 / 复制结果：换语言后状态文字跟着换 %#', async (writeText, en, zh) => {
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    const { body } = await renderIn('en', '```\nabc\n```')
    const live = body.querySelector('[aria-live="polite"]')!
    expect(live.textContent).toBe('')

    fireEvent.click(screen.getByRole('button', { name: 'Copy' }))
    await vi.waitFor(() => expect(live.textContent).toBe(en))
    fireEvent.click(screen.getByRole('button', { name: 'switch' }))

    expect(live.textContent).toBe(zh)
    expect(langOf(live)).toBe('zh-CN')
  })

  it('内容保持原文并标明语言 / 手写 pre 里的文字是内容', async () => {
    const { body } = await renderIn('en', '<pre>甲<b>乙</b>丙</pre>')

    const pre = body.querySelector('pre')!
    expect(pre.lang).toBe('en')
    const texts = document.createTreeWalker(pre, NodeFilter.SHOW_TEXT)
    const seen: string[] = []
    while (texts.nextNode()) {
      seen.push(texts.currentNode.nodeValue!)
      expect(langOf(texts.currentNode.parentElement!)).toBe('zh-CN')
    }
    expect(seen).toEqual(['甲', '乙', '丙'])
  })

  it('英文界面的文字 / 正文有一级标题时，降为三级的脚注标题也翻译', async () => {
    await renderIn('en', '# 甲\n\n文[^1]\n\n[^1]: 注')

    const heading = screen.getByRole('heading', { name: 'Footnotes' })
    expect([heading.tagName, heading.lang]).toEqual(['H3', 'en'])
  })

  it('内容保持原文并标明语言 / 作者自己写的标题与链接不当成脚注控件', async () => {
    const { body } = await renderIn(
      'en',
      [
        '## footnote-label',
        '## 脚注',
        '<h2 class="sr-only">作者的标题</h2>',
        '<a href="#x" data-footnote-backref aria-label="作者的链接">甲</a>',
        '<a href="#x" data-footnote-backref aria-label="返回引用 资料">乙</a>',
        '<a href="#x" data-footnote-backref aria-label="返回引用 1 的资料">丙</a>',
        '<a href="#x" aria-label="返回引用 1">丁</a>',
      ].join('\n\n'),
    )

    const headings = [...body.querySelectorAll('h2')]
    expect(headings.map((h) => h.textContent)).toEqual(['footnote-label', '脚注', '作者的标题'])
    const links = ['作者的链接', '返回引用 资料', '返回引用 1 的资料', '返回引用 1'].map((name) =>
      screen.getByRole('link', { name }),
    )
    for (const el of [...headings, ...links]) expect(langOf(el)).toBe('zh-CN')
  })
})

describe('按文章语言标注代码与表格', () => {
  const SOURCE = '```\nabc\n```\n\n<pre>甲<b lang="fr">b</b></pre>\n\n| a |\n| - |\n| 1 |'

  it.each([
    [undefined, 'zh-CN'],
    ['zh', 'zh-CN'],
    ['en', 'en'],
  ] as const)('内容保持原文并标明语言 / 代码与表格按 %s', async (language, expected) => {
    const { content } = await renderMarkdown(SOURCE, { language })
    const { container } = render(<div>{content}</div>)

    const marked = [...container.querySelectorAll('pre > *, table')]
    expect(marked.map((el) => el.getAttribute('lang'))).toEqual([
      expected,
      expected,
      // The author's own mark stays.
      'fr',
      expected,
    ])
  })
})
