import Link from 'next/link'

export default function NotFound() {
  return (
    <>
      <h1>页面不存在</h1>
      {/* inline-block lets the global `a` min-height apply (24×24 target, design.md §7). */}
      <Link href="/" style={{ display: 'inline-block' }}>
        回到博客首页
      </Link>
    </>
  )
}
