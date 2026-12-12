// Run: `npx tsx src/lib/products/price-review.test.ts`.
import assert from 'node:assert/strict';
import { reviewProduct, buildPriceReview, fitPrice, countPriceReview, DEFAULT_PRICE_REVIEW_SETTINGS as S } from './price-review';
import { productMargin } from './product-margin';

const ship = { shipping_fee_type: 'paid', shippingFee: 3000, supplierShippingFee: 3000 };
const base = { name: 'x', ...ship };

// Healthy: 20000 sale, 10000 cost -> 44.8%, profit 8952 -> no review
assert.equal(reviewProduct({ id: 'a', ...base, salePrice: 20000, supplierPrice: 10000 }), null);
// High % but tiny profit: 770 sale, 300 cost -> 49%, profit ~374 -> warn (minProfit)
const tiny = reviewProduct({ id: 'b', ...base, salePrice: 770, supplierPrice: 300 })!;
assert.equal(tiny.level, 'warn');
assert.deepEqual(tiny.reasons, ['minProfit']);
// Fit price meets both: margin >= 30 and profit >= 1500
const shippingObj = { shippingFeeType: 'paid', shippingFee: 3000, supplierShippingFee: 3000 };
const m = productMargin(300, tiny.fitPrice, shippingObj);
assert.ok(m.margin >= 30 && m.profit >= 1500);
const m2 = productMargin(300, tiny.fitPrice - 100, shippingObj);
assert.ok(m2.margin < 30 || m2.profit < 1500);
assert.equal(tiny.fitPrice % 100, 0);
// Suggest: margin between 15 and 30, profit >= 1500: 10000 sale, 6500 cost
const sug = reviewProduct({ id: 'c', ...base, salePrice: 10000, supplierPrice: 6500 })!;
assert.equal(sug.level, 'suggest');
assert.deepEqual(sug.reasons, ['marginTarget']);
// Warn by margin floor: 10000 sale, 8000 cost
assert.equal(reviewProduct({ id: 'd', ...base, salePrice: 10000, supplierPrice: 8000 })!.reasons[0], 'marginFloor');
// No supplier price -> skipped
assert.equal(reviewProduct({ id: 'e', ...base, salePrice: 10000, supplierPrice: 0 }), null);
// Competitor flag
const comp = reviewProduct({ id: 'f', ...base, salePrice: 10000, supplierPrice: 6500, competitorMin: 9000 })!;
assert.equal(comp.fitAboveCompetitor, comp.fitPrice > 9000);
assert.equal(sug.fitAboveCompetitor, null);
// Ordering: supply-up first, then warn, then lowest margin
const list = buildPriceReview([
  { id: 'c', ...base, salePrice: 10000, supplierPrice: 6500 },
  { id: 'd', ...base, salePrice: 10000, supplierPrice: 8000 },
  { id: 'g', ...base, salePrice: 10000, supplierPrice: 6600, supplyUp: { deltaPct: 8, currentPrice: 6600 } },
]);
assert.deepEqual(list.map((i) => i.id), ['g', 'd', 'c']);
assert.deepEqual(countPriceReview(list), { total: 3, warn: 1, suggest: 2, supplyUp: 1 });
assert.equal(fitPrice(0, shippingObj, S), 0);
console.log('price-review: all checks passed');
