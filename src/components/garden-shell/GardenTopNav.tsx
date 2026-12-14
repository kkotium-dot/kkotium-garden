'use client';
// D1 Phase 2 — top menu (handoff section 2 item 3, board v15 nav).
// Eight units from garden-nav.ko.json. Lowercase English in Plex Mono 600;
// Korean on hover / keyboard focus. Both labels share one grid cell so the
// wider one fixes the width (no jitter). Current unit = 1px ellipse. Dashboard
// = lined bar, work pages = red band; both share one geometry so labels do not
// move between them. Dropdown: hover opens (150ms close delay), clicking the
// unit pins it open (click again / outside / Escape closes), choosing an item
// closes it. Keyboard focus also opens it.

import { Suspense, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { useSidebarStats } from '@/lib/hooks/useDashboardData';
import type { BadgeKey } from '@/lib/i18n/garden-nav';
import strings from './garden-shell.strings.ko.json';
import { TOP_UNITS, activeUnitKey, isDashboardRoute, isHrefActive, type TopUnit } from './nav-model';

function Chevron() {
  return (
    <svg className="gd-nav__chev" width="9" height="9" viewBox="0 0 10 10" aria-hidden="true">
      <path d="M2 3.5l3 3 3-3" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
    </svg>
  );
}

const CLOSE_DELAY_MS = 150;

function UnitItem({ unit, current, badge, pathname, tabQuery }: {
  unit: TopUnit;
  current: boolean;
  badge: number;
  pathname: string;
  tabQuery: string | null;
}) {
  // hover: pointer over the unit or its dropdown (closes 150ms after leaving).
  // pinned: the unit link was clicked; stays open until clicked again, an
  // outside click, Escape, or a dropdown item is chosen.
  const [hover, setHover] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [closed, setClosed] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const linkRef = useRef<HTMLAnchorElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hasMenu = unit.links.length > 0;

  const clearTimer = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };
  useEffect(() => clearTimer, []);

  useEffect(() => {
    if (!pinned) return;
    const onDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setPinned(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [pinned]);

  const closeAll = () => {
    clearTimer();
    setHover(false);
    setPinned(false);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape' && hasMenu) {
      closeAll();
      setClosed(true);
      linkRef.current?.focus();
    }
  };

  const open = hasMenu && !closed && (hover || pinned);

  return (
    <div
      ref={wrapRef}
      className={`gd-nav__item${current ? ' is-current' : ''}${hasMenu ? ' has-menu' : ''}${open ? ' is-open' : ''}${closed ? ' is-closed' : ''}`}
      onKeyDown={onKeyDown}
      onMouseEnter={() => { clearTimer(); setHover(true); }}
      onMouseLeave={() => {
        clearTimer();
        timer.current = setTimeout(() => { setHover(false); setClosed(false); }, CLOSE_DELAY_MS);
      }}
      onFocus={(e) => { if ((e.target as Node) === linkRef.current) setClosed(false); }}
    >
      <Link
        ref={linkRef}
        href={unit.href}
        className="gd-nav__link"
        aria-label={badge > 0 ? `${unit.ko} ${badge}` : unit.ko}
        aria-current={current ? 'page' : undefined}
        aria-haspopup={hasMenu ? 'true' : undefined}
        aria-expanded={hasMenu ? open : undefined}
        onClick={() => { if (hasMenu) { setClosed(false); setPinned((v) => !v); } }}
      >
        <span className="gd-nav__label" aria-hidden="true">
          <span className="gd-nav__en">{unit.navEn}</span>
          <span className="gd-nav__ko">{unit.ko}</span>
        </span>
        {badge > 0 && <span className="gd-nav__badge" aria-hidden="true">{badge > 99 ? '99+' : badge}</span>}
        {hasMenu && <Chevron />}
      </Link>
      {hasMenu && (
        <div className="gd-nav__dd" role="menu" aria-label={unit.ko}>
          {unit.links.map((l) => (
            <Link
              key={l.key}
              href={l.href}
              role="menuitem"
              aria-current={isHrefActive(l.href, pathname, tabQuery) ? 'page' : undefined}
              onClick={() => { closeAll(); linkRef.current?.blur(); (document.activeElement as HTMLElement | null)?.blur(); }}
            >
              <b>{l.ko}</b>
              <i>{l.en}</i>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

function GardenTopNavInner() {
  const pathname = usePathname() ?? '/';
  const tabQuery = useSearchParams().get('tab');
  const { counts } = useSidebarStats();
  const currentKey = activeUnitKey(pathname, tabQuery);
  const band = !isDashboardRoute(pathname);

  const badgeOf = (key?: BadgeKey): number => {
    if (!counts || !key) return 0;
    if (key === 'zombie') return counts.zombieCount;
    if (key === 'orders') return counts.ordersCount;
    if (key === 'sourcing') return counts.sourcingCount;
    if (key === 'draft') return counts.draftCount;
    if (key === 'oos') return counts.oosCount;
    return 0;
  };

  return (
    <nav className={`gd-nav ${band ? 'gd-nav--band' : 'gd-nav--lined'}`} aria-label={strings.header.menuAria}>
      <div className="gd-nav__row">
        {TOP_UNITS.map((u) => (
          <UnitItem
            key={u.key}
            unit={u}
            current={u.key === currentKey}
            badge={badgeOf(u.badgeKey)}
            pathname={pathname}
            tabQuery={tabQuery}
          />
        ))}
      </div>
    </nav>
  );
}

export default function GardenTopNav() {
  return (
    <Suspense fallback={null}>
      <GardenTopNavInner />
    </Suspense>
  );
}
