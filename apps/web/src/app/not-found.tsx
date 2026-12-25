import Link from 'next/link'

export default function NotFound() {
  return (
    <>
      <h1>页面不存在</h1>
      <Link href="/">回到首页</Link>
    </>
  )
}
