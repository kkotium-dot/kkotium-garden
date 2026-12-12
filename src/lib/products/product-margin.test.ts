// Run: `npx tsx src/lib/products/product-margin.test.ts`.
import assert from 'node:assert/strict';
import {
  storedMarginPct, sellerShippingCost, shippingCostLabel, normalizeShippingFeeType,
  priceForTargetMargin, productMargin, shippingFeeTypeFormLabel,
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

console.log('product-margin: all checks passed');
