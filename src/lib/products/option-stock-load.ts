// src/lib/products/option-stock-load.ts
// T (2026-12-12) loader, moved out of /api/products/inventory-badges so the
// dashboard ledger (P4-LEDGER) reads option stock with the exact same rule:
// the newest successful option read in the last 7 days, only when it is for
// the supplier code tracked now (a chain switch resets it).
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { parseStoredOptionStock } from '@/lib/option-stock-sync';
import type { OptionStockSummary } from '@/lib/sources/option-stock';

export interface OptionBadgeStock extends OptionStockSummary {
  checkedAt: string;
}

// Option reads older than this are not shown (the daily cron rotates; a
// stale read could claim a sold-out option that is back).
export const OPTION_STOCK_MAX_AGE_MS = 7 * 86_400_000;

/**
 * Latest valid option read per product. trackedNo maps productId to the
 * supplier code tracked now (the latest snapshot's productNo); a read for any
 * other code is dropped.
 */
export async function loadOptionStockByProduct(
  trackedNo: Map<string, string>,
  now: number = Date.now(),
): Promise<Map<string, OptionBadgeStock>> {
  const out = new Map<string, OptionBadgeStock>();
  const productIds = Array.from(trackedNo.keys());
  if (productIds.length === 0) return out;
  // optionStock is written onto an existing snapshot, usually not the newest one.
  const rows = await prisma.inventorySnapshot.findMany({
    where: {
      productId: { in: productIds },
      polledAt: { gte: new Date(now - OPTION_STOCK_MAX_AGE_MS - 86_400_000) },
      optionStock: { not: Prisma.DbNull },
    },
    orderBy: { polledAt: 'desc' },
    select: { productId: true, productNo: true, optionStock: true },
  });
  const seen = new Set<string>();
  for (const r of rows) {
    if (seen.has(r.productId)) continue;
    const o = parseStoredOptionStock(r.optionStock);
    if (!o || o.error || o.productNo !== r.productNo) continue;
    if (now - Date.parse(o.checkedAt) > OPTION_STOCK_MAX_AGE_MS) continue;
    seen.add(r.productId);
    if (o.productNo !== trackedNo.get(r.productId)) continue;
    const { total, soldOut, soldOutNames, allSoldOut, checkedAt } = o;
    out.set(r.productId, { total, soldOut, soldOutNames, allSoldOut, checkedAt });
  }
  return out;
}
