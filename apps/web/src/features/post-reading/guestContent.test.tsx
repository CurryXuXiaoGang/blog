import type { ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PostTag } from '@/features/post-listing'
import type { PostDetail } from '@/lib/api-client'
import { Article, renderMarkdown } from './index'

vi.mock('@/lib/api-client', () => ({ getAuthor: vi.fn() }))
vi.mock('next/navigation', () => ({ usePathname: () => '/posts/a/' }))

const SITE = `/media/${'0123456789abcdef'.repeat(2)}-1600x1200.jpg`
const SITE_IMAGE = /^\/media\/[0-9a-f]{32}-\d+x\d+\.(jpg|png|webp|gif)$/
const IMAGE = 'https://example.com/a.png'

/** Every way the specification names to make a browser read something. */
const ALL_FORMS = [
  `![示例](${IMAGE})`,
  `![本站](${SITE})`,
  `<img src="https://example.com/img.png" srcset="https://example.com/2x.png 2x" alt="手写">`,
  '<picture><source srcset="https://example.com/s.webp"><img src="https://example.com/p.png" alt="多种"></picture>',
  '<img src="//example.com/b.png" alt="无协议">',
  '![接口](/api/v1/me/export)',
  '<img src="data:image/png;base64,AAAA" alt="内嵌">',
  '<video src="https://example.com/v.mp4" poster="https://example.com/poster.png"></video>',
  '<audio src="https://example.com/a.mp3"></audio>',
  '<p style="background: url(https://example.com/style.png)">带样式的一段</p>',
  '<table background="https://example.com/bg.png"><tr><td>格</td></tr></table>',
  '<svg><image href="https://example.com/svg.png"></image></svg>',
  '<link rel="prefetch" href="https://example.com/prefetch">',
  '[外站](https://example.com/) 与 [本页](#标题)',
  '## 标题',
].join('\n\n')

function post(overrides: Partial<PostDetail> = {}): PostDetail {
  return {
    slug: 'a',
    title: '示例',
    summary: '摘要',
    coverImageUrl: null,
    url: 'https://blog.curryxu.com/posts/a/',
    publishedAt: '2026-12-20T04:00:00Z',
    updatedAt: '2026-12-20T04:00:00Z',
    readingMinutes: 3,
    author: null,
    language: 'zh',
    bodyMarkdown: ALL_FORMS,
    tags: [],
    views: null,
    likes: null,
    previous: null,
    next: null,
    ...overrides,
  }
}

const pageHtml = async (overrides: Partial<PostDetail> = {}) =>
  renderToStaticMarkup(await Article({ Tag: PostTag, post: post(overrides) }))

beforeEach(() => vi.stubEnv('PUBLIC_SITE_URL', 'https://blog.curryxu.com'))
afterEach(() => vi.unstubAllEnvs())

describe('外部图片照常显示', () => {
  it('站长的文章不变：各种写法的整篇 HTML 与改动前逐字节相同', async () => {
    expect(await pageHtml()).toMatchInlineSnapshot(`
      "<article><div class="_article_2e0a3e"><div class="_sheet_2e0a3e"><header class="_header_2e0a3e"><h1 class="_title_2e0a3e" lang="zh-CN">示例</h1><div class="_meta_2e0a3e"><span><span class="_srOnly_2e0a3e">发布 </span><time dateTime="2026-12-20T04:00:00Z">2026-12-20</time></span><span><svg class="_clock_2e0a3e" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"></circle><path d="M12 7v5l3.2 2"></path></svg>约 3 分钟读完</span></div></header><div class="_body_2e0a3e" data-post-body="true" lang="zh-CN"><p><img loading="lazy" src="https://example.com/a.png" alt="示例"/></p>
      <p><img loading="lazy" width="1600" height="1200" src="/media/0123456789abcdef0123456789abcdef-1600x1200.jpg" alt="本站"/></p>
      <img loading="lazy" src="https://example.com/img.png" alt="手写"/>
      <p><picture><source/><img loading="lazy" src="https://example.com/p.png" alt="多种"/></picture></p>
      <img loading="lazy" src="//example.com/b.png" alt="无协议"/>
      <p><img loading="lazy" src="/api/v1/me/export" alt="接口"/></p>
      <img loading="lazy" alt="内嵌"/>
      <p></p>
      <p></p>
      <p>带样式的一段</p>
      <div role="group" lang="zh-CN" aria-label="表格" tabindex="0" style="overflow-x:auto"><table lang="zh-CN"><tbody><tr><td>格</td></tr></tbody></table></div>
      <p></p>

      <p><a href="https://example.com/">外站</a> 与 <a href="#user-content-%E6%A0%87%E9%A2%98">本页</a></p>
      <h2 id="user-content-标题">标题</h2></div></div><nav class="_postNav_2e0a3e" aria-label="上一篇与下一篇"><p class="_navNone_2e0a3e"><span class="_navLabel_2e0a3e">上一篇</span>没有更早的文章了</p><p class="_navNone_2e0a3e"><span class="_navLabel_2e0a3e">下一篇</span>没有更新的文章了</p></nav></div></article>"
    `)
  })
})

