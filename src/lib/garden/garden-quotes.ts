// src/lib/garden/garden-quotes.ts
// ============================================================================
// QUOTE-ROTATION (2026-12-14) — picks the garden arch quote. Pure, so the
// server never decides it: callers render quotes.fallback first and call
// pickGardenQuote after mount (#427: no clock on the first render; the
// server runs in UTC, the owner's screen in KST).
//
// Order: special lines first, in special.order (= the owner's approved table,
// 2026-12-15); the first one whose condition holds wins. A line with
// enabled: false (newReview, no review data) never shows.
//   milestone        today crossed an order milestone (isOrderMilestone)
//   firstOrderToday  an order arrived today
//   manyOrders       ordersToShip >= special.manyOrders.minOrdersToShip
//   allShippedToday  today's orders all shipped
//   noDecisions      nothing waits in the disposition queue
//   rootTookHold     a backup or substitute supplier saved a product today
//   bestWeek         this week's sales beat last week's same span
//   newReview        disabled
//   allDone          todayCount === 0; allDoneNight on the night theme
// Then the rotation: night list when theme is 'night' and the list is not
// empty, else day list; index = KST day number mod list length, so every
// screen shows the same quote all day. Then the fallback.
// ============================================================================
import quotes from './garden-quotes.json';

export type GardenTheme = 'day' | 'night';

export interface GardenQuoteInput {
  now: Date;
  theme?: GardenTheme;
  /** Today's to-do count; undefined while not loaded (no special line then). */
  todayCount?: number;
  /** Paid orders waiting to ship; undefined while not loaded. */
  ordersToShip?: number;
  /** True when today holds an order milestone (see isOrderMilestone). */
  milestone?: boolean;
  /** Garden signals (dashboard stats gardenSignals); undefined = unknown. */
  firstOrderToday?: boolean;
  allShippedToday?: boolean;
  noDecisions?: boolean;
  savedBySubstituteToday?: number;
  bestWeek?: boolean;
}

export type SpecialKey =
  | 'milestone' | 'firstOrderToday' | 'manyOrders' | 'allShippedToday' | 'noDecisions'
  | 'rootTookHold' | 'bestWeek' | 'newReview' | 'allDone';

export type GardenQuoteSource =
  | Exclude<SpecialKey, 'allDone'> | 'allDoneDay' | 'allDoneNight' | 'day' | 'night' | 'fallback';

export interface GardenQuote {
  text: string;
  source: GardenQuoteSource;
}

export const GARDEN_QUOTE_FALLBACK: string = quotes.fallback;

const KST_OFFSET_MS = 9 * 60 * 60 * 1000;

/** Days since 1970-01-01 in KST (changes at 00:00 KST). */
export function kstDayNumber(now: Date): number {
  return Math.floor((now.getTime() + KST_OFFSET_MS) / 86_400_000);
}

interface SpecialLine { text: string; enabled?: boolean }

function specialLine(key: SpecialKey, input: GardenQuoteInput): GardenQuote | null {
  const sp = quotes.special as unknown as Record<string, SpecialLine & { minOrdersToShip?: number }>;
  const hit = (k: Exclude<SpecialKey, 'allDone'>, on: boolean): GardenQuote | null => {
    const line = sp[k];
    if (!on || !line || !line.text || line.enabled === false) return null;
    return { text: line.text, source: k };
  };
  switch (key) {
    case 'milestone': return hit('milestone', input.milestone === true);
    case 'firstOrderToday': return hit('firstOrderToday', input.firstOrderToday === true);
    case 'manyOrders': {
      const min = sp.manyOrders?.minOrdersToShip ?? 1;
      return hit('manyOrders', input.ordersToShip != null && input.ordersToShip >= min);
    }
    case 'allShippedToday': return hit('allShippedToday', input.allShippedToday === true);
    case 'noDecisions': return hit('noDecisions', input.noDecisions === true);
    case 'rootTookHold': return hit('rootTookHold', (input.savedBySubstituteToday ?? 0) > 0);
    case 'bestWeek': return hit('bestWeek', input.bestWeek === true);
    case 'newReview': return hit('newReview', false);
    case 'allDone': {
      if (input.todayCount !== 0) return null;
      const night = sp.allDoneNight;
      if (input.theme === 'night' && night?.text) return { text: night.text, source: 'allDoneNight' };
      const day = sp.allDoneDay;
      return day?.text ? { text: day.text, source: 'allDoneDay' } : null;
    }
    default: return null;
  }
}

export function pickGardenQuote(input: GardenQuoteInput): GardenQuote {
  for (const key of quotes.special.order as SpecialKey[]) {
    const line = specialLine(key, input);
    if (line) return line;
  }
  const night = input.theme === 'night' && quotes.night.length > 0;
  const list: string[] = night ? quotes.night : quotes.day;
  if (list.length === 0) return { text: quotes.fallback, source: 'fallback' };
  return { text: list[kstDayNumber(input.now) % list.length], source: night ? 'night' : 'day' };
}

/** Order counts that make a milestone day (special.milestone.when: first sale, 100th order). */
export const ORDER_MILESTONES = [1, 100] as const;

/**
 * True when today's orders crossed a milestone: lifetime count before today
 * was below it and the count including today reached it.
 */
export function isOrderMilestone(lifetimeOrders: number, todayOrders: number): boolean {
  if (!(lifetimeOrders > 0) || !(todayOrders > 0)) return false;
  const before = lifetimeOrders - todayOrders;
  return ORDER_MILESTONES.some((m) => before < m && lifetimeOrders >= m);
}

/** Reads the day/night switch state from <html data-theme>. Client only. */
export function currentGardenTheme(): GardenTheme {
  if (typeof document === 'undefined') return 'day';
  return document.documentElement.getAttribute('data-theme') === 'night' ? 'night' : 'day';
}
