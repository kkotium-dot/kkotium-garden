// src/lib/shipping/shipping-drift.server.ts
// PAR-1 (2026-12-13): daily shipping drift check (cron/daily step S).
// - recipe <-> DB: every published product with a linked recipe (DB only).
// - store <-> DB: a rotating slice of published products read with GET
//   origin-products inside a time budget (2 RPS queue), so the whole catalog is
//   covered every few days without blowing the cron's maxDuration.
// Read only toward the store; the only write is the summary JSON on
// StoreSettings.shipping_drift. No automatic fix (#409): the operator runs
// scripts/sync-shipping-from-store.ts.
import { prisma } from '@/lib/prisma';
import { getProduct } from '@/lib/naver/api-client';
import { planShippingSync, readStoreDelivery, recipeMismatch, type ShippingDriftSummary } from './shipping-drift';

const SLICE = 40;

export async function runShippingDriftCheck(budgetMs: number): Promise<ShippingDriftSummary> {
  const started = Date.now();
  const products = await prisma.product.findMany({
    where: { naverProductId: { not: null } },
    orderBy: { id: 'asc' },
    select: {
      id: true, naverProductId: true, shipping_fee_type: true, shippingFee: true, freeShippingThreshold: true,
      shipping_templates: { select: { shippingType: true, shippingFee: true, freeThreshold: true } },
    },
  });
  const recipeDb = products.filter((p) => recipeMismatch(p.shipping_fee_type, p.shipping_templates)).length;

  const settings = await prisma.storeSettings.findUnique({ where: { id: 'default' }, select: { shippingDrift: true } });
  const prev = (settings?.shippingDrift ?? {}) as Partial<ShippingDriftSummary>;
  const offset = products.length ? ((prev.store?.offset ?? 0) % products.length) : 0;

  let checked = 0;
  let failed = 0;
  const mismatchIds: string[] = [];
  for (let i = 0; i < Math.min(SLICE, products.length); i++) {
    if (Date.now() - started > budgetMs) break;
    const p = products[(offset + i) % products.length];
    try {
      const store = readStoreDelivery(await getProduct(p.naverProductId!));
      if (!store) { failed++; continue; }
      checked++;
      if (Object.keys(planShippingSync(p, store)).length) mismatchIds.push(p.id);
    } catch {
      failed++;
    }
  }

  // Keep earlier store findings for products outside today's slice, so the
  // badge reflects the latest known state of the whole catalog.
  const slice = new Set(Array.from({ length: checked + failed }, (_, i) => products[(offset + i) % products.length]?.id));
  const carried = (prev.store?.productIds ?? []).filter((id) => !slice.has(id) && products.some((p) => p.id === id));
  const productIds = Array.from(new Set([...carried, ...mismatchIds]));

  const summary: ShippingDriftSummary = {
    checkedAt: new Date().toISOString(),
    published: products.length,
    recipeDb,
    store: { checked, mismatch: productIds.length, failed, productIds: productIds.slice(0, 200), offset: products.length ? (offset + checked + failed) % products.length : 0 },
  };
  await prisma.storeSettings.upsert({
    where: { id: 'default' },
    create: { id: 'default', shippingDrift: summary as object },
    update: { shippingDrift: summary as object },
  });
  return summary;
}
