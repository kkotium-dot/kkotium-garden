// src/lib/products/snapshot-summary.ts
// ============================================================================
// One-row-per-product inventory snapshot summary (server only).
//
// Why: the stock judgments (disposition, source-gone, tidy, low-stock, badges)
// used to read the WHOLE inventory_snapshots history for every product on each
// call and fold it in memory. Those calls run on short polling intervals
// (notifications, dashboard), so the bytes sent out of Supabase grew with the
// history and pushed the org past its free egress quota (2026-12-12 notice).
//
// This loader asks Postgres to fold the history and returns one small row per
// product. The results are exactly what the pure folds in source-gone-pure.ts
// produce on the full history (checked 2026-12-13 against those functions on
// about 230k randomized snapshot rows across 8 seeds: 0 mismatches):
//
//   - latest*            : the newest snapshot (same as the old in-memory dedup)
//   - latestOkStatus     : status of the newest snapshot whose status != 'error'
//   - consecutiveNegatives: countLeadingNegatives() result. On the full history
//       that fold returns 0 as soon as two non-error readings with qty >= 0
//       sit next to each other (it seals), otherwise the number of non-error
//       readings with qty < 0. null when the product has no non-error reading
//       that would have set a count (isSourceGoneFromCount treats it as 0).
//   - outOfStockSince    : oldest polled_at of the leading qty <= 0 run (all
//       statuses), i.e. the input countLeadingOutOfStockDays() turns into days.
//       null when the newest snapshot has qty > 0.
//
// Thresholds and verdict rules stay in source-gone-pure.ts / disposition.ts
// (#62 single authority) — this file only changes how the inputs are fetched.
// ============================================================================

import { prisma } from '@/lib/prisma';

export interface SnapshotSummary {
  productId: string;
  productNo: string;
  qty: number;
  status: string | null;
  minq: number;
  polledAt: Date;
  supplierPrice: number | null;
  latestOkStatus: string | null;
  consecutiveNegatives: number | null;
  outOfStockSince: Date | null;
}

interface SummaryRow {
  product_id: string;
  product_no: string;
  qty: number;
  status: string | null;
  minq: number;
  polled_at: Date;
  supplier_price: number | null;
  latest_ok_status: string | null;
  sealed: boolean | null;
  neg_count: bigint | number | null;
  has_pending_only: boolean | null;
  oos_since: Date | null;
}

/**
 * Load one summary row per product that has at least one snapshot.
 * Products without snapshots are simply absent from the map (same as before,
 * where they produced no entry in the in-memory folds).
 */
export async function loadSnapshotSummaries(productIds: string[]): Promise<Map<string, SnapshotSummary>> {
  const out = new Map<string, SnapshotSummary>();
  if (productIds.length === 0) return out;

  const rows = await prisma.$queryRaw<SummaryRow[]>`
    WITH s AS (
      SELECT product_id, product_no, qty, status, minq, polled_at, supplier_price
      FROM inventory_snapshots
      WHERE product_id = ANY(${productIds}::text[])
    ),
    latest AS (
      SELECT DISTINCT ON (product_id)
        product_id, product_no, qty, status, minq, polled_at, supplier_price
      FROM s
      ORDER BY product_id, polled_at DESC
    ),
    ok AS (
      SELECT product_id, status, qty, polled_at,
        LAG(qty) OVER (PARTITION BY product_id ORDER BY polled_at DESC) AS newer_qty
      FROM s
      WHERE status IS DISTINCT FROM 'error'
    ),
    neg AS (
      SELECT product_id,
        bool_or(qty >= 0 AND newer_qty >= 0) AS sealed,
        count(*) FILTER (WHERE qty < 0) AS neg_count,
        bool_and(qty >= 0) AS has_pending_only
      FROM ok
      GROUP BY product_id
    ),
    latest_ok AS (
      SELECT DISTINCT ON (product_id) product_id, status
      FROM ok
      ORDER BY product_id, polled_at DESC
    ),
    last_pos AS (
      SELECT product_id, max(polled_at) AS at
      FROM s
      WHERE qty > 0
      GROUP BY product_id
    ),
    oos AS (
      SELECT s.product_id, min(s.polled_at) AS since
      FROM s
      LEFT JOIN last_pos lp ON lp.product_id = s.product_id
      WHERE s.qty <= 0 AND (lp.at IS NULL OR s.polled_at > lp.at)
      GROUP BY s.product_id
    )
    SELECT
      l.product_id, l.product_no, l.qty, l.status, l.minq, l.polled_at, l.supplier_price,
      lo.status AS latest_ok_status,
      n.sealed, n.neg_count, n.has_pending_only,
      o.since AS oos_since
    FROM latest l
    LEFT JOIN neg n ON n.product_id = l.product_id
    LEFT JOIN latest_ok lo ON lo.product_id = l.product_id
    LEFT JOIN oos o ON o.product_id = l.product_id
  `;

  for (const r of rows) {
    out.set(r.product_id, {
      productId: r.product_id,
      productNo: r.product_no,
      qty: Number(r.qty),
      status: r.status,
      minq: Number(r.minq),
      polledAt: r.polled_at,
      supplierPrice: r.supplier_price === null ? null : Number(r.supplier_price),
      latestOkStatus: r.latest_ok_status ?? null,
      consecutiveNegatives: toConsecutiveNegatives(r),
      outOfStockSince: r.oos_since ?? null,
    });
  }
  return out;
}

/**
 * Mirror of the countLeadingNegatives() map entry:
 * - no non-error reading at all            -> null (no entry)
 * - sealed (two adjacent non-error qty>=0)  -> 0
 * - only qty>=0 readings, never sealed      -> null (a lone pending spike never sets a count)
 * - otherwise                               -> number of non-error qty<0 readings
 */
function toConsecutiveNegatives(r: SummaryRow): number | null {
  if (r.sealed === null || r.sealed === undefined) return null;
  if (r.sealed) return 0;
  if (r.has_pending_only) return null;
  return Number(r.neg_count ?? 0);
}
