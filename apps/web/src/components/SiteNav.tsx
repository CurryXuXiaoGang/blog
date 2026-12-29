'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useId, type RefObject } from 'react'
import { NAV, type NavItem } from './nav'
import styles from './SiteHeader.module.css'
import { useDisclosure } from './useDisclosure'

const LINK_CLASS = `${styles.navLink} tap-target`

type LinkItem = Extract<NavItem, { kind: 'link' }>
type Group = Extract<NavItem, { kind: 'group' }>

const LINKS = NAV.filter((item) => item.kind === 'link')
const GROUPS = NAV.filter((item) => item.kind === 'group')

export default function SiteNav() {
  // Why the key: the header stays mounted across pages; a page change starts it closed again.
  return <Nav key={usePathname()} />
}

function Nav() {
  return (
    <>
      <nav aria-label="主导航" className={styles.nav}>
        <ul className={styles.navList}>
          {NAV.map((item) =>
            item.kind === 'group' ? (
              <DropdownGroup key={item.label} group={item} />
            ) : (
              <li key={item.label}>
                <NavLink item={item} className={LINK_CLASS} />
              </li>
            ),
          )}
        </ul>
      </nav>
      <MobileMenu />
    </>
  )
}

function NavLink(props: { item: LinkItem; className: string; onClick?: () => void }) {
  const { item, ...rest } = props
  // 「博客」 is this site: no full page load.
  return item.href === '/' ? (
    <Link href={item.href} {...rest}>
      {item.label}
    </Link>
  ) : (
    <a href={item.href} {...rest}>
      {item.label}
    </a>
  )
}

/** Below 768px: every entry behind one button, the groups after the links. */
function MobileMenu() {
  const { open, toggle, close, buttonRef, panelRef } = useDisclosure()
  const sheetId = useId()

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        // Why tap-target: the rounded corners alone would cut into the 44×44 tap area.
        className={`${styles.menuButton} tap-target`}
        aria-label="菜单"
        aria-expanded={open}
        aria-controls={sheetId}
        onClick={toggle}
      >
        <span className={styles.menuIcon} aria-hidden="true" />
      </button>
      <nav id={sheetId} ref={panelRef} aria-label="主导航" className={styles.sheet} hidden={!open}>
        <ul className={styles.sheetList}>
          {LINKS.map((item) => (
            <li key={item.label}>
              <NavLink item={item} className={styles.sheetLink} onClick={close} />
            </li>
          ))}
          {GROUPS.map((group) => (
            <MenuGroup key={group.label} group={group} onPick={close} />
          ))}
        </ul>
      </nav>
    </>
  )
}

function MenuGroup({ group, onPick }: { group: Group; onPick: () => void }) {
  const titleId = useId()

  return (
    <li>
      <p id={titleId} className={styles.groupTitle}>
        {group.label}
      </p>
      <ul aria-labelledby={titleId} className={styles.sheetList}>
        {group.items.map((item) => (
          <li key={item.href}>
            <a href={item.href} className={styles.sheetLink} onClick={onPick}>
              {item.label}
            </a>
          </li>
        ))}
      </ul>
    </li>
  )
}

function DropdownGroup({ group }: { group: Group }) {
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
