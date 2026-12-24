// npx tsx src/lib/upload-readiness.test.ts
// Supply price 0 is 'cost unknown', never a low-margin warning.
import assert from 'node:assert/strict';
import { calcUploadReadiness } from './upload-readiness';
import costUnknown from './products/cost-unknown.strings.ko.json';

const margin = (supplierPrice: number) =>
  calcUploadReadiness({ salePrice: 10000, supplierPrice }).items.find((i) => i.id === 'net_margin')!;

const unknown = margin(0);
assert.equal(unknown.passed, false);
assert.equal(unknown.costUnknown, true);
assert.equal(unknown.label, costUnknown.label);
assert.equal(unknown.message, costUnknown.warning);

const low = margin(9000);
assert.equal(low.costUnknown, false);
assert.equal(low.passed, false);
assert.match(low.message, /30% 미만/);

assert.equal(margin(2000).passed, true);
console.log('upload-readiness: all checks passed');

// Unknown cost leaves the calculation instead of scoring 0.
const rest = calcUploadReadiness({ salePrice: 10000, supplierPrice: 9000, mainImage: 'x' });
const noCost = calcUploadReadiness({ salePrice: 10000, supplierPrice: 0, mainImage: 'x' });
const restWeight = rest.items.filter((i) => i.id !== 'net_margin').reduce((s, i) => s + (i.passed ? i.weight : 0), 0);
assert.equal(noCost.score, Math.round((restWeight / 93) * 100));
assert.ok(noCost.score > rest.score);

// Who pays the shipping follows productMargin: the buyer-paid fee is not a cost.
const paid = { salePrice: 10000, supplierPrice: 6000, shippingFee: 3000, supplierShippingFee: 3000 };
const passes = (extra: object) =>
  calcUploadReadiness({ ...paid, ...extra }).items.find((i) => i.id === 'net_margin')!.passed;
assert.equal(passes({ shipping_fee_type: 'paid' }), true);
assert.equal(passes({ shipping_fee_type: 'free' }), false);
// The instant discount is taken off first.
assert.equal(passes({ shipping_fee_type: 'paid', instant_discount: 2000 }), false);
console.log('upload-readiness: score and shipping checks passed');
