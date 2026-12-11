// src/lib/products/tidy-suggest-load.ts
// O (2026-12-12): server loader for decideTidy (tidy-suggest.ts). One product
// query + one snapshot query folded in memory (no N+1), same inputs the
// disposition loader uses (countLeadingNegatives / isSourceGoneFromCount).
import { prisma } from '@/lib/prisma';
import { countLeadingNegatives, isSourceGoneFromCount } from './source-gone';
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
  const snapshots = await prisma.inventorySnapshot.findMany({
    where: { productId: { in: ids } },
    orderBy: { polledAt: 'desc' },
    select: { productId: true, qty: true, status: true },
  });
  const counts = countLeadingNegatives(snapshots);
  const latest = new Map<string, string | null>();
  for (const s of snapshots) {
    // Newest usable reading: skip failed lookups ('error'), they say nothing about the item.
    if (!latest.has(s.productId) && s.status !== 'error') latest.set(s.productId, s.status ?? null);
  }
  const rows: TidyRow[] = [];
  for (const p of products) {
    const verdict = decideTidy(
      {
        naverProductId: p.naverProductId,
        naver_status_type: p.naver_status_type,
        updatedAt: p.updatedAt,
        supplier_product_code: p.supplier_product_code,
        sourceGone: isSourceGoneFromCount(counts.get(p.id)),
        latestSupplierStatus: latest.get(p.id) ?? null,
      },
      now,
    );
    if (verdict) rows.push({ productId: p.id, verdict });
  }
  return rows;
}
