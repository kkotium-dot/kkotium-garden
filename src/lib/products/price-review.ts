// src/lib/products/price-review.ts
// ============================================================================
// PRICE-REVIEW (2026-12-13) — '가격 다시 보기'. Collects published products
// whose margin is under the target and proposes a fit price, so the operator
// stops re-doing the same arithmetic. Read only: it NEVER changes a store price
// (#409) and makes no external call — the button only opens the seed editor.
//
// Hybrid thresholds (대표 확정 12-12, StoreSettings, defaults 15 / 30 / 1,500):
//   warn (red)     margin < marginFloorPct  OR  profit per order < minProfitPerOrder
//   suggest (pink) margin < marginTargetPct
//   fit price      lowest price (100원 up) meeting marginTargetPct AND minProfitPerOrder
// Margin/profit come from the single rule (product-margin.ts productMargin —
// seller-grade fee + net shipping by who pays it, on the price after the
// instant discount — MARGIN-FIX-2). The fit price is the list price to set with
// the current discount kept (a percent discount scales with it).
// Order: supply-price-up signal (open PriceMovementAlert 'up') first, then
// warn before suggest, then lowest margin.
// ============================================================================
import {
  productMargin, priceForTargetMargin, productShipping, productDiscount,
  type MarginRates, type MarginShipping, type InstantDiscount,
} from '@/lib/products/product-margin';

export interface PriceReviewSettings {
  marginFloorPct: number;
  marginTargetPct: number;
  minProfitPerOrder: number;
}

export const DEFAULT_PRICE_REVIEW_SETTINGS: PriceReviewSettings = {
  marginFloorPct: 15,
  marginTargetPct: 30,
  minProfitPerOrder: 1500,
};

export type PriceReviewLevel = 'warn' | 'suggest';

export interface PriceReviewInput {
  id: string;
  name: string;
  salePrice: number;
  supplierPrice: number;
  shipping_fee_type?: string | null;
  shippingFee?: number | null;
  supplierShippingFee?: number | null;
  /** MARGIN-FIX-2: Product.instant_discount (won) and the benefit blob. */
  instant_discount?: unknown;
  customer_benefit?: unknown;
  mainImage?: string | null;
  /**
   * COMP-1(a): lowest WHOLESALE price (domeggook supply market, first page of a
   * name-token search) from the latest competitor snapshot. Not a retail price
   * and possibly a different product: reference only, compared with supplierPrice.
   */
  wholesaleMin?: number | null;
  /** Open supply-price-up alert (PriceMovementAlert direction 'up', unresolved). */
  supplyUp?: { deltaPct: number; currentPrice: number } | null;
}

export interface PriceReviewItem {
  id: string;
  name: string;
  mainImage: string | null;
  salePrice: number;
  supplierPrice: number;
  level: PriceReviewLevel;
  /** MARGIN-RECALC: selling below cost (margin < 0). */
  needsRecalc: boolean;
  /** Why: margin under floor / profit under minimum / margin under target. */
  reasons: Array<'marginFloor' | 'minProfit' | 'marginTarget'>;
  marginPct: number;   // 1 decimal
  profit: number;      // won, rounded
  fitPrice: number;    // 0 = unreachable
  fitMarginPct: number;
  fitProfit: number;
  wholesaleMin: number | null;
  /** Our supplierPrice above the wholesale minimum. null = no snapshot data. */
  supplierAboveWholesale: boolean | null;
  supplyUp: { deltaPct: number; currentPrice: number } | null;
}

const round1 = (n: number) => Math.round(n * 10) / 10;

/**
 * Lowest sale price (100원 steps) that meets the target margin AND the minimum
 * profit per order under the single rule. 0 when unreachable / no supplier price.
 */
export function fitPrice(
  supplierPrice: number,
  shipping: MarginShipping,
  s: PriceReviewSettings,
  rates?: MarginRates,
  discount?: InstantDiscount,
): number {
  const byMargin = priceForTargetMargin(supplierPrice, shipping, s.marginTargetPct, rates, discount);
  if (byMargin <= 0) return 0;
  let price = byMargin;
  // Profit grows with price (1 - fee > 0), so stepping up terminates; the cap
  // guards against pathological inputs.
  for (let i = 0; i < 100000 && productMargin(supplierPrice, price, shipping, rates, discount).profit < s.minProfitPerOrder; i++) {
    price += 100;
  }
  return price;
}

/** Review one product. null = no review needed (or not computable). */
export function reviewProduct(
  p: PriceReviewInput,
  s: PriceReviewSettings = DEFAULT_PRICE_REVIEW_SETTINGS,
  rates?: MarginRates,
): PriceReviewItem | null {
  if (!(p.supplierPrice > 0) || !(p.salePrice > 0)) return null;
  const shipping = productShipping(p);
  const discount = productDiscount(p);
  const now = productMargin(p.supplierPrice, p.salePrice, shipping, rates, discount);
  const reasons: PriceReviewItem['reasons'] = [];
  if (now.margin < s.marginFloorPct) reasons.push('marginFloor');
  if (now.profit < s.minProfitPerOrder) reasons.push('minProfit');
  const warn = reasons.length > 0;
  if (!warn && now.margin < s.marginTargetPct) reasons.push('marginTarget');
  if (reasons.length === 0) return null;

  const fit = fitPrice(p.supplierPrice, shipping, s, rates, discount);
  const fitM = fit > 0 ? productMargin(p.supplierPrice, fit, shipping, rates, discount) : null;
  const wholesaleMin = typeof p.wholesaleMin === 'number' && p.wholesaleMin > 0 ? p.wholesaleMin : null;
  return {
    id: p.id,
    name: p.name,
    mainImage: p.mainImage ?? null,
    salePrice: p.salePrice,
    supplierPrice: p.supplierPrice,
    level: warn ? 'warn' : 'suggest',
    needsRecalc: now.margin < 0,
    reasons,
    marginPct: round1(now.margin),
    profit: Math.round(now.profit),
    fitPrice: fit,
    fitMarginPct: fitM ? round1(fitM.margin) : 0,
    fitProfit: fitM ? Math.round(fitM.profit) : 0,
    wholesaleMin,
    supplierAboveWholesale: wholesaleMin == null ? null : p.supplierPrice > wholesaleMin,
    supplyUp: p.supplyUp ?? null,
  };
}

/** Review a list and sort: supply-up first, warn before suggest, lowest margin. */
export function buildPriceReview(
  products: PriceReviewInput[],
  s: PriceReviewSettings = DEFAULT_PRICE_REVIEW_SETTINGS,
  rates?: MarginRates,
): PriceReviewItem[] {
  const items: PriceReviewItem[] = [];
  for (const p of products) {
    const r = reviewProduct(p, s, rates);
    if (r) items.push(r);
  }
  return items.sort((a, b) =>
    Number(!!b.supplyUp) - Number(!!a.supplyUp)
    || Number(b.level === 'warn') - Number(a.level === 'warn')
    || a.marginPct - b.marginPct
    || a.name.localeCompare(b.name));
}

export function countPriceReview(items: PriceReviewItem[]): { total: number; warn: number; suggest: number; supplyUp: number } {
  return {
    total: items.length,
    warn: items.filter((i) => i.level === 'warn').length,
    suggest: items.filter((i) => i.level === 'suggest').length,
    supplyUp: items.filter((i) => i.supplyUp).length,
  };
}
