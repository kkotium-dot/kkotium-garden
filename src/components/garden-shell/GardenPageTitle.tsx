'use client';
// D1 Phase 2 — work page title zone: paper_b sheet + crumb + hand title +
// Korean title + sub, closed by the hand-drawn border. Not shown on the
// dashboard. The Korean title is not an h1: pages keep their own heading
// until Phase 4 restyles each page.

import { Suspense } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';
import { isCompactTitleRoute, isDashboardRoute, pageTitleFor } from './nav-model';

function GardenPageTitleInner() {
  const pathname = usePathname() ?? '/';
  const tabQuery = useSearchParams().get('tab');
  if (isDashboardRoute(pathname)) return null;
  const t = pageTitleFor(pathname, tabQuery);
  if (t && isCompactTitleRoute(pathname)) {
    return (
      <>
        <div className="gd-title gd-title--compact">
          {t.hand && <span className="gd-title__hand gd-hw" aria-hidden="true">{t.hand}</span>}
          <p className="gd-title__ko">{t.ko}</p>
          <span className="gd-title__crumb gd-mono">{t.crumb}</span>
        </div>
        <div className="gd-cut" aria-hidden="true" />
      </>
    );
  }
  return (
    <>
      {t && (
        <div className="gd-title">
          <span className="gd-title__crumb gd-mono">{t.crumb}</span>
          {t.hand && <span className="gd-title__hand gd-hw" aria-hidden="true">{t.hand}</span>}
          <p className="gd-title__ko">{t.ko}</p>
          {t.sub && <span className="gd-sub">{t.sub}</span>}
        </div>
      )}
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
