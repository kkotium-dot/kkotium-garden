// Run: `npx tsx src/lib/products/product-margin.test.ts`.
import assert from 'node:assert/strict';
import {
  storedMarginPct, sellerShippingCost, shippingCostLabel, normalizeShippingFeeType,
  priceForTargetMargin, productMargin, shippingFeeTypeFormLabel,
  discountWon, netSalePrice, productDiscount, sourcingShipping, shippingScenarioMargins,
} from './product-margin';
import {
  getFeeRateByGrade, getMarginRatesByGrade, getOrderMgmtFeeRateByGrade,
  NAVER_DEFAULT_FEE_RATE, NAVER_SALES_FEE_NORMAL,
} from '@/lib/naver-fee-rates-2026';

// AB: sales fee 2.73% x1.1 (VAT) = 3.003%; default grade '영세' = 1.947% + 3.003% = 4.95%
assert.ok(Math.abs(NAVER_SALES_FEE_NORMAL - 0.03003) < 1e-9);
assert.ok(Math.abs(NAVER_DEFAULT_FEE_RATE - 0.0495) < 1e-9);
assert.ok(Math.abs(getFeeRateByGrade('중소3') - 0.06006) < 1e-9);
assert.equal(getFeeRateByGrade('없는등급'), NAVER_DEFAULT_FEE_RATE);
assert.equal(getOrderMgmtFeeRateByGrade('중소3'), 0.03003);
assert.equal(getOrderMgmtFeeRateByGrade(), 0.01947);

const SELLER = { shippingFeeType: 'free', shippingFee: 3000, supplierShippingFee: 3000 };
const BUYER = { shippingFeeType: 'paid', shippingFee: 3000, supplierShippingFee: 3000 };

// Type spellings
assert.equal(normalizeShippingFeeType('paid'), 'paid');
assert.equal(normalizeShippingFeeType('유료'), 'paid');
assert.equal(normalizeShippingFeeType('FREE'), 'free');
assert.equal(normalizeShippingFeeType('무료'), 'free');
assert.equal(normalizeShippingFeeType('조건부 무료'), 'conditional');
assert.equal(normalizeShippingFeeType('CONDITIONAL_FREE'), 'conditional');
assert.equal(normalizeShippingFeeType(''), null);
// Stored type -> 씨앗심기 form value (edit hydrate)
assert.equal(shippingFeeTypeFormLabel('paid'), '유료');
assert.equal(shippingFeeTypeFormLabel('free'), '무료');
assert.equal(shippingFeeTypeFormLabel('CONDITIONAL_FREE'), '조건부 무료');
assert.equal(shippingFeeTypeFormLabel(null), null);
assert.equal(shippingFeeTypeFormLabel('뭔가'), null);
// Form value round-trips through the label: '(단건 기준)' only for 조건부 무료
assert.equal(shippingCostLabel(sellerShippingCost({ shippingFeeType: shippingFeeTypeFormLabel('paid'), shippingFee: 3000 })), '배송비: 구매자 부담 · 순 −58원');

// Seller pays ('free'): full supplier shipping, as before.
// 20000 sale, 10000 cost, 3000 ship: fee 990 -> profit 6010 -> 30.05% -> 30
assert.equal(storedMarginPct(10000, 20000, SELLER), 30);
// Buyer pays ('paid'): net = 3000 - 3000 + round(3000 x 1.947%) = 58
const c = sellerShippingCost(BUYER);
assert.equal(c.net, 58);
assert.equal(c.payer, 'buyer');
assert.equal(shippingCostLabel(c), '배송비: 구매자 부담 · 순 −58원');
// 20000 - 10000 - 58 - 990 = 8952 -> 44.76% -> 45
assert.equal(storedMarginPct(10000, 20000, BUYER), 45);
// Supplier charges more than the buyer pays: 3500 - 3000 + 58 = 558
assert.equal(sellerShippingCost({ shippingFeeType: 'paid', shippingFee: 3000, supplierShippingFee: 3500 }).net, 558);
// Conditional free = single order, buyer pays, flagged
const cond = sellerShippingCost({ shippingFeeType: '조건부 무료', shippingFee: 3000, supplierShippingFee: 3000 });
assert.equal(cond.net, 58);
assert.equal(cond.singleOrderBasis, true);
assert.equal(shippingCostLabel(cond), '배송비: 구매자 부담(단건 기준) · 순 −58원');
// Unknown type -> seller pays (conservative)
assert.equal(sellerShippingCost({ shippingFee: 3000 }).net, 3000);
// Cheap item that showed -334% under the old rule: 3000 sale, 2000 cost
assert.ok(productMargin(2000, 3000, SELLER).margin < -60);
assert.equal(storedMarginPct(2000, 3000, BUYER), 26); // 3000-2000-58-148.5 = 793.5 -> 26.45%

// Missing prices -> 0
assert.equal(storedMarginPct(0, 20000, BUYER), 0);
assert.equal(storedMarginPct(10000, 0, BUYER), 0);
// Grade rates: 중소3 seller pays -> 29
assert.equal(storedMarginPct(10000, 20000, SELLER, getMarginRatesByGrade('중소3')), 29);

// Price for a target margin: lowest 100원 step that reaches it
const p30 = priceForTargetMargin(10000, BUYER, 30);
assert.ok(productMargin(10000, p30, BUYER).margin >= 30);
assert.ok(productMargin(10000, p30 - 100, BUYER).margin < 30);
assert.equal(p30 % 100, 0);
assert.equal(priceForTargetMargin(0, BUYER, 30), 0);
assert.equal(priceForTargetMargin(10000, BUYER, 96), 0); // unreachable

