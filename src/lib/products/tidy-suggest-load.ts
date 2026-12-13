// src/lib/products/tidy-suggest-load.ts
// O (2026-12-12): server loader for decideTidy (tidy-suggest.ts). One product
// query + one snapshot query folded in memory (no N+1), same inputs the
// disposition loader uses (countLeadingNegatives / isSourceGoneFromCount).
import { prisma } from '@/lib/prisma';
import { isSourceGoneFromCount } from './source-gone';
import { loadSnapshotSummaries } from './snapshot-summary';
import { decideTidy, type TidyVerdict } from './tidy-suggest';

export interface TidyRow {
  productId: string;
  verdict: TidyVerdict;
}

export async function loadTidyVerdicts(now: number = Date.now()): Promise<TidyRow[]> {
  const products = await prisma.product.findMany({
    where: { OR: [{ naverProductId: null }, { naver_status_type: 'DELETED' }] },
    select: { id: true, naverProductId: true, naver_status_type: true, updatedAt: true, supplier_product_code: true },
  });
  if (products.length === 0) return [];
  const ids = products.map((p) => p.id);
  // Egress fix (2026-12-13): one summary row per product (snapshot-summary.ts)
  // instead of the full history. latestOkStatus = newest non-'error' reading.
  const summaries = await loadSnapshotSummaries(ids);
  const rows: TidyRow[] = [];
  for (const p of products) {
    const verdict = decideTidy(
      {
        naverProductId: p.naverProductId,
        naver_status_type: p.naver_status_type,
        updatedAt: p.updatedAt,
        supplier_product_code: p.supplier_product_code,
        sourceGone: isSourceGoneFromCount(summaries.get(p.id)?.consecutiveNegatives),
        latestSupplierStatus: summaries.get(p.id)?.latestOkStatus ?? null,
      },
      now,
    );
    if (verdict) rows.push({ productId: p.id, verdict });
  }
  return rows;
}
