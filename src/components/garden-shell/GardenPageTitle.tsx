'use client';
// D1 work page title zone (P3.1): pink paper sheet + two pills (zone, screen)
// + hand title + Korean title, closed by the hand-drawn border. Not shown on the
// dashboard. The Korean title is not an h1: pages keep their own heading
// until Phase 4 restyles each page.

import { Suspense } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';
import { isCompactTitleRoute, isDashboardRoute, pageTitleFor } from './nav-model';

function Pills({ zone, screen }: { zone: string; screen: string }) {
  return (
    <span className="gd-title__pills">
      <span className="gd-pill gd-pill--fill">{zone}</span>
      <span className="gd-pill">{screen}</span>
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
          <p className="gd-title__ko">{t.ko}</p>
          <Pills zone={t.zone} screen={t.screen} />
        </div>
        <div className="gd-cut" aria-hidden="true" />
      </>
    );
  }
  return (
    <>
      <div className="gd-title">
        <Pills zone={t.zone} screen={t.screen} />
        {t.hand && <span className="gd-title__hand gd-hw" aria-hidden="true">{t.hand}</span>}
        <p className="gd-title__ko">{t.ko}</p>
      </div>
      <div className="gd-cut" aria-hidden="true" />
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
