'use client';
// D1 work page title zone (P3.1): pink paper sheet + two pills (zone, screen)
// + hand title + Korean title, closed by the hand-drawn border. Not shown on the
// dashboard. Phase 4 (P4-TITLE B): on restyled pages the Korean title is the
// page h1 and the page hides its own copy (.gd-dup-title); other pages keep
// their own h1 until their turn, so the title here stays a <p> there.

import { Suspense } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';
import { PILL_FACE, PILL_LOOP } from './hand-paths';
import { isCompactTitleRoute, isDashboardRoute, pageTitleFor } from './nav-model';

// Pages restyled in Phase 4 (grows one page at a time).
const H1_ROUTES = new Set<string>(['/products', '/orders', '/products/new', '/studio', '/control', '/settings/shipping']);

function KoTitle({ text, pathname }: { text: string; pathname: string }) {
  return H1_ROUTES.has(pathname)
    ? <h1 className="gd-title__ko">{text}</h1>
    : <p className="gd-title__ko">{text}</p>;
}

// P4.6 #2: open one-stroke loop around the pill; the filled pill adds an ink
// face set a little off register from the stroke.
function Loop({ fill = false }: { fill?: boolean }) {
  return (
    <>
      {fill && (
        <svg className="gd-pill__face" viewBox="0 0 320 88" preserveAspectRatio="none" aria-hidden="true">
          <path d={PILL_FACE} />
        </svg>
      )}
      <svg className="gd-pill__loop" viewBox="0 0 320 88" preserveAspectRatio="none" aria-hidden="true">
        <path d={PILL_LOOP} vectorEffect="non-scaling-stroke" />
      </svg>
    </>
  );
}

function Pills({ zone, screen }: { zone: string; screen: string }) {
  return (
    <span className="gd-title__pills">
      <span className="gd-pill gd-pill--fill"><Loop fill /><span>{zone}</span></span>
      <span className="gd-pill"><Loop /><span>{screen}</span></span>
    </span>
  );
}

function GardenPageTitleInner() {
  const pathname = usePathname() ?? '/';
  const tabQuery = useSearchParams().get('tab');
  if (isDashboardRoute(pathname)) return null;
  const t = pageTitleFor(pathname, tabQuery);
  if (!t) return null;
  if (isCompactTitleRoute(pathname)) {
    return (
      <>
        <div className="gd-title gd-title--compact">
          {t.hand && <span className="gd-title__hand gd-hw" aria-hidden="true">{t.hand}</span>}
          <KoTitle text={t.ko} pathname={pathname} />
          <Pills zone={t.zone} screen={t.screen} />
        </div>
        <div className="gd-cut gd-title__cut" aria-hidden="true" />
      </>
    );
  }
  return (
    <>
      <div className="gd-title">
        <Pills zone={t.zone} screen={t.screen} />
        {t.hand && <span className="gd-title__hand gd-hw" aria-hidden="true">{t.hand}</span>}
        <KoTitle text={t.ko} pathname={pathname} />
      </div>
      <div className="gd-cut gd-title__cut" aria-hidden="true" />
    </>
  );
}

export default function GardenPageTitle() {
  return (
    <Suspense fallback={null}>
      <GardenPageTitleInner />
    </Suspense>
  );
}