// MARGIN-FIX-2: the instant discount comes off the sale price before fee and margin.
assert.equal(discountWon(20000, 2000), 2000);
assert.equal(discountWon(20000, { unit: 'PERCENT', value: 10 }), 2000);
assert.equal(discountWon(20000, { unit: 'WON', value: 25000 }), 20000);
assert.equal(netSalePrice(20000, 2000), 18000);
assert.equal(netSalePrice(20000, null), 20000);
// 18000 net: fee 891, ship 58 -> 18000-10000-58-891 = 7051 -> 39.17% -> 39 (list price would say 45)
assert.equal(storedMarginPct(10000, 20000, BUYER, undefined, 2000), 39);
assert.equal(storedMarginPct(10000, 20000, BUYER, undefined, { unit: 'PERCENT', value: 10 }), 39);
assert.equal(productMargin(10000, 20000, BUYER, undefined, 2000).netSale, 18000);
assert.equal(storedMarginPct(10000, 20000, BUYER, undefined, 20000), 0); // discount eats the price
// Stored row: benefit blob wins (percent follows the price), else the won column
assert.deepEqual(productDiscount({ instant_discount: 2000, customer_benefit: { discountValue: 10, discountUnit: 'PERCENT' } }), { unit: 'PERCENT', value: 10 });
assert.equal(productDiscount({ instant_discount: '1500.00', customer_benefit: { discountValue: null } }), 1500);
assert.equal(productDiscount({}), 0);
// Fit price clears the target after the discount: fixed won and percent
const fWon = priceForTargetMargin(10000, BUYER, 30, undefined, 2000);
assert.ok(productMargin(10000, fWon, BUYER, undefined, 2000).margin >= 30);
assert.ok(productMargin(10000, fWon - 100, BUYER, undefined, 2000).margin < 30);
assert.equal(fWon, p30 + 2000);
const pct = { unit: 'PERCENT' as const, value: 10 };
const fPct = priceForTargetMargin(10000, BUYER, 30, undefined, pct);
assert.ok(productMargin(10000, fPct, BUYER, undefined, pct).margin >= 30);
assert.ok(productMargin(10000, fPct - 100, BUYER, undefined, pct).margin < 30);

// PAR-2: conditional free shipping decided by the price after the discount.
{
  const C = { shippingFeeType: 'conditional', shippingFee: 3000, supplierShippingFee: 3000, freeThreshold: 30000 };
  // MARGIN-LISTPRICE: list 29,900 (< 30,000): buyer pays, single-order basis
  const lo = productMargin(10000, 29900, C);
  assert.equal(lo.shipping.payer, 'buyer');
  assert.equal(lo.shipping.net, 58);
  // List 31,000 with a 2,000 discount (buyer pays 29,000): the store still ships free.
  const hi = productMargin(10000, 31000, C, undefined, 2000);
  assert.equal(hi.netSale, 29000);
  assert.equal(hi.shipping.payer, 'seller');
  assert.equal(hi.shipping.thresholdMet, true);
  assert.equal(hi.shipping.net, 3000);
  assert.equal(shippingCostLabel(hi.shipping), '배송비: 판매자 부담(정가 합계 기준 무료) · 순 −3,000원');
  // Exactly at the threshold counts as free.
  assert.equal(productMargin(10000, 30000, C, undefined, 5000).shipping.thresholdMet, true);
  // Fit price search crosses the threshold correctly and stays minimal.
  const fit = priceForTargetMargin(20000, C, 30);
  assert.ok(productMargin(20000, fit, C).margin >= 30);
  assert.ok(productMargin(20000, fit - 100, C).margin < 30);
  // No threshold stored -> old single-order rule.
  assert.equal(sellerShippingCost({ ...C, freeThreshold: null }, undefined, 99999).payer, 'buyer');
}
// One recipe-code table: 1,2 paid · 3 conditional · 4 free.
assert.equal(normalizeShippingFeeType('1'), 'paid');
assert.equal(normalizeShippingFeeType('2'), 'paid');
assert.equal(normalizeShippingFeeType('3'), 'conditional');
assert.equal(normalizeShippingFeeType('4'), 'free');
// Quantity-based store shipping stays paid, flagged, one-item basis.
{
  const q = sellerShippingCost({ shippingFeeType: 'UNIT_QUANTITY_PAID', shippingFee: 3000, supplierShippingFee: 3000 });
  assert.equal(normalizeShippingFeeType('수량별'), 'paid');
  assert.equal(q.payer, 'buyer');
  assert.equal(q.quantityBased, true);
  assert.equal(shippingCostLabel(q), '배송비: 구매자 부담(수량별 · 1개 기준) · 순 −58원');
}
// Supplier shipping fee without a source is flagged.
assert.equal(sellerShippingCost({ shippingFeeType: 'paid', shippingFee: 3000 }).supplierFeeUnverified, true);
assert.equal(sellerShippingCost(sourcingShipping(undefined)).supplierFeeUnverified, true);
assert.equal(sellerShippingCost(sourcingShipping(2500)).supplierFeeUnverified, false);

console.log('product-margin: all checks passed');

// SHIP-MARGIN-3: alone = single rule; freeOver / mixed = seller pays the supplier fee in full.
{
  const ship = { shippingFeeType: 'conditional', shippingFee: 3000, supplierShippingFee: 3000, freeThreshold: 30000 };
  const s = shippingScenarioMargins(8000, 15000, ship);
  assert.equal(s.alone.shipping.payer, 'buyer');
  assert.equal(s.freeOver.shipping.net, 3000);
  assert.equal(s.mixed.shipping.net, 3000);
  assert.ok(s.alone.profit > s.freeOver.profit);
  assert.equal(Math.round(s.alone.profit - s.freeOver.profit), 3000 - Math.round(3000 * 0.01947));
}
console.log('SHIP-MARGIN-3 scenarios ok');
