// New-registration routes must never POST a product with unknown cost (BATCH-REG-COST).
// Route handlers run against in-memory fakes: no DB, no Naver, no Discord.
// Run: npx tsx src/lib/naver/register-cost-gate.test.ts
import assert from 'node:assert/strict';
import costUnknown from '@/lib/products/cost-unknown.strings.ko.json';
import { calcUploadReadiness } from '@/lib/upload-readiness';
import { decidePublishGate, buildReviewWhitelistSnapshot } from '@/lib/products/publish-review-gate';

const naverCalls: string[] = [];
let row: any;

function fake(id: string, exports: object) {
  const file = require.resolve(id);
  require.cache[file] = { id: file, filename: file, loaded: true, exports } as any;
}

fake('@/lib/prisma', {
  prisma: {
    product: {
      findMany: async () => [row],
      findUnique: async () => row,
      update: async () => row,
    },
    storeSettings: { findFirst: async () => ({ releaseAddressId: '1', returnAddressId: '2' }) },
    shippingTemplate: { findUnique: async () => null },
    supplier: { findUnique: async () => null },
    productEvent: { create: async () => ({}) },
  },
});
fake('@/lib/naver/api-client', {
  NaverApiError: class extends Error {},
  naverRequest: async (method: string, path: string) => {
    naverCalls.push(`${method} ${path}`);
    return { productNo: '999' };
  },
  uploadImagesToNaver: async (urls: string[]) => {
    naverCalls.push('UPLOAD');
    return urls.map((_, i) => `https://shop-phinf.pstatic.net/${i}.jpg`);
  },
});
fake('@/lib/discord', { sendDiscord: async () => {} });
fake('@/lib/product-link', { writeLinkFields: async () => {} });
// The review gate is assumed passed: the cost check must hold on its own.
fake('@/lib/products/publish-review-gate', {
  assertPublishable: async () => ({
    canPublish: true,
    review: { approved: true, reasons: [], categoryMismatches: [] },
    supply: { blocked: false, reason: null },
  }),
});

const product = (supplierPrice: number) => ({
  id: 'p1',
  sku: 'SKU-1',
  name: '감성 테이블 화병 인테리어 소품 거실 장식 꽃병 선물용',
  salePrice: 20000,
  supplierPrice,
  shippingFee: 3000,
  stock: 10,
  status: 'DRAFT',
  naverProductId: null,
  naverCategoryCode: '50000963',
  originCode: '0200037',
  mainImage: 'https://example.com/a.jpg',
  images: ['https://example.com/b.jpg', 'https://example.com/c.jpg', 'https://example.com/d.jpg'],
  keywords: ['화병', '꽃병', '테이블', '인테리어', '선물'],
  tags: ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10'],
});

async function call(route: string, body: object) {
  const { POST } = require(route);
  naverCalls.length = 0;
  const res = await POST(new Request('http://t', { method: 'POST', body: JSON.stringify(body) }));
  return { status: res.status, json: await res.json(), calls: [...naverCalls] };
}

const BATCH = '@/app/api/products/batch-register/route';
const SINGLE = '@/app/api/naver/products/register/route';

async function main() {
  // Why a route-level check is needed: the review gate itself lets unknown cost
  // through (the margin item leaves the readiness score).
  const { score } = calcUploadReadiness({ ...product(0), shippingTemplateId: 't' });
  assert.equal(score, 100);
  const snap = buildReviewWhitelistSnapshot({
    name: 'n', naverCategoryCode: '50000963', mainImage: 'm',
    detailImageUrl: null, salePrice: 1, optionNames: null, optionRows: null,
  });
  assert.equal(decidePublishGate({
    readinessScore: score,
    blockingImageWarningCount: 0,
    reviewChecklist: { approved: true, gateSnapshot: { readiness: 100, imageWarnings: 0, fields: snap } },
    currentSnapshot: snap,
    categoryMismatches: [],
  }).approved, true);

  // Batch: unknown cost is refused for real and reported in dryRun.
  row = product(0);
  for (const dryRun of [false, true]) {
    const r = await call(BATCH, { productIds: ['p1'], dryRun });
    assert.deepEqual(r.calls, [], `batch dryRun=${dryRun} wrote to Naver`);
    assert.equal(r.json.results[0].status, 'skipped');
    assert.equal(r.json.results[0].error, costUnknown.registerBlocked);
  }

  // Single: forceRegister must not get past unknown cost either.
  for (const extra of [{}, { forceRegister: true }, { forceRegister: true, imageProbe: true }]) {
    const r = await call(SINGLE, { productId: 'p1', ...extra });
    assert.deepEqual(r.calls, [], `single ${JSON.stringify(extra)} wrote to Naver`);
    assert.equal(r.status, 409);
    assert.equal(r.json.error, costUnknown.registerBlocked);
  }
  // dryRun stops at validation (422) or, forced, returns the preview: both say why.
  const dry = await call(SINGLE, { productId: 'p1', dryRun: true });
  assert.equal(dry.status, 422);
  assert.deepEqual(dry.calls, []);
  assert.equal(dry.json.error, costUnknown.registerBlocked);
  const forced = await call(SINGLE, { productId: 'p1', dryRun: true, forceRegister: true });
  assert.equal(forced.status, 200);
  assert.deepEqual(forced.calls, []);
  assert.equal(forced.json.canPublish, false);
  assert.equal(forced.json.costBlock, costUnknown.registerBlocked);

  // Known cost still registers (against the fake).
  row = product(5000);
  const batch = await call(BATCH, { productIds: ['p1'] });
  assert.equal(batch.json.results[0].status, 'success');
  assert.ok(batch.calls.includes('POST /v2/products'));
  const single = await call(SINGLE, { productId: 'p1', forceRegister: true });
  assert.equal(single.status, 200);
  assert.ok(single.calls.includes('POST /v2/products'));
  const known = await call(SINGLE, { productId: 'p1', dryRun: true });
  assert.equal(known.json.costBlock, null);
  assert.equal(known.json.canPublish, true);

  console.log('register cost gate: ok');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
