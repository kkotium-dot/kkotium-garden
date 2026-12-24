// Run: npx tsx src/lib/naver/publish-readiness.cost.test.ts
import assert from 'node:assert/strict';
import { getPublishReadiness } from './publish-readiness';
import type { LocalProduct } from './product-builder';

const run = (supplierPrice: number, naverProductId: string | null) => {
  const product = {
    id: 't', name: '테스트 상품 이름입니다', salePrice: 10000, supplierPrice, naverProductId,
    naverCategoryCode: '50000963', mainImage: 'https://example.com/a.jpg', originCode: '0200037',
  } as unknown as LocalProduct;
  const r = getPublishReadiness(product, true, true, { registered: !!naverProductId, statusType: null });
  return { r, cost: r.checks.find((c) => c.key === 'cost')! };
};

const known = run(5000, null);
assert.equal(known.cost.status, 'pass');

const unpublished = run(0, null);
assert.equal(unpublished.cost.status, 'fail');
assert.equal(unpublished.r.ready, false);

const published = run(0, '123');
assert.equal(published.cost.status, 'warn');
assert.equal(published.r.ready, run(5000, '123').r.ready);
assert.equal(published.r.passed, run(5000, '123').r.passed - 1);
assert.equal(published.r.total, 9);

console.log('publish-readiness cost: ok');