async function guestBody(source: string): Promise<HTMLElement> {
  return parsed((await renderMarkdown(source, { guest: true })).content)
}

function parsed(content: ReactNode): HTMLElement {
  const body = document.createElement('div')
  body.innerHTML = renderToStaticMarkup(content)
  return body
}

/** What is left that a browser would read without being asked to. */
function reads(body: HTMLElement): string[] {
  const elements = 'source, video, audio, track, iframe, object, embed, svg, image, link, style'
  const attributes = ['srcset', 'poster', 'background', 'style', 'data', 'ping', 'xlink:href']
  return Array.from(body.querySelectorAll('*')).flatMap((el) => [
    ...(el.matches(elements) ? [el.outerHTML] : []),
    // The site's own table scroller is the only thing with a style.
    ...attributes.filter((name) => el.hasAttribute(name) && el.getAttribute('role') !== 'group'),
    ...(el.hasAttribute('src') && !(el.matches('img') && SITE_IMAGE.test(el.getAttribute('src')!))
      ? [el.outerHTML]
      : []),
  ])
}

const html = async (source: string) => (await guestBody(source)).innerHTML
const REL = 'rel="nofollow ugc noopener noreferrer"'

describe('别人文章里的外部图片显示成链接', () => {
  it('外部图片：成为指向该网址的链接，本站图片照常显示', async () => {
    const body = await guestBody(`![示例](${IMAGE})\n\n![本站](${SITE})`)

    expect(body.querySelector('a')!.outerHTML).toBe(`<a href="${IMAGE}" ${REL}>图片：示例</a>`)
    expect(Array.from(body.querySelectorAll('img'), (img) => img.outerHTML)).toEqual([
      `<img loading="lazy" width="1600" height="1200" src="${SITE}" alt="本站">`,
    ])
  })

  it('各种写法：没有一处会让浏览器去读，图片的描述都还在', async () => {
    const body = await guestBody(ALL_FORMS)

    expect(reads(body)).toEqual([])
    expect(Array.from(body.querySelectorAll('img'), (img) => img.alt)).toEqual(['本站'])
    for (const alt of ['示例', '手写', '多种', '无协议', '接口', '内嵌'])
      expect(body.textContent).toContain(alt)
  })

  // One at a time, so that a form that comes back names itself.
  it.each([
    ['srcset', '<img alt="图" srcset="https://example.com/2x.png 2x">'],
    ['本站图片带 srcset', `<img alt="图" src="${SITE}" srcset="https://example.com/2x.png 2x">`],
    ['source', '<picture><source srcset="https://example.com/s.webp"></picture>'],
    ['source 的 src', '<picture><source src="https://example.com/s.webp"></picture>'],
    ['video', '<video src="https://example.com/v.mp4" autoplay></video>'],
    ['video 里的 source', '<video><source src="https://example.com/v.mp4"></video>'],
    ['audio', '<audio src="https://example.com/a.mp3" preload="auto"></audio>'],
    ['poster', '<video poster="https://example.com/p.png"></video>'],
    ['style', '<p style="background: url(https://example.com/s.png)">段</p>'],
    ['style 元素', '<style>@import "https://example.com/s.css";</style>'],
    ['background', '<table background="https://example.com/b.png"><tr><td>格</td></tr></table>'],
    ['svg 的 image', '<svg><image href="https://example.com/s.png"></image></svg>'],
    ['svg 的 use', '<svg><use xlink:href="https://example.com/s.svg#a"></use></svg>'],
    ['预取用的 link', '<link rel="prefetch" href="https://example.com/p">'],
    ['link 样式表', '<link rel="stylesheet" href="https://example.com/p.css">'],
    ['iframe', '<iframe src="https://example.com/"></iframe>'],
    [
      'object 与 embed',
      '<object data="https://example.com/o"></object><embed src="https://example.com/e">',
    ],
    ['图片按钮', '<input type="image" src="https://example.com/i.png">'],
    ['链接的 ping', '<a href="#a" ping="https://example.com/ping">链</a>'],
  ])('各种写法 / %s 不留下', async (_, source) => {
    expect(reads(await guestBody(source))).toEqual([])
  })

  it('各种写法 / picture 里的 source 整个不在，本站图片留下', async () => {
    const body = await guestBody(
      `<picture><source srcset="https://example.com/s.webp"><img src="${SITE}" alt="图"></picture>`,
    )

    expect(body.querySelector('source')).toBeNull()
    expect(body.querySelector('picture > img')).toHaveAttribute('src', SITE)
  })

  it.each([
    ['不带协议', '//example.com/a.png', IMAGE],
    ['反斜杠', '/\\example.com/a.png', IMAGE],
    ['两个反斜杠', '\\\\example.com/a.png', IMAGE],
    ['夹制表符', '/&#9;/example.com/a.png', IMAGE],
    ['夹换行', '/&#10;/example.com/a.png', IMAGE],
    ['前面有空格', ' //example.com/a.png', IMAGE],
    ['主机名大写', 'https://EXAMPLE.com/a.png', IMAGE],
    ['字符引用', 'https&#58;//example&#46;com/a.png', IMAGE],
    ['http', 'http://example.com/a.png', 'http://example.com/a.png'],
    ['完整网址的本站图片', `https://blog.curryxu.com${SITE}`, `https://blog.curryxu.com${SITE}`],
    ['不带协议的本站图片', `//blog.curryxu.com${SITE}`, `https://blog.curryxu.com${SITE}`],
  ])('各种写法 / 指向 http 或 https 的图片成为链接：%s', async (_, src, href) => {
    const body = await guestBody(`<img src="${src}" alt="图">`)

    expect(body.querySelector('img')).toBeNull()
    expect(body.querySelector('a')).toHaveAttribute('href', href)
    expect(body.textContent).toBe('图片：图')
  })

  it.each([
    ['接口地址', '/api/v1/me/export'],
    ['绕到接口地址', '/media/../api/v1/me/export'],
    ['转义后绕到接口地址', '/media/%2e%2e/api/v1/me/export'],
    ['相对地址', 'a.png'],
    ['图片地址后面带参数', `${SITE}?x=1`],
    ['图片地址后面带 #', `${SITE}#x`],
    ['图片地址里有转义', SITE.replace('media', '%6dedia')],
    ['图片地址大写', SITE.toUpperCase()],
    ['图片地址后面有换行', `${SITE}&#10;`],
    ['data:', 'data:image/png;base64,AAAA'],
    ['blob:', 'blob:https://example.com/a'],
    ['解析不了的网址', 'https://exa mple.com/a.png'],
    ['空地址', ''],
  ])('各种写法 / 其余地址只显示描述文字：%s', async (_, src) => {
    expect(await html(`<p><img src="${src}" alt="图"></p>`)).toBe('<p>图</p>')
  })

  // The sanitiser knows a scheme only in lower case and at the very start (design D13).
  it.each([
    'HTTPS://example.com/a.png',
    'Http://example.com/a.png',
    ' https://example.com/a.png',
    '   https://example.com/a.png',
  ])('各种写法 / 协议有大写或前面有空格的，消毒时就没了地址，只剩描述文字：%j', async (src) => {
    expect(await html(`<p><img src="${src}" alt="图"></p>`)).toBe('<p>图</p>')
  })

  it.each(['', ' '])('描述为空（%j）时链接文字是网址', async (alt) => {
    const body = await guestBody(`<img src="${IMAGE}" alt="${alt}">`)
    expect(body.innerHTML).toBe(`<a href="${IMAGE}" ${REL}>图片：${IMAGE}</a>`)
  })

  it('没有写描述、也不是网址的图片：什么都不显示', async () => {
    expect(await html('<p>前<img src="/api/v1/me/export">后</p>')).toBe('<p>前后</p>')
  })

  it('已在链接里的图片只留文字，链接里不再有链接', async () => {
    expect(await html(`[**![图](${IMAGE})**](https://example.org/)`)).toBe(
      `<p><a href="https://example.org/" ${REL}><strong>图片：图</strong></a></p>`,
    )
    expect(await html(`[![](${IMAGE})](https://example.org/)`)).toBe(
      `<p><a href="https://example.org/" ${REL}>图片：${IMAGE}</a></p>`,
    )
  })

  it.each([
    ['name', '<a name="q">'],
    ['id', '<a id="q">'],
  ])('外部图片 / 在只有 %s 的锚点里也成为链接，锚点仍能跳到', async (_, anchor) => {
    const body = await guestBody(
      `${anchor}前<img src="${IMAGE}" alt="甲">中<b><img src="${IMAGE}" alt="乙"></b>后</a>\n\n[跳](#q)`,
    )

    const links = Array.from(body.querySelectorAll(`a[href="${IMAGE}"]`), (a) => a.outerHTML)
    expect(links).toEqual(['甲', '乙'].map((alt) => `<a href="${IMAGE}" ${REL}>图片：${alt}</a>`))
    expect(body.querySelector('a a')).toBeNull()
    expect(body.querySelector('p')!.textContent).toBe('前图片：甲中图片：乙后')
    const target = body.querySelector('a[name], a[id]')!
    expect(target.getAttribute('name') ?? target.id).toBe('user-content-q')
    expect(target.compareDocumentPosition(body.querySelector('a[href]')!)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    )
    expect(body.querySelector('p:last-child > a')).toHaveAttribute('href', '#user-content-q')
  })

  it('外部图片 / 所在链接的地址在消毒时被去掉：图片自己成为链接', async () => {
    const body = await guestBody(`[![图](${IMAGE})](javascript:alert)`)

    expect(body.querySelector('a[href]')!.outerHTML).toBe(`<a href="${IMAGE}" ${REL}>图片：图</a>`)
    expect(body.querySelector('a a')).toBeNull()
  })

  it('没有外部图片的锚点原样不动', async () => {
    const source = `<p><a name="q">字<img src="${SITE}" alt="图"></a></p>`
    const { content } = await renderMarkdown(source)
    expect(await html(source)).toBe(parsed(content).innerHTML)
  })

  it('已匿名保留的文章也算别人的：显示「已注销的作者」，外部图片是链接', async () => {
    const author = { name: '已注销的作者', handle: null, departed: true }
    const page = document.createElement('div')
    page.innerHTML = await pageHtml({ author, guest: true })

    expect(page.querySelector('header')!.textContent).toContain('已注销的作者')
    // The site's own icon beside the reading time, drawn in the page: it reads nothing.
    page.querySelector('header svg[class*="clock"]')!.remove()
    expect(reads(page)).toEqual([])
    expect(page.innerHTML).toContain(`<a href="${IMAGE}" ${REL}>图片：示例</a>`)
  })

  it('描述里的标记字符是文字', async () => {
    const body = await guestBody(`<img src="${IMAGE}" alt="<img src=https://example.com/x>">`)
    expect(body.querySelector('img')).toBeNull()
    expect(body.textContent).toBe('图片：<img src=https://example.com/x>')
  })

  it('标题里的图片：换成的文字进目录', async () => {
    const { toc } = await renderMarkdown(`## 见 ![示例](${IMAGE})`, { guest: true })
    expect(toc.map(({ text }) => text)).toEqual(['见 图片：示例'])
  })
})

