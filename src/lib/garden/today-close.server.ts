// src/lib/garden/today-close.server.ts
// P4.6 B-1 (2026-12-15): values for the Tonight's Garden card (day close).
// Values only; layout and wording are the design lane's. Every number reuses
// an existing rule:
//   sales / orders   KPI rule (metrics-timeseries #223): Order with a
//                    paymentDate, no status filter, KST calendar day
//   shipped          garden-signals rule: past PAID; cancelled left out
//   ordersToShip     dashboard stats rule: status PAID or PAYED (all days)
//   decisionsPending disposition verdicts (countDispositionPending, #290)
//   rescuedToday     garden-signals rule: SUPPLIER_CHAIN_FALLBACK /
//                    SUPPLIER_REPLACED events today, distinct products
//   substitute       RESOURCE verdicts (the queue's 'find a substitute' group)
//   marginWarn       price review level 'warn' (price-review.ts)
// Read only. 5-minute cache. A failed part is null, never throws.
import { prisma } from '@/lib/prisma';
import { loadDispositionVerdictsCached } from '@/lib/products/disposition-load';
import { loadPriceReview } from '@/lib/products/price-review.server';
import { kstDayStart, SAVED_EVENTS, NOT_SHIPPED, CANCELLED } from './garden-signals.server';

const DAY_MS = 86_400_000;

export type TomorrowKey = 'toShip' | 'substitute' | 'marginWarn';

export interface TodayClose {
  /** KST date the values are for (YYYY-MM-DD). */
  date: string;
  salesToday: number | null;
  /** Same weekday last week, whole day (KST). */
  salesSameWeekdayLastWeek: number | null;
  ordersToday: number | null;
  /** Earliest payment time today (ISO), null when no order today. */
  firstOrderAt: string | null;
  /** Today's non-cancelled orders already past PAID. */
  shippedToday: number | null;
  /** Today's non-cancelled orders not shipped yet. shippedToday + this = today's total. */
  ordersToShipToday: number | null;
  decisionsPending: number | null;
  rescuedToday: number | null;
  /** Up to three to-dos for tomorrow, only those with a count above zero, in this order. */
  tomorrow: Array<{ key: TomorrowKey; count: number }>;
}

async function safe<T>(f: () => Promise<T>): Promise<T | null> {
  try {
    return await f();
  } catch {
    return null;
  }
}

export async function loadTodayClose(now: number = Date.now()): Promise<TodayClose> {
  const todayStart = kstDayStart(now);
  const lastWeekStart = new Date(todayStart.getTime() - 7 * DAY_MS);
  const lastWeekEnd = new Date(lastWeekStart.getTime() + DAY_MS);

  const today = await safe(() =>
    prisma.order.findMany({
      where: { paymentDate: { gte: todayStart, lt: new Date(todayStart.getTime() + DAY_MS) } },
      select: { paymentDate: true, totalAmount: true, status: true },
    }),
  );
  const lastWeek = await safe(async () => {
    const r = await prisma.order.aggregate({
      where: { paymentDate: { gte: lastWeekStart, lt: lastWeekEnd } },
      _sum: { totalAmount: true },
    });
    return r._sum.totalAmount ?? 0;
  });
  const toShip = await safe(() => prisma.order.count({ where: { status: { in: ['PAID', 'PAYED'] } } }));
  const verdicts = await safe(() => loadDispositionVerdictsCached());
  const rescued = await safe(async () => {
    const rows = await prisma.productEvent.findMany({
      where: { type: { in: SAVED_EVENTS }, createdAt: { gte: todayStart } },
      select: { productId: true },
      distinct: ['productId'],
    });
    return rows.length;
  });
  const marginWarn = await safe(async () => (await loadPriceReview()).counts.warn);

  const live = today ? today.filter((o) => !CANCELLED.includes(o.status)) : null;
  const shipped = live ? live.filter((o) => !NOT_SHIPPED.includes(o.status)).length : null;
  const first = today
    ? today.reduce<Date | null>((m, o) => (o.paymentDate && (!m || o.paymentDate < m) ? o.paymentDate : m), null)
    : null;
  const pending = verdicts && verdicts.length > 0 ? verdicts.filter((v) => v.verdict.action !== 'NONE').length : null;
  const substitute = verdicts && verdicts.length > 0 ? verdicts.filter((v) => v.verdict.action === 'RESOURCE').length : null;

  const tomorrow: TodayClose['tomorrow'] = [];
  const push = (key: TomorrowKey, n: number | null) => {
    if (n != null && n > 0 && tomorrow.length < 3) tomorrow.push({ key, count: n });
  };
  push('toShip', toShip);
  push('substitute', substitute);
  push('marginWarn', marginWarn);

  return {
    date: new Date(todayStart.getTime() + 9 * 3_600_000).toISOString().slice(0, 10),
    salesToday: today ? today.reduce((s, o) => s + (o.totalAmount ?? 0), 0) : null,
    salesSameWeekdayLastWeek: lastWeek,
    ordersToday: today ? today.length : null,
    firstOrderAt: first ? first.toISOString() : null,
    shippedToday: shipped,
    ordersToShipToday: live && shipped != null ? live.length - shipped : null,
    decisionsPending: pending,
    rescuedToday: rescued,
    tomorrow,
  };
}

// Same reuse window as the disposition and ledger caches. The card is read on
// the dashboard poll; orders land by cron, hours apart.
const TODAY_CLOSE_TTL_MS = 5 * 60_000;
let cache: { at: number; value: TodayClose } | null = null;
let inflight: Promise<TodayClose> | null = null;

export async function loadTodayCloseCached(): Promise<TodayClose> {
  if (cache && Date.now() - cache.at < TODAY_CLOSE_TTL_MS) return cache.value;
  if (inflight) return inflight;
  inflight = loadTodayClose()
    .then((value) => {
      const degraded = value.salesToday === null || value.decisionsPending === null;
      if (!degraded) cache = { at: Date.now(), value };
      return value;
    })
    .finally(() => {
      inflight = null;
    });
  return inflight;
}
