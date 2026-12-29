import { cookies, headers } from 'next/headers'
import { LANG_COOKIE, pickLang, type Lang } from './lang'

/** The language this request asks for; writing pages are forced to Chinese by the caller. */
export async function requestLang(): Promise<Lang> {
  const [jar, sent] = await Promise.all([cookies(), headers()])
  return pickLang(jar.get(LANG_COOKIE)?.value, sent.get('accept-language'))
}
