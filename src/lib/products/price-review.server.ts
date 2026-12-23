// src/lib/products/price-review.server.ts
// PRICE-REVIEW (2026-12-13) — server loader for '가격 다시 보기' (app DB reads
// only; no store call, no price write). Targets: published products
// (naverProductId set) that are not deleted/out of the catalogue, with both
// prices. Import only from server code (pulls in prisma).
import { prisma } from '@/lib/prisma';
import { getStoredMarginRates } from '@/lib/seller-grade.server';
import {
  buildPriceReview, countPriceReview, DEFAULT_PRICE_REVIEW_SETTINGS,
  type PriceReviewInput, type PriceReviewItem, type PriceReviewSettings,
} from '@/lib/products/price-review';

const num = (v: unknown, d: number) => {
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : d;
};

/**
 * Thresholds from StoreSettings. Before the migration
 * (20261213090000_price_review_settings.sql) the columns do not exist: the
 * select throws and the defaults (15 / 30 / 1,500) are used.
 */
export async function getPriceReviewSettings(): Promise<PriceReviewSettings> {
  try {
    const s = await (prisma as any).storeSettings.findUnique({
      where: { id: 'default' },
      select: { marginFloorPct: true, marginTargetPct: true, minProfitPerOrder: true },
    });
    if (!s) return DEFAULT_PRICE_REVIEW_SETTINGS;
    return {
      marginFloorPct: num(s.marginFloorPct, DEFAULT_PRICE_REVIEW_SETTINGS.marginFloorPct),
      marginTargetPct: num(s.marginTargetPct, DEFAULT_PRICE_REVIEW_SETTINGS.marginTargetPct),
      minProfitPerOrder: num(s.minProfitPerOrder, DEFAULT_PRICE_REVIEW_SETTINGS.minProfitPerOrder),
    };
  } catch {
    return DEFAULT_PRICE_REVIEW_SETTINGS;
  }
}

const EXCLUDED_STATUSES = ['DELETED', 'DISCONTINUED'];

export async function loadPriceReview(): Promise<{
  settings: PriceReviewSettings;
  items: PriceReviewItem[];
  counts: ReturnType<typeof countPriceReview> & { unknownCost: number };
  /** Published listings left out because the supply price is unknown. */
  unknownCost: Array<{ id: string; name: string; mainImage: string | null; salePrice: number }>;
}> {
  const [settings, rates] = await Promise.all([getPriceReviewSettings(), getStoredMarginRates()]);
  const products = await prisma.product.findMany({
    where: {
      naverProductId: { not: null },
      status: { notIn: EXCLUDED_STATUSES },
      supplierPrice: { gt: 0 },
      salePrice: { gt: 0 },
    },
    select: {
      id: true, name: true, salePrice: true, supplierPrice: true, mainImage: true,
      shippingFee: true, shipping_fee_type: true, supplierShippingFee: true, freeShippingThreshold: true,
      instant_discount: true, customer_benefit: true, // MARGIN-FIX-2
    },
  });
  const ids = products.map((p) => p.id);

  // Latest competitor snapshot per product: its lowest WHOLESALE price (COMP-1).
  const wholesaleMin = new Map<string, number>();
  // Open supply-price-up alerts (latest per product).
  const supplyUp = new Map<string, { deltaPct: number; currentPrice: number }>();
  if (ids.length > 0) {
    const snaps = await prisma.competitorSnapshot.findMany({
      where: { productId: { in: ids }, minPrice: { not: null } },
      orderBy: { polledAt: 'desc' },
      select: { productId: true, minPrice: true },
    });
    for (const s of snaps) {
      if (!wholesaleMin.has(s.productId) && typeof s.minPrice === 'number') wholesaleMin.set(s.productId, s.minPrice);
    }
    const alerts = await prisma.priceMovementAlert.findMany({
      where: { productId: { in: ids }, direction: 'up', resolvedAt: null },
      orderBy: { triggeredAt: 'desc' },
      select: { productId: true, deltaPct: true, currentPrice: true },
    });
    for (const a of alerts) {
      if (!supplyUp.has(a.productId)) supplyUp.set(a.productId, { deltaPct: a.deltaPct, currentPrice: a.currentPrice });
    }
  }

  const inputs: PriceReviewInput[] = products.map((p) => ({
    ...p,
    wholesaleMin: wholesaleMin.get(p.id) ?? null,
    supplyUp: supplyUp.get(p.id) ?? null,
  }));
  const items = buildPriceReview(inputs, settings, rates);
  const unknownCost = await prisma.product.findMany({
    where: { naverProductId: { not: null }, status: { notIn: EXCLUDED_STATUSES }, supplierPrice: { lte: 0 } },
    select: { id: true, name: true, mainImage: true, salePrice: true },
    orderBy: { name: 'asc' },
  });
  return { settings, items, counts: { ...countPriceReview(items), unknownCost: unknownCost.length }, unknownCost };
}
