/** Proves: post-authoring / 从写作页进后台（其他作者不为它多取任何东西） */
import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import OwnerEntry from './entry'

/** Told when the browser would fetch the admin entry. */
const fetched = vi.hoisted(() => vi.fn())
vi.mock('./AdminEntry', () => {
  fetched()
  return { default: () => <a href="/write/admin">admin</a> }
})

describe('写作页的后台入口按需取', () => {
  it('不画入口时不导入，画了才导入', async () => {
    const entry = <OwnerEntry authUrl="https://curryxu.com" />
    // What the writing page does for anyone but the site owner: the element is never drawn.
    render(<>{false && entry}</>)
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(fetched).not.toHaveBeenCalled()

    render(entry)
    expect(await screen.findByRole('link', { name: 'admin' })).toBeInTheDocument()
    expect(fetched).toHaveBeenCalled()
  })
})
