'use client';
// D1 Phase 2 — mobile drawer (below lg). Korean large, English small.
// Every unit and every dropdown link of the top menu is reachable here,
// so narrow screens keep access to all routes the old Sidebar listed.

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import strings from './garden-shell.strings.ko.json';
import { TOP_UNITS } from './nav-model';
import LogoutButton from './LogoutButton';

export default function MobileDrawer() {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  const closeRef = useRef<HTMLButtonElement>(null);
  const openRef = useRef<HTMLButtonElement>(null);

  useEffect(() => { setOpen(false); }, [pathname]);

  useEffect(() => {
    if (!open) return;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
      openRef.current?.focus();
    };
  }, [open]);

  return (
    <>
      <button
        ref={openRef}
        type="button"
        className="gd-drawer__open"
        aria-label={strings.header.drawerOpen}
        aria-expanded={open}
        aria-controls="gd-drawer"
        onClick={() => setOpen(true)}
      >
        <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M3 6.5h18M3 12h18M3 17.5h18" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
        </svg>
      </button>
      {open && (
        <div className="gd-drawer" id="gd-drawer" role="dialog" aria-modal="true" aria-label={strings.header.drawerTitle}>
          <div className="gd-drawer__scrim" onClick={() => setOpen(false)} aria-hidden="true" />
          <div className="gd-drawer__panel">
            <div className="gd-drawer__head">
              <span className="gd-eyebrow">{strings.header.drawerTitle}</span>
              <button ref={closeRef} type="button" className="gd-drawer__close" aria-label={strings.header.drawerClose} onClick={() => setOpen(false)}>
                <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 3l10 10M13 3L3 13" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" /></svg>
              </button>
            </div>
            <ul className="gd-drawer__list">
              {TOP_UNITS.map((u) => (
                <li key={u.key}>
                  <Link href={u.href} className="gd-drawer__unit">
                    <b>{u.ko}</b>
                    <span className="gd-mono">{u.navEn}</span>
                  </Link>
                  {u.links.length > 0 && (
                    <ul className="gd-drawer__sub">
                      {u.links.map((l) => (
                        <li key={l.key}>
                          <Link href={l.href}>
                            <span>{l.ko}</span>
                            <i className="gd-mono">{l.en}</i>
                          </Link>
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              ))}
            </ul>
            <LogoutButton />
          </div>
        </div>
      )}
    </>
  );
}
