// D1 Phase 2 shell — navigation model derived from garden-nav.ko.json.
// The JSON stays the single source; this file only reshapes it into the
// eight top-menu units of the v15 board and answers "where am I?".
// Route matching mirrors components/layout/Sidebar.tsx (computeActive).

import {
  gardenNav,
  type BadgeKey,
  type GardenNavItem,
  type GardenNavSection,
} from '@/lib/i18n/garden-nav';

export interface NavLink {
  key: string;
  href: string;
  ko: string;
  en: string;
}

export interface TopUnit {
  key: string;
  href: string;
  ko: string;
  navEn: string;
  badgeKey?: BadgeKey;
  /** Dropdown entries (empty = plain link). */
  links: NavLink[];
  sectionKey: string;
}

function itemLinks(item: GardenNavItem): NavLink[] {
  return (item.children ?? []).map((c) => ({ key: c.key, href: c.href, ko: c.ko, en: c.en }));
}

function sectionUnit(section: GardenNavSection): TopUnit {
  const first = section.items[0];
  return {
    key: section.key,
    href: first.href,
    ko: section.navKo ?? section.label,
    navEn: section.navEn ?? '',
    links: section.items.map((i) => ({ key: i.key, href: i.href, ko: i.ko, en: i.en })),
    sectionKey: section.key,
  };
}

function itemUnit(section: GardenNavSection, item: GardenNavItem): TopUnit {
  return {
    key: item.key,
    href: item.href,
    ko: item.ko,
    navEn: item.navEn ?? '',
    badgeKey: item.badgeKey,
    links: itemLinks(item),
    sectionKey: section.key,
  };
}

export const TOP_UNITS: TopUnit[] = gardenNav.sections.flatMap((section) => {
  if (section.navEn) return [sectionUnit(section)];
  return section.items.filter((i) => i.navEn).map((i) => itemUnit(section, i));
});

const ALL_HREFS: string[] = gardenNav.sections.flatMap((s) =>
  s.items.flatMap((i) => [i.href, ...(i.children ?? []).map((c) => c.href)]),
);

/** Exact match with query-tab awareness (same rule as the old Sidebar). */
export function isHrefActive(href: string, pathname: string, tabQuery: string | null): boolean {
  const qIdx = href.indexOf('?');
  if (qIdx === -1) {
    if (pathname !== href) return false;
    if (!tabQuery) return true;
    for (const h of ALL_HREFS) {
      const i = h.indexOf('?');
      if (i === -1 || h.slice(0, i) !== pathname) continue;
      if (new URLSearchParams(h.slice(i + 1)).get('tab') === tabQuery) return false;
    }
    return true;
  }
  if (pathname !== href.slice(0, qIdx)) return false;
  return new URLSearchParams(href.slice(qIdx + 1)).get('tab') === tabQuery;
}

function pathOf(href: string): string {
  const i = href.indexOf('?');
  return i === -1 ? href : href.slice(0, i);
}

interface Match {
  unit: TopUnit;
  link: NavLink;
  sub?: string;
  score: number;
}

/** Best match for the current route: exact (incl. tab) beats longest prefix. */
function bestMatch(pathname: string, tabQuery: string | null): Match | null {
  let best: Match | null = null;
  const consider = (unit: TopUnit, link: NavLink, sub?: string) => {
    const p = pathOf(link.href);
    let score = -1;
    if (isHrefActive(link.href, pathname, tabQuery)) score = 10_000 + p.length;
    else if (p !== '/' && pathname.startsWith(`${p}/`)) score = p.length;
    if (score > (best?.score ?? -1)) best = { unit, link, sub, score };
  };
  for (const section of gardenNav.sections) {
    for (const item of section.items) {
      const unit = TOP_UNITS.find((u) => u.key === (section.navEn ? section.key : item.key));
      if (!unit) continue;
      consider(unit, { key: item.key, href: item.href, ko: item.ko, en: item.en }, item.sub);
      for (const c of item.children ?? []) consider(unit, { key: c.key, href: c.href, ko: c.ko, en: c.en }, item.sub);
    }
  }
  return best;
}

export function activeUnitKey(pathname: string, tabQuery: string | null): string | null {
  return bestMatch(pathname, tabQuery)?.unit.key ?? null;
}

export interface PageTitle {
  crumb: string;
  ko: string;
  /** Lowercase Latin only — safe for the hand font (letters and ! . : ?). */
  hand: string;
  sub?: string;
}

export function handSafe(text: string): string {
  return text.toLowerCase().replace(/[^a-z !.:?]/g, '').replace(/\s+/g, ' ').trim();
}

export function pageTitleFor(pathname: string, tabQuery: string | null): PageTitle | null {
  const m = bestMatch(pathname, tabQuery);
  if (!m) return null;
  const trail = m.unit.ko === m.link.ko ? [m.link.ko] : [m.unit.ko, m.link.ko];
  return {
    crumb: [m.unit.sectionKey.toUpperCase(), ...trail].join(' / '),
    ko: m.link.ko,
    hand: handSafe(m.link.en),
    sub: m.sub,
  };
}

/** Routes whose workspace fills the screen get the compact title strip. */
export function isCompactTitleRoute(pathname: string): boolean {
  return (
    pathname === '/studio' ||
    pathname.startsWith('/studio/') ||
    pathname === '/products/new' ||
    /^\/products\/[^/]+\/edit$/.test(pathname)
  );
}

/** The dashboard keeps the lined menu; every other route is a work page. */
export function isDashboardRoute(pathname: string): boolean {
  return pathname === '/' || pathname === '/dashboard';
}
