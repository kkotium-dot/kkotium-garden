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
