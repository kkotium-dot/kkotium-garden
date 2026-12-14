// src/lib/garden/garden-signals.server.ts
// P4.4 B-1/B-2 (2026-12-15): values for the garden's special lines. Values
// only; which line shows and its wording stay with the quote picker and the
// owner's approved copy.
//
// Orders follow the KPI rule (metrics-timeseries, #223): an Order row with a
// paymentDate, no status filter. One row = one Naver product order.
// KST calendar: day starts 00:00 KST, week starts Monday 00:00 KST.
// Read only. Never throws: a failed part is null.
import { prisma } from '@/lib/prisma';
import { isOrderMilestone } from './garden-quotes';

const KST_MS = 9 * 3_600_000;
const DAY_MS = 86_400_000;

// Statuses meaning the order left the warehouse or no longer needs shipping.
export const NOT_SHIPPED = ['PENDING', 'PAID', 'CANCEL_REQUESTED'];
export const CANCELLED = ['CANCELLED'];
// Events meaning a backup or substitute supplier kept a product on sale.
export const SAVED_EVENTS = ['SUPPLIER_CHAIN_FALLBACK', 'SUPPLIER_REPLACED'];

export interface GardenSignals {
  /** Paid orders ever (KPI rule). */
  ordersLifetime: number | null;
  /** Paid orders with a payment time today (KST). */
  ordersToday: number | null;
  /** Today crossed an order milestone (first sale, 100th order). */
  milestoneToday: boolean | null;
  /** At least one order arrived today. */
  firstOrderToday: boolean | null;
  /** Today's orders (cancelled left out) all past PAID. null when none today. */
  allShippedToday: boolean | null;
  /** Revenue this week so far vs last week over the same elapsed span. */
  weekRevenue: { thisWeek: number; lastWeekSameSpan: number; ahead: boolean } | null;
  /** Products kept on sale today by a backup or substitute supplier. */
  savedBySubstituteToday: number | null;
}

/** Start of the KST day holding `now`, as a UTC Date. */
export function kstDayStart(now: number): Date {
  return new Date(Math.floor((now + KST_MS) / DAY_MS) * DAY_MS - KST_MS);
}

/** Start of the KST week (Monday) holding `now`, as a UTC Date. */
export function kstWeekStart(now: number): Date {
  const day = kstDayStart(now);
  const weekday = new Date(day.getTime() + KST_MS).getUTCDay(); // 0 = Sunday
  const back = (weekday + 6) % 7;
  return new Date(day.getTime() - back * DAY_MS);
}

async function safe<T>(f: () => Promise<T>): Promise<T | null> {
  try {
    return await f();
  } catch {
    return null;
  }
}

export async function loadGardenSignals(now: number = Date.now()): Promise<GardenSignals> {
  const todayStart = kstDayStart(now);
  const weekStart = kstWeekStart(now);
  const lastWeekStart = new Date(weekStart.getTime() - 7 * DAY_MS);
  const lastWeekSameEnd = new Date(now - 7 * DAY_MS);

  const lifetime = await safe(() => prisma.order.count({ where: { paymentDate: { not: null } } }));
  const today = await safe(() =>
    prisma.order.findMany({ where: { paymentDate: { gte: todayStart } }, select: { status: true } }),
  );
  const week = await safe(() =>
    prisma.order.findMany({
      where: { paymentDate: { gte: lastWeekStart } },
      select: { paymentDate: true, totalAmount: true },
    }),
  );
  const saved = await safe(async () => {
    const rows = await prisma.productEvent.findMany({
      where: { type: { in: SAVED_EVENTS }, createdAt: { gte: todayStart } },
      select: { productId: true },
      distinct: ['productId'],
    });
    return rows.length;
  });

  const ordersToday = today ? today.length : null;
  const live = today ? today.filter((o) => !CANCELLED.includes(o.status)) : null;

  let weekRevenue: GardenSignals['weekRevenue'] = null;
  if (week) {
    let thisWeek = 0;
    let lastWeekSameSpan = 0;
    for (const o of week) {
      if (!o.paymentDate) continue;
      const t = o.paymentDate.getTime();
      if (t >= weekStart.getTime()) thisWeek += o.totalAmount ?? 0;
      else if (t < lastWeekSameEnd.getTime()) lastWeekSameSpan += o.totalAmount ?? 0;
    }
    weekRevenue = { thisWeek, lastWeekSameSpan, ahead: thisWeek > lastWeekSameSpan };
  }

  return {
    ordersLifetime: lifetime,
    ordersToday,
    milestoneToday: lifetime != null && ordersToday != null ? isOrderMilestone(lifetime, ordersToday) : null,
    firstOrderToday: ordersToday != null ? ordersToday > 0 : null,
    allShippedToday: live && live.length > 0 ? live.every((o) => !NOT_SHIPPED.includes(o.status)) : null,
    weekRevenue,
    savedBySubstituteToday: saved,
  };
}
