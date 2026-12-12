// Run: `npx tsx src/lib/products/product-margin.test.ts`.
import assert from 'node:assert/strict';
import { storedMarginPct } from './product-margin';
import { getFeeRateByGrade, NAVER_DEFAULT_FEE_RATE, NAVER_SALES_FEE_NORMAL } from '@/lib/naver-fee-rates-2026';

// AB: sales fee 2.73% x1.1 (VAT) = 3.003%; default grade '영세' = 1.947% + 3.003% = 4.95%
assert.ok(Math.abs(NAVER_SALES_FEE_NORMAL - 0.03003) < 1e-9);
assert.ok(Math.abs(NAVER_DEFAULT_FEE_RATE - 0.0495) < 1e-9);
assert.ok(Math.abs(getFeeRateByGrade('중소3') - 0.06006) < 1e-9);
assert.equal(getFeeRateByGrade('없는등급'), NAVER_DEFAULT_FEE_RATE);

// Default ('영세'): 20000 sale, 10000 cost, 3000 ship: fee 990 -> profit 6010 -> 30.05% -> 30
assert.equal(storedMarginPct(10000, 20000, 3000), 30);
assert.equal(storedMarginPct(10000, 20000, 0), 45); // 9010/20000 = 45.05
assert.equal(storedMarginPct(0, 20000, 3000), 0);
assert.equal(storedMarginPct(10000, 0, 3000), 0);
assert.equal(storedMarginPct(10000, 20000, null), 45);
// Explicit grade rate (중소3 6.006%): fee 1201.2 -> 5798.8 -> 28.99% -> 29
assert.equal(storedMarginPct(10000, 20000, 3000, getFeeRateByGrade('중소3')), 29);
console.log('product-margin: all checks passed');
