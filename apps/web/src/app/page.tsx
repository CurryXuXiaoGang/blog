import { Suspense } from 'react'
import { AccountDeletedNotice } from '@/features/account/components/AccountDeletedNotice'

export default function HomePage() {
  return (
    <>
      <Suspense fallback={null}>
        <AccountDeletedNotice />
      </Suspense>
      <article>
        <h1>curryxu</h1>
        <p>这是 curry 的个人博客，记录技术思考与学习笔记。</p>
      </article>
    </>
  )
}
