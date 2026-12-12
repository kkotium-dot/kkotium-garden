// src/lib/products/product-margin.ts
// S (2026-12-12): the ONE rule for the stored Product.margin (%), used by
// create (POST /api/products), both edit paths (PUT /api/products,
// PUT /api/products/[id]) and the poller's supplier-price fill.
// = calculateMargin (Naver fee 5.8% + the product's shipping fee), rounded.
// No supplier price (imported listings store 0) -> 0, never an invented margin (A-2, #334).
import { calculateMargin } from '@/lib/utils/format';

export function storedMarginPct(
  supplierPrice: number | null | undefined,
  salePrice: number | null | undefined,
  shippingFee: number | null | undefined,
): number {
  const sp = Number(supplierPrice) || 0;
  const sale = Number(salePrice) || 0;
  if (sp <= 0 || sale <= 0) return 0;
  return Math.round(calculateMargin(sp, sale, Number(shippingFee) || 0).margin);
}
