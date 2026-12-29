/** The interface language (site-language, 界面语言的决定). Used by server and browser code. */
export type Lang = 'zh' | 'en'

export const LANG_COOKIE = 'blog_lang'

/** The first language of the highest weight in Accept-Language, as navigator.languages[0] is. */
function preferred(acceptLanguage: string): string {
  let best = ''
  let bestWeight = 0
  for (const item of acceptLanguage.split(',')) {
    const [tag, ...params] = item.split(';').map((part) => part.trim())
    const q = params.find((param) => param.toLowerCase().startsWith('q='))
    const weight = q ? Number(q.slice(2)) : 1
    if (weight > bestWeight) [best, bestWeight] = [tag, weight]
  }
  return best.toLowerCase()
}

/** What the reader clicked, else the browser's first language, else Chinese. */
export function pickLang(cookie: string | undefined, acceptLanguage: string | null): Lang {
  if (cookie === 'zh' || cookie === 'en') return cookie
  const first = preferred(acceptLanguage ?? '')
  return !first || first === '*' || first.startsWith('zh') ? 'zh' : 'en'
}

export const htmlLang = (lang: Lang) => (lang === 'zh' ? 'zh-CN' : 'en')

/** The writing pages are always Chinese and leave the recorded language alone (design D5). */
export const isWritePath = (pathname: string) =>
  pathname === '/write' || pathname.startsWith('/write/')

/** Request header by which the proxy tells the layout that this is a writing page (design D14). */
export const FIXED_HEADER = 'x-ui-fixed'
