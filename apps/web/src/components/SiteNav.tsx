'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useId, type RefObject } from 'react'
import { NAV, type NavItem } from './nav'
import styles from './SiteHeader.module.css'
import { useDisclosure } from './useDisclosure'

const LINK_CLASS = `${styles.navLink} tap-target`

export default function SiteNav() {
  // Why the key: the header stays mounted across pages; a page change starts it closed again.
  return <Nav key={usePathname()} />
}

function Nav() {
  return (
    <nav aria-label="主导航" className={styles.nav}>
      <ul className={styles.navList}>
        {NAV.map((item) =>
          item.kind === 'group' ? (
            <DropdownGroup key={item.label} group={item} />
          ) : (
            <li key={item.label}>
              {/* 「博客」 is this site: no full page load. */}
              {item.href === '/' ? (
                <Link href={item.href} className={LINK_CLASS}>
                  {item.label}
                </Link>
              ) : (
                <a href={item.href} className={LINK_CLASS}>
                  {item.label}
                </a>
              )}
            </li>
          ),
        )}
      </ul>
    </nav>
  )
}

function DropdownGroup({ group }: { group: Extract<NavItem, { kind: 'group' }> }) {
  const { open, toggle, close, buttonRef, panelRef } = useDisclosure()
  const panelId = useId()

  return (
    <li className={styles.group}>
      <button
        ref={buttonRef}
        type="button"
        className={LINK_CLASS}
        aria-expanded={open}
        aria-controls={panelId}
        onClick={toggle}
      >
        {group.label}
        <span className={styles.chevron} aria-hidden="true" />
      </button>
      <ul
        id={panelId}
        ref={panelRef as RefObject<HTMLUListElement | null>}
        className={styles.dropdown}
        hidden={!open}
      >
        {group.items.map((item) => (
          <li key={item.href}>
            <a href={item.href} className={styles.dropdownLink} onClick={close}>
              <span className={styles.itemLabel}>{item.label}</span>
              <span className={styles.itemDescription}>{item.description}</span>
            </a>
          </li>
        ))}
      </ul>
    </li>
  )
}
