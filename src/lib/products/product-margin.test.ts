// Run: `npx tsx src/lib/products/product-margin.test.ts`.
import assert from 'node:assert/strict';
import { storedMarginPct } from './product-margin';
// 20000 sale, 10000 cost, 3000 ship: fee 1160 -> profit 5840 -> 29.2% -> 29
assert.equal(storedMarginPct(10000, 20000, 3000), 29);
assert.equal(storedMarginPct(10000, 20000, 0), 44); // 8840/20000 = 44.2
assert.equal(storedMarginPct(0, 20000, 3000), 0);
assert.equal(storedMarginPct(10000, 0, 3000), 0);
assert.equal(storedMarginPct(10000, 20000, null), 44);
console.log('product-margin: all checks passed');
