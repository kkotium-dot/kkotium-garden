// src/lib/products/published-status.ts
// ============================================================================
// X (2026-12-12): one rule for the app status (Product.status) of a published
// product: it follows the store status (naver_status_type).
//   SALE -> ACTIVE · OUTOFSTOCK -> OUT_OF_STOCK · SUSPENSION -> INACTIVE
//   PROHIBITION -> INACTIVE (AA 2026-12-12, D-STATUS-1: 판매금지 is not on sale;
//   the '판매금지' chip still reads naver_status_type)
// Other store states (CLOSE, WAIT, DELETED orphan mark, ...) do not decide an
// app status here: the row is left as it is.
//
// Why: a published listing could keep status DRAFT (12-12: LED 차량용가습기,
// 11431754363) and showed up as "작성중" in 꽃밭 돌보기. Writers used three
// different copies of the mapping (import-naver mapStatus, naver/products/sync
// one-way fix, link-naver copying the shell's status) and the daily import
// only refreshed naver_status_type for restored orphans.
//
// App DB only. Nothing here writes to the store (#409).
// ============================================================================

import { prisma } from '@/lib/prisma';

const APP_STATUS_BY_NAVER: Record<string, string> = {
  SALE: 'ACTIVE',
  OUTOFSTOCK: 'OUT_OF_STOCK',
  SUSPENSION: 'INACTIVE',
  PROHIBITION: 'INACTIVE',
};

/** App status a published product should have for this store status; null = no rule. */
export function appStatusFromNaver(statusType: string | null | undefined): string | null {
  return (statusType && APP_STATUS_BY_NAVER[statusType]) || null;
}

export interface PublishedStatusFix {
  /** Rows whose status was (or, in dryRun, would be) changed. */
  fixed: number;
  /** Up to 20 examples: id, from, to. */
  samples: Array<{ id: string; from: string; to: string }>;
}

/**
 * Bring every published product's status in line with its store status.
 * One updateMany per store status; dryRun only counts.
 */
export async function reconcilePublishedStatus(opts: { dryRun?: boolean } = {}): Promise<PublishedStatusFix> {
  const out: PublishedStatusFix = { fixed: 0, samples: [] };
  for (const [naverStatus, appStatus] of Object.entries(APP_STATUS_BY_NAVER)) {
    const where = { naverProductId: { not: null }, naver_status_type: naverStatus, status: { not: appStatus } };
    const rows = await prisma.product.findMany({ where, select: { id: true, status: true }, take: 20 });
    if (rows.length === 0) continue;
    for (const r of rows) if (out.samples.length < 20) out.samples.push({ id: r.id, from: r.status, to: appStatus });
    if (opts.dryRun) {
      out.fixed += await prisma.product.count({ where });
    } else {
      const res = await prisma.product.updateMany({ where, data: { status: appStatus } });
      out.fixed += res.count;
    }
  }
  return out;
}
