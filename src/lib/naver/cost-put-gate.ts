// Server gate for product PUTs: a product with unknown cost (supply price 0) is
// never written to Naver, except to stop selling it. The unknown-cost test itself
// is hasCost() — the single rule; do not add another one here.
import { hasCost } from '@/lib/products/product-margin';
import costUnknown from '@/lib/products/cost-unknown.strings.ko.json';

/**
 * The reason a real PUT must be refused, or null when it may go ahead.
 * @param stopsSelling true for 품절 / 판매중지 / stock 0 — always allowed, so a
 *   sold-out listing can be closed even before its cost is entered.
 */
export function costPutBlock(
  supplierPrice: number | null | undefined,
  stopsSelling = false,
): string | null {
  return stopsSelling || hasCost(supplierPrice) ? null : costUnknown.putBlocked;
}
