import Link from 'next/link'

interface AccountEntryProps {
  className?: string
}

// Static 「账号」 entry — no cookies/headers read here so the layout stays cacheable (D4).
export function AccountEntry({ className }: AccountEntryProps) {
  return (
    <Link href="/account" prefetch={false} className={className}>
      账号
    </Link>
  )
}
