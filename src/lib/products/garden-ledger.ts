// src/lib/products/garden-ledger.ts
// P4-LEDGER (2026-12-14, operator answer A): the six status-line counts under
// Today's Garden. Counts only; every verdict comes from an existing rule:
//   supplierOut    RESOURCE with reason 'gone'          (disposition.ts resourceReasonOf)
//   saleEnded      RESOURCE with reason 'ended'         (same)
//   closedSource   RESOURCE with reason 'closedSource'  (same, K)
//   optionPartial  no other disposition, published, some options sold out
//                  (the out-of-stock queue's OPTION_PARTIAL group rule, T)
//   backupSupplier published, and the tracked code is a backup in the
//                  seller-code chain (badge rule chainRankOf > 1, J; published
//                  only like every work queue, P4.4)
//   tidySuggest    unpublished-tidy verdicts with suggest = true (tidy-suggest.ts, O)
// Read only. Best effort: a failed part reports null, never throws.
import { prisma } from '@/lib/prisma';
import { loadDispositionVerdictsCached } from './disposition-load';
import { loadSnapshotSummaries } from './snapshot-summary';
import { loadOptionStockByProduct } from './option-stock-load';
import { loadTidyVerdicts } from './tidy-suggest-load';
import { chainRankOf } from './supplier-chain';
import { deriveLifecycleState } from './lifecycle';
import { isQueueEligible } from './surfaceRules';
import { hasPartialOptionSoldOut } from '@/lib/sources/option-stock';

export interface GardenLedgerCounts {
  supplierOut: number | null;
  saleEnded: number | null;
  closedSource: number | null;
  optionPartial: number | null;
  backupSupplier: number | null;
  tidySuggest: number | null;
}

async function safe<T>(f: () => Promise<T>): Promise<T | null> {
  try {
    return await f();
  } catch {
    return null;
  }
}

export async function loadGardenLedgerCounts(): Promise<GardenLedgerCounts> {
  const verdicts = await safe(() => loadDispositionVerdictsCached());
  const byReason = (r: 'gone' | 'ended' | 'closedSource'): number | null =>
    verdicts && verdicts.length > 0 ? verdicts.filter((v) => v.resourceReason === r).length : null;

  const stock = await safe(async () => {
    const products = await prisma.product.findMany({
      where: { supplier_product_code: { not: null } },
      select: { id: true, naverProductId: true, status: true, supplier_code_chain: true, supplier_platform_code: true, supplier_product_code: true },
    });
    const summaries = await loadSnapshotSummaries(products.map((p) => p.id));
    const trackedNo = new Map<string, string>();
    summaries.forEach((s, id) => trackedNo.set(id, s.productNo));
    const options = await loadOptionStockByProduct(trackedNo);
    const actionById = new Map((verdicts ?? []).map((v) => [v.productId, v.verdict.action]));

    let optionPartial = 0;
    let backupSupplier = 0;
    for (const p of products) {
      if (!summaries.has(p.id)) continue; // badges exist only for polled products
      if (p.naverProductId && (chainRankOf(p.supplier_code_chain, p.supplier_platform_code, p.supplier_product_code) ?? 1) > 1) backupSupplier++;
      if (
        verdicts &&
        (actionById.get(p.id) ?? 'NONE') === 'NONE' &&
        hasPartialOptionSoldOut(options.get(p.id)) &&
        isQueueEligible(deriveLifecycleState({ naverProductId: p.naverProductId, status: p.status }))
      ) optionPartial++;
    }
    return { optionPartial: verdicts ? optionPartial : null, backupSupplier };
  });

  const tidy = await safe(() => loadTidyVerdicts());

  return {
    supplierOut: byReason('gone'),
    saleEnded: byReason('ended'),
    closedSource: byReason('closedSource'),
    optionPartial: stock?.optionPartial ?? null,
    backupSupplier: stock?.backupSupplier ?? null,
    tidySuggest: tidy ? tidy.filter((t) => t.verdict.suggest).length : null,
  };
}

// Same 5-minute reuse as the disposition cache: the dashboard stats poll and
// these counts move only when a stock poll or option read lands (cron).
const LEDGER_CACHE_TTL_MS = 5 * 60_000;
let ledgerCache: { at: number; counts: GardenLedgerCounts } | null = null;
let ledgerInflight: Promise<GardenLedgerCounts> | null = null;

export async function loadGardenLedgerCountsCached(): Promise<GardenLedgerCounts> {
  if (ledgerCache && Date.now() - ledgerCache.at < LEDGER_CACHE_TTL_MS) return ledgerCache.counts;
  if (ledgerInflight) return ledgerInflight;
  ledgerInflight = loadGardenLedgerCounts()
    .then((counts) => {
      // A null part means a degraded load: do not pin it.
      if (Object.values(counts).every((n) => n !== null)) ledgerCache = { at: Date.now(), counts };
      return counts;
    })
    .finally(() => {
      ledgerInflight = null;
    });
  return ledgerInflight;
}
