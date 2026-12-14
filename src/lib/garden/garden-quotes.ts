// src/lib/garden/garden-quotes.ts
// ============================================================================
// QUOTE-ROTATION (2026-12-14) — picks the garden arch quote. Pure, so the
// server never decides it: callers render quotes.fallback first and call
// pickGardenQuote after mount (#427: no clock on the first render; the
// server runs in UTC, the owner's screen in KST).
//
// Order:
//   1 manyOrders : ordersToShip >= special.manyOrders.minOrdersToShip
//   2 allDone    : todayCount === 0 (garden state known)
//   3 rotation   : night list when theme is 'night' and the list is not empty,
//                  else day list; index = KST day number mod list length, so
//                  every screen shows the same quote all day.
//   4 fallback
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
}

export type GardenQuoteSource = 'manyOrders' | 'allDone' | 'day' | 'night' | 'fallback';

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

export function pickGardenQuote(input: GardenQuoteInput): GardenQuote {
  const { manyOrders, allDone } = quotes.special;
  if (input.ordersToShip != null && input.ordersToShip >= manyOrders.minOrdersToShip && manyOrders.text) {
    return { text: manyOrders.text, source: 'manyOrders' };
  }
  if (input.todayCount === 0 && allDone.text) {
    return { text: allDone.text, source: 'allDone' };
  }
  const night = input.theme === 'night' && quotes.night.length > 0;
  const list: string[] = night ? quotes.night : quotes.day;
  if (list.length === 0) return { text: quotes.fallback, source: 'fallback' };
  return { text: list[kstDayNumber(input.now) % list.length], source: night ? 'night' : 'day' };
}

/** Reads the day/night switch state from <html data-theme>. Client only. */
export function currentGardenTheme(): GardenTheme {
  if (typeof document === 'undefined') return 'day';
  return document.documentElement.getAttribute('data-theme') === 'night' ? 'night' : 'day';
}
