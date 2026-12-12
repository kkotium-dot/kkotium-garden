// Run: `npx tsx src/lib/products/published-status.test.ts`.
import assert from 'node:assert/strict';
import { appStatusFromNaver } from './published-status';

assert.equal(appStatusFromNaver('SALE'), 'ACTIVE');
assert.equal(appStatusFromNaver('OUTOFSTOCK'), 'OUT_OF_STOCK');
assert.equal(appStatusFromNaver('SUSPENSION'), 'INACTIVE');
// AA (D-STATUS-1): store 판매금지 -> app INACTIVE
assert.equal(appStatusFromNaver('PROHIBITION'), 'INACTIVE');
// No rule: the row is left as it is
assert.equal(appStatusFromNaver('CLOSE'), null);
assert.equal(appStatusFromNaver('WAIT'), null);
assert.equal(appStatusFromNaver(null), null);
assert.equal(appStatusFromNaver(undefined), null);
console.log('published-status: all checks passed');
