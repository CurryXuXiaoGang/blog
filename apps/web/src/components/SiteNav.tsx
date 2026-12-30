'use client'

import Link from 'next/link'
import { useId, type RefObject } from 'react'
import { htmlLang } from '@/lib/i18n/lang'
import { useI18n } from '@/lib/i18n/LanguageProvider'
import { AccountLink } from './AccountLink'
import { NAV, type NavItem } from './nav'
import styles from './SiteHeader.module.css'
import { useDisclosure } from './useDisclosure'

const LINK_CLASS = `${styles.navLink} tap-target`

type LinkItem = Extract<NavItem, { kind: 'link' }>
type Group = Extract<NavItem, { kind: 'group' }>

const LINKS = NAV.filter((item) => item.kind === 'link')
const GROUPS = NAV.filter((item) => item.kind === 'group')

export default function SiteNav() {
  const { t } = useI18n()

  return (
    <>
      <nav aria-label={t('mainNav')} className={styles.nav}>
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
      <LanguageButton />
      <MobileMenu />
    </>
  )
}

/** Named after the other language, which it switches to. */
function LanguageButton() {
  const { lang, t, setLang } = useI18n()
  const other = lang === 'zh' ? 'en' : 'zh'

  return (
    <button
      type="button"
      // Why tap-target: the rounded ends alone would cut into the 44×44 tap area.
      className={`${styles.language} tap-target`}
      lang={htmlLang(other)}
      // Why: the box being typed in keeps the focus, the selection and an input method's text.
      onMouseDown={(event) => event.preventDefault()}
      onClick={() => setLang(other)}
    >
      {t('otherLanguage')}
    </button>
  )
}

function NavLink(props: { item: LinkItem; className: string; onClick?: () => void }) {
  const { item, ...rest } = props
  const { t } = useI18n()
  // The one entry whose word and address depend on whether the reader is signed in.
  if (item.label === 'account') return <AccountLink {...rest} />
  // 「博客」 is this site: no full page load.
  return item.href === '/' ? (
    <Link href={item.href} {...rest}>
      {t(item.label)}
    </Link>
  ) : (
    <a href={item.href} {...rest}>
      {t(item.label)}
    </a>
  )
}

/** Below 768px: every entry behind one button, the groups after the links. */
function MobileMenu() {
  const { t } = useI18n()
  const { open, toggle, close, buttonRef, panelRef } = useDisclosure()
  const sheetId = useId()

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        // Why tap-target: the rounded corners alone would cut into the 44×44 tap area.
        className={`${styles.menuButton} tap-target`}
        aria-label={t('menu')}
        aria-expanded={open}
        aria-controls={sheetId}
        onClick={toggle}
      >
        <span className={styles.menuIcon} aria-hidden="true" />
      </button>
      <nav
        id={sheetId}
        ref={panelRef}
        aria-label={t('mainNav')}
        className={styles.sheet}
        hidden={!open}
      >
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
  const { t } = useI18n()
  const titleId = useId()

  return (
    <li>
      <p id={titleId} className={styles.groupTitle}>
        {t(group.label)}
      </p>
      <ul aria-labelledby={titleId} className={styles.sheetList}>
        {group.items.map((item) => (
          <li key={item.href}>
            <a href={item.href} className={styles.sheetLink} onClick={onPick}>
              {t(item.label)}
            </a>
          </li>
        ))}
      </ul>
    </li>
  )
}

function DropdownGroup({ group }: { group: Group }) {
  const { t } = useI18n()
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
        {t(group.label)}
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
              <span className={styles.itemLabel}>{t(item.label)}</span>
              <span className={styles.itemDescription}>{t(item.description)}</span>
            </a>
          </li>
        ))}
      </ul>
    </li>
  )
}
