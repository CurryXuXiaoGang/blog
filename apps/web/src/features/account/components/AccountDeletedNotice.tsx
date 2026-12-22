'use client'

import { useSearchParams } from 'next/navigation'
import { FormAlert } from '@/components/form/FormAlert'
import { ACCOUNT_DELETED_MESSAGE, ACCOUNT_DELETED_NOTICE } from '../delete-account-copy'

export function AccountDeletedNotice() {
  const searchParams = useSearchParams()
  if (searchParams === null || searchParams.get('notice') !== ACCOUNT_DELETED_NOTICE) {
    return null
  }
  return <FormAlert tone="success">{ACCOUNT_DELETED_MESSAGE}</FormAlert>
}
