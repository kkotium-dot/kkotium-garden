// Garden navigation labels — TypeScript view over the JSON dictionary.
// All Korean strings live in garden-nav.ko.json (rule #35). This module
// only re-exports the typed shape so callers stay in TS-land.

import raw from "./garden-nav.ko.json";

export type BadgeKey = "sourcing" | "zombie" | "orders" | "draft" | "oos";

export interface GardenNavChild {
  key: string;
  href: string;
  ko: string;
  en: string;
  icon: string;
  badgeKey?: BadgeKey;
}

export interface GardenNavItem {
  key: string;
  href: string;
  ko: string;
  /** Metaphor / secondary sublabel (function-first label rule #233·§3A). */
  sub?: string;
  en: string;
  /** D1 top-menu English label (lowercase, Plex Mono). Present = this item is a top unit. */
  navEn?: string;
  icon: string;
  badgeKey?: BadgeKey;
  /** Merged workspace stages shown as indented sub-tabs when the section is
   *  active (progressive disclosure, #233·§3B). Every child route preserved. */
  children?: GardenNavChild[];
}

export interface GardenNavSection {
  key: string;
  label: string;
  /** D1 top-menu Korean label when it differs from `label`. */
  navKo?: string;
  /** D1 top-menu English label. Present = the whole section is one top unit. */
  navEn?: string;
  items: GardenNavItem[];
}

export interface MobileTabItem {
  key: string;
  href: string;
  ko: string;
  icon: string;
}

export interface PageTitleEntry {
  zone: string;
  en: string;
  ko: string;
}

export interface GardenNavDict {
  brand: { primary: string; secondary: string };
  /** D1 P3.1: title-zone names for non-menu routes, keyed by exact path. */
  pageTitles: Record<string, PageTitleEntry>;
  sections: GardenNavSection[];
  mascot: { ko: string; en: string; note: string };
  mobileTabs: { items: MobileTabItem[]; more: string };
}

const dict = raw as unknown as GardenNavDict;

export const gardenNav: GardenNavDict = {
  brand: dict.brand,
  pageTitles: Object.fromEntries(
    Object.entries(dict.pageTitles ?? {}).filter(([k]) => k.startsWith('/')),
  ) as Record<string, PageTitleEntry>,
  sections: dict.sections,
  mascot: dict.mascot,
  mobileTabs: dict.mobileTabs,
};
