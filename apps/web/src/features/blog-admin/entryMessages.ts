/**
 * The two strings of the way in from the writing page, apart from the rest: its script must not
 * bring the admin pages' table along. `messages.ts` holds them too, by taking these.
 */
export const zhEntry = {
  admin: '博客后台',
  waitingCount: '{n} 个待审核',
}

export const enEntry: typeof zhEntry = {
  admin: 'Blog admin',
  waitingCount: '{n} waiting',
}
