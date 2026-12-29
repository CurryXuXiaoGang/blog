'use client'

import { useSearchParams } from 'next/navigation'
import { useEffect, useState } from 'react'

/**
 * For the not-found page: Next leaves it only when the path changes, so a link from /?page=99 to /
 * changes the address and nothing else. A full load asks the server what the new address shows.
 */
export default function ReloadOnNewQuery() {
  const query = String(useSearchParams())
  const [first] = useState(query)
  useEffect(() => {
    if (query !== first) window.location.reload()
  }, [query, first])
  return null
}
