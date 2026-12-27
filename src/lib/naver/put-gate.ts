// PUT-GATE (2026-12-27, owner approved): a product whose cost is unknown is
// never written to the store, whatever the confirm flags say. "Unknown" is the
// one rule from product-margin (hasCost) — no second test here.
// Stopping a sale (품절 · 판매중지 · stock 0) is not gated: refusing it would
// keep a product on sale.

import { hasCost } from '@/lib/products/product-margin';
import costUnknown from '@/lib/products/cost-unknown.strings.ko.json';

export const COST_UNKNOWN_STAGE = 'COST_UNKNOWN';

/** Seller-facing reason when a real PUT must be refused, else null. */
export function costPutBlockReason(supplierPrice: number | null | undefined): string | null {
  return hasCost(supplierPrice) ? null : costUnknown.putBlocked;
}