describe('别人文章里换成链接的图片', () => {
  /** Characters that take a place in the text and show nothing. */
  const UNSEEN = [
    ['零宽空格', '\u200b'],
    ['零宽连接符', '\u200d'],
    ['不换行零宽', '\ufeff'],
    ['方向标记', '\u200e\u202e\u2066'],
    ['软连字符', '\u00ad'],
    ['盲文空格', '\u2800'],
    ['韩文填充符', '\u3164\uffa0\u115f\u1160'],
    ['变体选择符', '\ufe0f'],
    ['不换行空格', '\u00a0\u3000'],
  ] as const

  it.each(UNSEEN)('描述里只有看不见的字（%s）：链接文字是网址', async (_, alt) => {
    const body = await guestBody(`<img src="${IMAGE}" alt="${alt}">`)
    expect(body.innerHTML).toBe(`<a href="${IMAGE}" ${REL}>图片：${IMAGE}</a>`)
  })

  it('描述里有看得见的字，看不见的照原样留着', async () => {
    const body = await guestBody(`<img src="${IMAGE}" alt="甲\u200d乙">`)
    expect(body.textContent).toBe('图片：甲\u200d乙')
  })

  it.each([
    ['zh', '图片：甲'],
    ['en', 'Image: 甲'],
  ] as const)('写明是图片，按文章的语言（%s）', async (language, said) => {
    const { content } = await renderMarkdown(`![甲](${IMAGE})`, { guest: true, language })
    expect(parsed(content).querySelector('a')!.textContent).toBe(said)
  })

  it('公开的文章页按文章的语言写', async () => {
    const page = document.createElement('div')
    page.innerHTML = await pageHtml({ guest: true, language: 'en' })
    expect(page.querySelector(`a[href="${IMAGE}"]`)!.textContent).toBe('Image: 示例')
  })

  it.each([
    ['两张 Markdown 图', `![甲](${IMAGE})![乙](${IMAGE})`],
    ['两个 img', `<img src="${IMAGE}" alt="甲"><img src="${IMAGE}" alt="乙">`],
    [
      '两个 picture',
      `<picture><img src="${IMAGE}" alt="甲"></picture><picture><img src="${IMAGE}" alt="乙"></picture>`,
    ],
    [
      '套着别的元素',
      `<span><img src="${IMAGE}" alt="甲"></span><b><img src="${IMAGE}" alt="乙"></b>`,
    ],
    ['链在一起的两张', `[![甲](${IMAGE})![乙](${IMAGE})](https://example.org/)`],
  ])('紧挨着的两张图分得开：%s', async (_, source) => {
    const body = await guestBody(source)
    expect(body.textContent!.trim()).toBe('图片：甲 图片：乙')
  })

  it('中间本来有字的，不再加空格', async () => {
    const body = await guestBody(`![甲](${IMAGE})和![乙](${IMAGE})`)
    expect(body.textContent).toBe('图片：甲和图片：乙')
  })

  it('站长的文章紧挨着的图还是图', async () => {
    const { content } = await renderMarkdown(`![甲](${IMAGE})![乙](${IMAGE})`)
    const body = parsed(content)
    expect(body.querySelectorAll('img')).toHaveLength(2)
    expect(body.textContent).not.toContain('图片：')
  })
})

