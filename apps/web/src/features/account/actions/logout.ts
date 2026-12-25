'use server'

import { redirect } from 'next/navigation'
import { clearSession } from '@/lib/session'
import { getNextCookieJar, rejectIfCrossSite } from '@/lib/session/next'

// logoutAction: cross-site guard → clearSession → redirect('/').
// Does NOT call the auth service (spec: 退出登录 / 认证服务不可用时退出).
export async function logoutAction(): Promise<void> {
  const crossSite = await rejectIfCrossSite()
  if (!crossSite.ok) {
    // 403 — do nothing, return without redirect
    return
  }

  const jar = await getNextCookieJar()
  clearSession(jar)
  redirect('/')
}
