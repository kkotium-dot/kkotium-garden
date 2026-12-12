// src/lib/products/product-margin.ts
// S (2026-12-12): the ONE rule for the stored Product.margin (%), used by
// create (POST /api/products), both edit paths (PUT /api/products,
// PUT /api/products/[id]) and the poller's supplier-price fill.
// = calculateMargin (Naver fee + the product's shipping fee), rounded.
// AB (2026-12-12): the fee is no longer a fixed 5.8% (that was the 중소3 grade
// with the sales fee's VAT left out). Callers pass the seller-grade rate from
// getStoredMarginFeeRate() (seller-grade.server.ts -> StoreSettings.sellerGrade),
// the same grade the calculator and sourcing screens use. Omitted -> '영세' default.
// No supplier price (imported listings store 0) -> 0, never an invented margin (A-2, #334).
import { calculateMargin } from '@/lib/utils/format';
import { NAVER_DEFAULT_FEE_RATE } from '@/lib/naver-fee-rates-2026';

export function storedMarginPct(
  supplierPrice: number | null | undefined,
  salePrice: number | null | undefined,
  shippingFee: number | null | undefined,
  feeRate: number = NAVER_DEFAULT_FEE_RATE,
): number {
  const sp = Number(supplierPrice) || 0;
  const sale = Number(salePrice) || 0;
  if (sp <= 0 || sale <= 0) return 0;
  return Math.round(calculateMargin(sp, sale, Number(shippingFee) || 0, feeRate).margin);
}