describe('别人文章里的链接标明来历', () => {
  it('别人的文章：外站链接带四个标记，本页链接没有 rel', async () => {
    const body = await guestBody('[外站](https://example.com/) [本页](#标题)\n\n## 标题')
    const [outside, here] = body.querySelectorAll('a')

    expect(outside!.outerHTML).toBe(`<a href="https://example.com/" ${REL}>外站</a>`)
    expect(here).not.toHaveAttribute('rel')
  })

  it.each([
    '//example.com/',
    '/\\example.com/',
    '/&#9;/example.com/',
    'http://example.com/',
    'https://blog.curryxu.com.example.com/',
    'https://blog.curryxu.com@example.com/',
    'https://curryxu.com/',
  ])('别人的文章 / 指向其他站点：%s', async (href) => {
    expect((await guestBody(`<a href="${href}">链</a>`)).innerHTML).toContain(REL)
  })

  it.each([
    '/posts/b/',
    'b/',
    '?page=2',
    'https://blog.curryxu.com/posts/b/',
    'http://blog.curryxu.com/posts/b/',
    '//blog.curryxu.com/',
    'mailto:a@example.com',
    'https://exa mple.com/',
  ])('别人的文章 / 本站、邮件与打不开的地址没有 rel：%s', async (href) => {
    const link = (await guestBody(`<a href="${href}">链</a>`)).querySelector('a')!
    expect(link).toHaveAttribute('href')
    expect(link).not.toHaveAttribute('rel')
  })

  it('站长的文章：同样两个链接都没有 rel', async () => {
    const { content } = await renderMarkdown('[外站](https://example.com/) [本页](#a)')
    expect(renderToStaticMarkup(content)).not.toContain('rel=')
  })
})
