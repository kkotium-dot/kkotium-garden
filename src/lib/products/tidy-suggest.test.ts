// decideTidy tests. Run: `npx tsx src/lib/products/tidy-suggest.test.ts`.
import assert from 'node:assert/strict';
import { decideTidy } from './tidy-suggest';

const now = new Date('2026-12-12T00:00:00Z').getTime();
const daysAgo = (d: number) => new Date(now - d * 86_400_000);
const base = { naverProductId: null, naver_status_type: null, supplier_product_code: '12345678', sourceGone: false, latestSupplierStatus: '판매중' };

assert.equal(decideTidy({ ...base, naverProductId: '1', updatedAt: daysAgo(400) }, now), null);
assert.equal(decideTidy({ ...base, naverProductId: '1', naver_status_type: 'DELETED', updatedAt: daysAgo(1) }, now)?.kind, 'storeDeleted');
assert.equal(decideTidy({ ...base, sourceGone: true, updatedAt: daysAgo(1) }, now)?.kind, 'supplierGone');
assert.equal(decideTidy({ ...base, latestSupplierStatus: '판매종료', updatedAt: daysAgo(1) }, now)?.kind, 'supplierGone');
assert.equal(decideTidy({ ...base, latestSupplierStatus: 'not_found', updatedAt: daysAgo(1) }, now)?.kind, 'supplierGone');
const young = decideTidy({ ...base, updatedAt: daysAgo(44) }, now);
assert.equal(young?.kind, 'draft'); assert.equal(young?.daysLeft, 1);
assert.equal(decideTidy({ ...base, updatedAt: daysAgo(45) }, now)?.kind, 'staleOnSale');
assert.equal(decideTidy({ ...base, latestSupplierStatus: null, updatedAt: daysAgo(46) }, now)?.kind, 'staleOnSale');
assert.equal(decideTidy({ ...base, supplier_product_code: null, updatedAt: daysAgo(29) }, now)?.kind, 'draft');
assert.equal(decideTidy({ ...base, supplier_product_code: ' ', updatedAt: daysAgo(30) }, now)?.kind, 'staleNoCode');
// a sold-out item is still on the supplier: not 'ended'
assert.equal(decideTidy({ ...base, latestSupplierStatus: '품절', updatedAt: daysAgo(3) }, now)?.kind, 'draft');
console.log('tidy-suggest: all checks passed');
