// BATCH-ID: both register routes store the origin product number, never the
// channel product number. In-memory fakes: no DB, no Naver, no Discord.
// Run: npx tsx src/lib/naver/batch-register-product-no.test.ts
import assert from 'node:assert/strict';

let response: Record<string, unknown> = {};
const saved: unknown[] = [];

function fake(id: string, exports: object) {
  const file = require.resolve(id);
  require.cache[file] = { id: file, filename: file, loaded: true, exports } as any;
}

fake('@/lib/prisma', {
  prisma: {
    product: {
      findMany: async () => [{ id: 'p1', sku: 'S', name: 'n', supplierPrice: 5000, naverProductId: null }],
      update: async ({ data }: any) => { saved.push(data.naverProductId); },
    },
    storeSettings: { findFirst: async () => ({ releaseAddressId: '1', returnAddressId: '2' }) },
  },
});
fake('@/lib/naver/api-client', {
  naverRequest: async () => response,
  getProduct: async () => ({ originProduct: { leafCategoryId: '50000963' } }),
});
fake('@/lib/naver/product-builder', { buildNaverProductPayload: () => ({ originProduct: { leafCategoryId: '50000963' } }) });
fake('@/lib/discord', { sendDiscord: async () => {} });
fake('@/lib/products/publish-review-gate', {
  assertPublishable: async () => ({ canPublish: true, review: { reasons: [] }, supply: { reason: null } }),
});

async function register() {
  const { POST } = require('@/app/api/products/batch-register/route');
  saved.length = 0;
  const res = await POST(new Request('http://t', { method: 'POST', body: JSON.stringify({ productIds: ['p1'] }) }));
  return (await res.json()).results[0];
}

async function main() {
  response = { originProductNo: 111, smartstoreChannelProductNo: 222 };
  let r = await register();
  assert.equal(r.naverProductId, '111');
  assert.deepEqual(saved, ['111']);

  // Only a channel number: nothing is stored, as in the single route.
  response = { smartstoreChannelProductNo: 222 };
  r = await register();
  assert.equal(r.status, 'error');
  assert.deepEqual(saved, []);

  console.log('batch register product no: ok');
}

main().catch((e) => { console.error(e); process.exit(1); });
