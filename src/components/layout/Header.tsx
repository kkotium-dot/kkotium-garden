'use client';
// Header — D1 Phase 2 shell (2026-12-13, docs/handoff/CODE_HANDOFF_2026-12-13_D1.md).
// Row: Kkotti notice + hand line (left) · red text logo 150 (center) ·
// search and view controls (right). Below: top menu.
// The search field keeps its previous behaviour (input only, no handler).
// The view menu (ShellControls) left the header in P4.3. NotificationCenter (bell) is merged into the
// Kkotti list (P2.1 decision): same endpoints, same actions.

import Link from 'next/link';
import KkottiNotice from '@/components/garden-shell/KkottiNotice';
import GardenTopNav from '@/components/garden-shell/GardenTopNav';
import ThemeToggle from '@/components/garden-shell/ThemeToggle';
import MobileDrawer from '@/components/garden-shell/MobileDrawer';
import LogoutButton from '@/components/garden-shell/LogoutButton';
import strings from '@/components/garden-shell/garden-shell.strings.ko.json';

const H = strings.header;

export default function Header() {
  return (
    <header className="gd-head">
      <div className="gd-head__top">
        <div className="gd-head__left">
          <KkottiNotice />
        </div>
        <Link href="/dashboard" className="gd-head__logo" aria-label={H.homeAria}>
          <img src="/brand/kkotium-logo-text-01-red.svg" alt={H.logoAlt} width={150} height={55} />
        </Link>
        <div className="gd-head__right">
          <label className="gd-head__search">
            <input type="text" aria-label={H.searchAria} placeholder={H.searchPlaceholder} />
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <circle cx="11" cy="11" r="7" />
              <path d="M20 20l-4-4" />
            </svg>
          </label>
          <div className="gd-head__tools">
            <ThemeToggle />
            <LogoutButton className="hidden lg:inline-flex" />
          </div>
          <MobileDrawer />
        </div>
      </div>
      <GardenTopNav />
    </header>
  );
}
