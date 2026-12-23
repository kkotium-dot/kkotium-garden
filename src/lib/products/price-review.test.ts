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
const comp = reviewProduct({ id: 'f', ...base, salePrice: 10000, supplierPrice: 6500, wholesaleMin: 5500 })!;
assert.equal(comp.wholesaleMin, 5500);
assert.equal(comp.supplierAboveWholesale, true); // supplier 6500 > wholesale 5500
assert.equal(sug.supplierAboveWholesale, null);
// Ordering: supply-up first, then warn, then lowest margin
const list = buildPriceReview([
  { id: 'c', ...base, salePrice: 10000, supplierPrice: 6500 },
  { id: 'd', ...base, salePrice: 10000, supplierPrice: 8000 },
  { id: 'g', ...base, salePrice: 10000, supplierPrice: 6600, supplyUp: { deltaPct: 8, currentPrice: 6600 } },
]);
assert.deepEqual(list.map((i) => i.id), ['g', 'd', 'c']);
assert.deepEqual(countPriceReview(list), { total: 3, warn: 1, suggest: 2, supplyUp: 1 });
assert.equal(fitPrice(0, shippingObj, S), 0);
// MARGIN-RECALC: only a below-cost product is flagged.
const loss = reviewProduct({ id: 'l', name: 'l', salePrice: 1000, supplierPrice: 2000 });
const thin = reviewProduct({ id: 't', name: 't', salePrice: 3000, supplierPrice: 2500 });
if (loss?.needsRecalc !== true || thin?.needsRecalc !== false) throw new Error('needsRecalc');
console.log('price-review: all checks passed');

// MARGIN-FIX-2: the instant discount comes off before margin/profit; the fit
// price is the list price to set with the discount kept.
const healthyNoDisc = reviewProduct({ id: 'h', ...base, salePrice: 20000, supplierPrice: 12000 });
const disc = reviewProduct({ id: 'h', ...base, salePrice: 20000, supplierPrice: 12000, instant_discount: 4000 })!;
assert.ok(healthyNoDisc === null || healthyNoDisc.marginPct > disc.marginPct);
assert.ok(disc.marginPct < 30);
const fm = productMargin(12000, disc.fitPrice, shippingObj, undefined, 4000);
assert.ok(fm.margin >= 30 && fm.profit >= 1500);
const pctDisc = reviewProduct({ id: 'i', ...base, salePrice: 20000, supplierPrice: 12000, customer_benefit: { discountValue: 20, discountUnit: 'PERCENT' } })!;
const fp = productMargin(12000, pctDisc.fitPrice, shippingObj, undefined, { unit: 'PERCENT', value: 20 });
assert.ok(fp.margin >= 30 && fp.profit >= 1500);
console.log('price-review MARGIN-FIX-2: ok');

// COST-UNKNOWN: a supply price of 0 is never reviewed or shown as a margin.
import { hasCost } from './product-margin';
import { calcHoneyScore } from '../honey-score';
if (reviewProduct({ id: 'z', name: 'z', salePrice: 10000, supplierPrice: 0 }) !== null) throw new Error('cost 0 reviewed');
const z = calcHoneyScore({ salePrice: 10000, supplierPrice: 0 });
if (hasCost(0) || z.costKnown || z.netMarginRate !== 0 || z.warnings.some((w) => w.startsWith('순마진'))) throw new Error('cost 0 margin');
console.log('price-review cost-unknown: ok');
