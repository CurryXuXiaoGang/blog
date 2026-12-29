/** The interface language (site-language, 界面语言的决定). Used by server and browser code. */
export type Lang = 'zh' | 'en'

export const LANG_COOKIE = 'blog_lang'

/** What the login service says about the reader. */
export type Account = { signedIn: boolean; language: Lang | null }

/** Where a record came from: a click, a copy of the account's, a click not saved to it. */
export type Mark = '' | 'account' | 'unsaved'

export type LangRecord = { lang: Lang; mark: Mark }

/** The cookie's value, read; null when it is not one this site writes. */
export function parseRecord(value: string | undefined): LangRecord | null {
  const found = /^(zh|en)(?:\.(account|unsaved))?$/.exec(value ?? '')
  return found ? { lang: found[1] as Lang, mark: (found[2] ?? '') as Mark } : null
}

/**
 * The record after an answer (design D10a), for what was there before this page; a click on this
 * page is the provider's to keep. null: no record, the browser's language.
 */
export function settle(record: LangRecord | null, account: Account): LangRecord | null {
  if (!account.signedIn) return record?.mark === '' ? record : null
  // An unsaved click the account already holds was saved after all (design D19).
  if (record?.mark === 'unsaved' && record.lang !== account.language) return record
  if (account.language) return { lang: account.language, mark: 'account' }
  return record?.mark === 'account' ? null : record
}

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

/** The recorded language, else the browser's first language, else Chinese. */
export function pickLang(cookie: string | undefined, acceptLanguage: string | null): Lang {
  const record = parseRecord(cookie)
  if (record) return record.lang
  const first = preferred(acceptLanguage ?? '')
  return !first || first === '*' || first.startsWith('zh') ? 'zh' : 'en'
}

export const htmlLang = (lang: Lang) => (lang === 'zh' ? 'zh-CN' : 'en')

/**
 * The writing pages are always Chinese (design D5). Their language buttons do nothing; the login
 * service's answer still rewrites or deletes the record there (design D9).
 */
export const isWritePath = (pathname: string) =>
  pathname === '/write' || pathname.startsWith('/write/')

/** Request header by which the proxy tells the layout that this is a writing page (design D14). */
export const FIXED_HEADER = 'x-ui-fixed'
